import { supabase } from '../scraping/supabase-node';

type RecommendationContext = {
  latitude?: number;
  longitude?: number;
  maxDistance?: number;
  category?: string;
  limit?: number;
};

type UserPreferenceProfile = {
  favouriteProductIds: Set<number>;
  categories: Map<string, number>;
  brands: Map<string, number>;
  productAffinity: Map<number, number>;
  hasSignals: boolean;
};

type DealRecord = {
  deal_id: number;
  product_id: number;
  retailer_id: number;
  supermarket_id?: number | null;
  title?: string | null;
  deal_price: number;
  original_price?: number | null;
  discount?: number | null;
  start_date: string;
  end_date: string;
  products?: {
    product_id: number;
    name: string;
    category?: string | null;
    brand?: string | null;
  } | null;
  retailers?: {
    name: string;
  } | null;
};

type Recommendation = {
  product_id: number;
  product_name: string;
  category: string;
  retailer: string;
  original_price: number;
  discounted_price: number;
  discount_percentage: number;
  supermarket_id: number;
  supermarket_name: string;
  distance?: number;
  reason: string;
  strategy: 'content_based' | 'collaborative' | 'hybrid' | 'cold_start';
  collaborative_score?: number;
  content_score?: number;
  score: number;
  valid_from: string;
  valid_to: string;
};

type ScoredRecommendation = Recommendation;

const DEFAULT_LIMIT = 20;
const DEFAULT_MAX_DISTANCE = 10;
const INTERACTION_WEIGHTS: Record<string, number> = {
  view: 0.8,
  click: 1.6,
  add_list: 2.5,
  favorite: 3.8,
  purchase: 5.0,
};

export async function getPersonalizedDeals(
  userId: string,
  context: RecommendationContext = {}
): Promise<Recommendation[]> {
  const [preferences, deals, retailerDistanceMap, collaborativeScores] = await Promise.all([
    getUserPreferenceProfile(userId),
    fetchActiveDeals(),
    getRetailerDistanceMap(context),
    getCollaborativeProductScores(userId),
  ]);

  const scored = deals
    .map((deal) =>
      scorePersonalizedDeal(
        deal,
        preferences,
        collaborativeScores,
        retailerDistanceMap,
        context
      )
    )
    .filter((recommendation): recommendation is ScoredRecommendation => recommendation !== null)
    .sort((a, b) => b.score - a.score)
    .slice(0, context.limit ?? DEFAULT_LIMIT);

  return scored;
}

export async function getSmartSuggestions(
  userId: string,
  context: RecommendationContext = {}
): Promise<Recommendation[]> {
  const [preferences, deals, retailerDistanceMap] = await Promise.all([
    getUserPreferenceProfile(userId),
    fetchActiveDeals(),
    getRetailerDistanceMap(context),
  ]);

  const scored = deals
    .map((deal) => scoreSmartDeal(deal, preferences, retailerDistanceMap, context))
    .filter((recommendation): recommendation is ScoredRecommendation => recommendation !== null)
    .sort((a, b) => b.score - a.score)
    .slice(0, context.limit ?? DEFAULT_LIMIT);

  return scored;
}

export async function getTrendingDeals(
  context: RecommendationContext = {}
): Promise<Recommendation[]> {
  const [deals, retailerDistanceMap] = await Promise.all([
    fetchActiveDeals(context.category),
    getRetailerDistanceMap(context),
  ]);

  return deals
    .map((deal) => scoreTrendingDeal(deal, retailerDistanceMap, context))
    .filter((recommendation): recommendation is ScoredRecommendation => recommendation !== null)
    .sort((a, b) => b.score - a.score)
    .slice(0, context.limit ?? DEFAULT_LIMIT);
}

export async function getSimilarProducts(
  productId: number,
  context: RecommendationContext = {}
): Promise<Recommendation[]> {
  const [targetProduct, deals, retailerDistanceMap] = await Promise.all([
    getProductMeta(productId),
    fetchActiveDeals(),
    getRetailerDistanceMap(context),
  ]);

  if (!targetProduct) {
    return [];
  }

  return deals
    .filter((deal) => deal.product_id !== productId)
    .map((deal) => scoreSimilarDeal(deal, targetProduct, retailerDistanceMap, context))
    .filter((recommendation): recommendation is ScoredRecommendation => recommendation !== null)
    .sort((a, b) => b.score - a.score)
    .slice(0, context.limit ?? 10);
}

async function getUserPreferenceProfile(userId: string): Promise<UserPreferenceProfile> {
  const [favouritesRes, listRes, eventRes] = await Promise.all([
    supabase
      .from('user_favourites')
      .select(`
        product_id,
        products (
          category,
          brand
        )
      `)
      .eq('user_id', userId),
    supabase
      .from('list_items')
      .select(`
        product_id,
        shopping_lists!inner (
          user_id
        ),
        products (
          category,
          brand
        )
      `)
      .eq('shopping_lists.user_id', userId),
    supabase
      .from('user_product_events')
      .select(`
        product_id,
        event_type,
        created_at,
        products (
          category,
          brand
        )
      `)
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(1500),
  ]);

  if (favouritesRes.error) {
    console.error('Error loading favourites for recommendations:', favouritesRes.error);
  }

  if (listRes.error) {
    console.error('Error loading list items for recommendations:', listRes.error);
  }

  if (eventRes.error) {
    console.error('Error loading user product events for recommendations:', eventRes.error);
  }

  const favouriteProductIds = new Set<number>();
  const categories = new Map<string, number>();
  const brands = new Map<string, number>();
  const productAffinity = new Map<number, number>();

  const bumpMap = (map: Map<string, number>, key?: string | null, amount = 1) => {
    if (!key) return;
    const normalized = String(key).trim().toLowerCase();
    if (!normalized) return;
    map.set(normalized, (map.get(normalized) || 0) + amount);
  };

  const bumpProduct = (productId?: number | null, amount = 1) => {
    if (!productId) return;
    const normalized = Number(productId);
    if (!Number.isFinite(normalized)) return;
    productAffinity.set(normalized, (productAffinity.get(normalized) || 0) + amount);
  };

  for (const item of favouritesRes.data || []) {
    const row = item as any;
    if (row.product_id) {
      favouriteProductIds.add(Number(row.product_id));
      bumpProduct(row.product_id, 3.2);
    }
    const product = Array.isArray(row.products) ? row.products[0] : row.products;
    bumpMap(categories, product?.category, 3);
    bumpMap(brands, product?.brand, 2.4);
  }

  for (const item of listRes.data || []) {
    const row = item as any;
    bumpProduct(row.product_id, 1.8);
    const product = Array.isArray(row.products) ? row.products[0] : row.products;
    bumpMap(categories, product?.category, 1.8);
    bumpMap(brands, product?.brand, 1.2);
  }

  for (const item of eventRes.data || []) {
    const row = item as any;
    const product = Array.isArray(row.products) ? row.products[0] : row.products;
    const weight = getWeightedInteractionScore(row.event_type, row.created_at);
    bumpProduct(row.product_id, weight);
    bumpMap(categories, product?.category, weight);
    bumpMap(brands, product?.brand, weight * 0.8);
  }

  const hasSignals =
    favouriteProductIds.size > 0 ||
    categories.size > 0 ||
    brands.size > 0 ||
    productAffinity.size > 0;

  return { favouriteProductIds, categories, brands, productAffinity, hasSignals };
}

async function fetchActiveDeals(category?: string): Promise<DealRecord[]> {
  const { data, error } = await supabase
    .from('deals')
    .select(`
      deal_id,
      product_id,
      retailer_id,
      supermarket_id,
      title,
      deal_price,
      original_price,
      discount,
      start_date,
      end_date,
      products (
        product_id,
        name,
        category,
        brand
      ),
      retailers (
        name
      )
    `)
    .order('start_date', { ascending: false })
    .order('discount', { ascending: false, nullsFirst: false })
    .order('deal_price', { ascending: true, nullsFirst: false });

  if (error) {
    console.error('Error fetching active deals for recommendations:', error);
    return [];
  }

  const deals = (data || []) as unknown as DealRecord[];

  if (!category) {
    return deals;
  }

  const normalizedCategory = category.toLowerCase();
  return deals.filter((deal) => {
    const dealCategory = deal.products?.category?.toLowerCase();
    return Boolean(dealCategory && dealCategory === normalizedCategory);
  });
}

async function getCollaborativeProductScores(userId: string): Promise<Map<number, number>> {
  const [eventsRes, favouritesRes, listRes] = await Promise.all([
    supabase
      .from('user_product_events')
      .select('user_id, product_id, event_type, created_at')
      .order('created_at', { ascending: false })
      .limit(10000),
    supabase
      .from('user_favourites')
      .select('user_id, product_id')
      .limit(5000),
    supabase
      .from('list_items')
      .select(`
        product_id,
        shopping_lists!inner (
          user_id
        )
      `)
      .limit(8000),
  ]);

  if (eventsRes.error) {
    console.error('Error loading events for collaborative recommendations:', eventsRes.error);
  }
  if (favouritesRes.error) {
    console.error('Error loading favourites for collaborative recommendations:', favouritesRes.error);
  }
  if (listRes.error) {
    console.error('Error loading shopping list signals for collaborative recommendations:', listRes.error);
  }

  const interactionMatrix = new Map<string, Map<number, number>>();

  const ensureUserVector = (uid: string) => {
    if (!interactionMatrix.has(uid)) {
      interactionMatrix.set(uid, new Map<number, number>());
    }
    return interactionMatrix.get(uid)!;
  };

  const bump = (uid: string, productId: number, amount: number) => {
    if (!uid || !Number.isFinite(productId) || amount <= 0) return;
    const userVector = ensureUserVector(uid);
    userVector.set(productId, (userVector.get(productId) || 0) + amount);
  };

  for (const row of eventsRes.data || []) {
    const item = row as any;
    const uid = String(item.user_id || '');
    const productId = Number(item.product_id);
    const interactionScore = getWeightedInteractionScore(item.event_type, item.created_at);
    bump(uid, productId, interactionScore);
  }

  for (const row of favouritesRes.data || []) {
    const item = row as any;
    const uid = String(item.user_id || '');
    const productId = Number(item.product_id);
    bump(uid, productId, 3.5);
  }

  for (const row of listRes.data || []) {
    const item = row as any;
    const shoppingList = Array.isArray(item.shopping_lists)
      ? item.shopping_lists[0]
      : item.shopping_lists;
    const uid = String(shoppingList?.user_id || '');
    const productId = Number(item.product_id);
    bump(uid, productId, 2.2);
  }

  const target = interactionMatrix.get(userId);
  if (!target || target.size === 0) {
    return new Map();
  }

  const candidateScores = new Map<number, number>();
  let strongestSignal = 0;

  for (const [otherUserId, otherVector] of interactionMatrix.entries()) {
    if (otherUserId === userId || otherVector.size === 0) continue;

    const similarity = cosineSimilarity(target, otherVector);
    if (similarity < 0.08) continue;

    for (const [productId, productSignal] of otherVector.entries()) {
      if (target.has(productId)) continue;
      const score = similarity * productSignal;
      candidateScores.set(productId, (candidateScores.get(productId) || 0) + score);
      if (score > strongestSignal) strongestSignal = score;
    }
  }

  if (strongestSignal <= 0) {
    return new Map();
  }

  for (const [productId, value] of candidateScores.entries()) {
    const normalized = (value / strongestSignal) * 25;
    candidateScores.set(productId, roundScore(normalized));
  }

  return candidateScores;
}

function cosineSimilarity(a: Map<number, number>, b: Map<number, number>) {
  let dot = 0;
  let magnitudeA = 0;
  let magnitudeB = 0;

  for (const value of a.values()) {
    magnitudeA += value * value;
  }
  for (const value of b.values()) {
    magnitudeB += value * value;
  }
  if (magnitudeA === 0 || magnitudeB === 0) {
    return 0;
  }

  for (const [productId, signal] of a.entries()) {
    const other = b.get(productId);
    if (other !== undefined) {
      dot += signal * other;
    }
  }

  return dot / (Math.sqrt(magnitudeA) * Math.sqrt(magnitudeB));
}

function getWeightedInteractionScore(eventType?: string | null, createdAt?: string | null) {
  const base = INTERACTION_WEIGHTS[String(eventType || '').toLowerCase()] || 1;
  if (!createdAt) {
    return base;
  }

  const ageDays = Math.floor((Date.now() - new Date(createdAt).getTime()) / (1000 * 60 * 60 * 24));
  if (!Number.isFinite(ageDays) || ageDays <= 14) {
    return base;
  }
  if (ageDays <= 45) {
    return base * 0.75;
  }
  if (ageDays <= 90) {
    return base * 0.5;
  }
  return base * 0.35;
}

async function getProductMeta(productId: number) {
  const { data, error } = await supabase
    .from('products')
    .select('product_id, category, brand')
    .eq('product_id', productId)
    .maybeSingle();

  if (error) {
    console.error('Error loading product meta for similar recommendations:', error);
    return null;
  }

  return data;
}

async function getRetailerDistanceMap(context: RecommendationContext): Promise<Map<number, number>> {
  if (context.latitude === undefined || context.longitude === undefined) {
    return new Map();
  }

  const { data, error } = await supabase
    .from('supermarkets')
    .select('retailer_id, latitude, longitude, is_active')
    .eq('is_active', true)
    .not('retailer_id', 'is', null)
    .not('latitude', 'is', null)
    .not('longitude', 'is', null);

  if (error) {
    console.error('Error loading supermarkets for distance scoring:', error);
    return new Map();
  }

  const map = new Map<number, number>();

  for (const row of data || []) {
    const item = row as any;
    const retailerId = Number(item.retailer_id);
    const latitude = Number(item.latitude);
    const longitude = Number(item.longitude);

    if (!Number.isFinite(retailerId) || !Number.isFinite(latitude) || !Number.isFinite(longitude)) {
      continue;
    }

    const distanceKm = calculateDistanceKm(context.latitude, context.longitude, latitude, longitude);

    const existing = map.get(retailerId);
    if (existing === undefined || distanceKm < existing) {
      map.set(retailerId, distanceKm);
    }
  }

  return map;
}

function scorePersonalizedDeal(
  deal: DealRecord,
  preferences: UserPreferenceProfile,
  collaborativeScores: Map<number, number>,
  retailerDistanceMap: Map<number, number>,
  context: RecommendationContext
): ScoredRecommendation | null {
  const base = buildBaseRecommendation(deal, retailerDistanceMap, context);
  if (!base) return null;

  let score = base.score;
  let contentScore = 0;

  const category = base.category.toLowerCase();
  const brand = (deal.products?.brand || '').toLowerCase();

  const categoryStrength = preferences.categories.get(category) || 0;
  if (categoryStrength > 0) {
    contentScore += Math.min(30, categoryStrength * 6);
  }

  const brandStrength = preferences.brands.get(brand) || 0;
  if (brand && brandStrength > 0) {
    contentScore += Math.min(18, brandStrength * 4);
  }

  if (preferences.favouriteProductIds.has(base.product_id)) {
    contentScore += 16;
  }

  const affinity = preferences.productAffinity.get(base.product_id) || 0;
  if (affinity > 0) {
    contentScore += Math.min(24, affinity * 4);
  }

  const collaborativeScore = collaborativeScores.get(base.product_id) || 0;
  score += contentScore + collaborativeScore;

  if (!preferences.hasSignals && collaborativeScore === 0) {
    score += base.discount_percentage >= 25 ? 12 : 5;
  }

  return {
    ...base,
    reason: derivePersonalizedReason(base, preferences, collaborativeScore),
    strategy: deriveStrategy(preferences, collaborativeScore),
    collaborative_score: roundScore(collaborativeScore),
    content_score: roundScore(contentScore),
    score: roundScore(score),
  };
}

function scoreSmartDeal(
  deal: DealRecord,
  preferences: UserPreferenceProfile,
  retailerDistanceMap: Map<number, number>,
  context: RecommendationContext
): ScoredRecommendation | null {
  const base = buildBaseRecommendation(deal, retailerDistanceMap, context);
  if (!base) return null;

  let score = base.score;

  const category = base.category.toLowerCase();
  const categoryStrength = preferences.categories.get(category) || 0;
  if (categoryStrength > 0) {
    score += Math.min(35, categoryStrength * 7);
  }

  if (base.discount_percentage >= 25) {
    score += 20;
  }

  return {
    ...base,
    reason: 'Great savings in your usual category',
    strategy: 'content_based',
    score: roundScore(score),
  };
}

function scoreTrendingDeal(
  deal: DealRecord,
  retailerDistanceMap: Map<number, number>,
  context: RecommendationContext
): ScoredRecommendation | null {
  const base = buildBaseRecommendation(deal, retailerDistanceMap, context);
  if (!base) return null;

  let score = base.score;

  if (base.discount_percentage >= 30) {
    score += 20;
  } else if (base.discount_percentage >= 20) {
    score += 10;
  }

  return {
    ...base,
    reason: 'Trending high-value deal',
    strategy: 'cold_start',
    score: roundScore(score),
  };
}

function scoreSimilarDeal(
  deal: DealRecord,
  targetProduct: { category?: string | null; brand?: string | null },
  retailerDistanceMap: Map<number, number>,
  context: RecommendationContext
): ScoredRecommendation | null {
  const base = buildBaseRecommendation(deal, retailerDistanceMap, context);
  if (!base) return null;

  const targetCategory = (targetProduct.category || '').toLowerCase();
  const targetBrand = (targetProduct.brand || '').toLowerCase();
  const dealCategory = base.category.toLowerCase();
  const dealBrand = (deal.products?.brand || '').toLowerCase();

  let score = base.score;

  if (targetCategory && dealCategory === targetCategory) {
    score += 30;
  }

  if (targetBrand && dealBrand && targetBrand === dealBrand) {
    score += 12;
  }

  if (targetCategory && dealCategory !== targetCategory) {
    score -= 8;
  }

  return {
    ...base,
    reason: 'Similar product with strong discount',
    strategy: 'content_based',
    score: roundScore(score),
  };
}

function buildBaseRecommendation(
  deal: DealRecord,
  retailerDistanceMap: Map<number, number>,
  context: RecommendationContext
): ScoredRecommendation | null {
  const product = normalizeSingleRelation(deal.products);
  const retailer = normalizeSingleRelation(deal.retailers);

  if (!product || !retailer || !product.name) {
    return null;
  }

  const discountedPrice = Number(deal.deal_price || 0);
  if (!Number.isFinite(discountedPrice) || discountedPrice <= 0) {
    return null;
  }

  const originalPrice = Number(deal.original_price || discountedPrice);
  const computedDiscount =
    deal.discount && deal.discount > 0
      ? Number(deal.discount)
      : originalPrice > discountedPrice
      ? ((originalPrice - discountedPrice) / originalPrice) * 100
      : 0;

  let score = computedDiscount * 1.8;
  score += Math.min(25, Math.max(0, originalPrice - discountedPrice) * 0.35);

  const distanceKm = retailerDistanceMap.get(deal.retailer_id);
  if (distanceKm !== undefined) {
    const maxDistance = context.maxDistance ?? DEFAULT_MAX_DISTANCE;
    if (distanceKm <= maxDistance) {
      score += Math.max(0, 18 - distanceKm * 1.2);
    } else {
      score -= Math.min(20, (distanceKm - maxDistance) * 1.5);
    }
  }

  return {
    product_id: product.product_id,
    product_name: product.name,
    category: product.category || 'General',
    retailer: retailer.name,
    original_price: roundMoney(originalPrice),
    discounted_price: roundMoney(discountedPrice),
    discount_percentage: roundMoney(computedDiscount),
    supermarket_id: Number(deal.retailer_id),
    supermarket_name: retailer.name,
    distance: distanceKm !== undefined ? roundMoney(distanceKm) : undefined,
    reason: 'Recommended deal',
    strategy: 'cold_start',
    score: roundScore(score),
    valid_from: deal.start_date,
    valid_to: deal.end_date,
  };
}

function derivePersonalizedReason(
  recommendation: Recommendation,
  preferences: UserPreferenceProfile,
  collaborativeScore: number
): string {
  if (collaborativeScore >= 10) {
    return 'Users with similar shopping habits liked this deal';
  }

  const category = recommendation.category.toLowerCase();
  if ((preferences.categories.get(category) || 0) > 0) {
    return `Based on your ${recommendation.category} preferences`;
  }

  if (preferences.favouriteProductIds.has(recommendation.product_id)) {
    return 'One of your favourite products is on deal';
  }

  return 'Recommended for your shopping habits';
}

function deriveStrategy(
  preferences: UserPreferenceProfile,
  collaborativeScore: number
): Recommendation['strategy'] {
  if (collaborativeScore >= 7 && preferences.hasSignals) {
    return 'hybrid';
  }
  if (collaborativeScore >= 7) {
    return 'collaborative';
  }
  if (preferences.hasSignals) {
    return 'content_based';
  }
  return 'cold_start';
}

function normalizeSingleRelation<T>(relation: T | T[] | null | undefined): T | null {
  if (!relation) return null;
  if (Array.isArray(relation)) {
    return relation[0] || null;
  }
  return relation;
}

function calculateDistanceKm(startLat: number, startLng: number, endLat: number, endLng: number) {
  const toRadians = (degrees: number) => (degrees * Math.PI) / 180;

  const R = 6371;
  const dLat = toRadians(endLat - startLat);
  const dLng = toRadians(endLng - startLng);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRadians(startLat)) *
      Math.cos(toRadians(endLat)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));

  return R * c;
}

function roundMoney(value: number) {
  return Math.round(value * 100) / 100;
}

function roundScore(value: number) {
  return Math.round(value * 10) / 10;
}
