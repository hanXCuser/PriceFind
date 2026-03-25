import type { VercelRequest, VercelResponse } from '@vercel/node';

type UserSignals = {
  productIds: Set<number>;
  categories: Map<string, number>;
  brands: Map<string, number>;
};

type NearestBranch = {
  supermarket_id: number;
  branch_name: string;
  distance_km: number;
};

function getConfig() {
  const url = process.env.EXPO_PUBLIC_SUPABASE_URL || '';
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY || '';
  return { url, key, ok: Boolean(url && key) };
}

function getSingle<T>(value: T | T[] | null | undefined): T | null {
  if (!value) return null;
  return Array.isArray(value) ? value[0] || null : value;
}

async function fetchJson(url: string, key: string) {
  const response = await fetch(url, {
    headers: {
      apikey: key,
      Authorization: `Bearer ${key}`,
    },
  });

  const text = await response.text();
  if (!response.ok) {
    throw new Error(text || `Supabase request failed with ${response.status}`);
  }

  return text ? JSON.parse(text) : [];
}

async function tryFetchJson(url: string, key: string) {
  try {
    return await fetchJson(url, key);
  } catch {
    return [];
  }
}

function calculateDistanceKm(startLat: number, startLng: number, endLat: number, endLng: number) {
  const toRadians = (degrees: number) => (degrees * Math.PI) / 180;
  const earthRadiusKm = 6371;
  const dLat = toRadians(endLat - startLat);
  const dLng = toRadians(endLng - startLng);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRadians(startLat)) *
      Math.cos(toRadians(endLat)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return earthRadiusKm * c;
}

async function getNearestBranchMap(baseUrl: string, key: string, latitude?: number, longitude?: number) {
  const nearestBranches = new Map<number, NearestBranch>();

  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
    return nearestBranches;
  }

  const branches = await tryFetchJson(
    `${baseUrl}/rest/v1/supermarkets?select=supermarket_id,retailer_id,branch_name,latitude,longitude,is_active&is_active=eq.true`,
    key
  );

  for (const row of Array.isArray(branches) ? branches : []) {
    const retailerId = Number(row?.retailer_id);
    const branchLat = Number(row?.latitude);
    const branchLng = Number(row?.longitude);
    const supermarketId = Number(row?.supermarket_id);

    if (
      !Number.isFinite(retailerId) ||
      !Number.isFinite(branchLat) ||
      !Number.isFinite(branchLng) ||
      !Number.isFinite(supermarketId)
    ) {
      continue;
    }

    const distanceKm = calculateDistanceKm(latitude as number, longitude as number, branchLat, branchLng);
    const current = nearestBranches.get(retailerId);

    if (!current || distanceKm < current.distance_km) {
      nearestBranches.set(retailerId, {
        supermarket_id: supermarketId,
        branch_name: String(row?.branch_name || '').trim() || 'Nearest branch',
        distance_km: Math.round(distanceKm * 100) / 100,
      });
    }
  }

  return nearestBranches;
}

async function getUserSignals(baseUrl: string, key: string, userId: string): Promise<UserSignals> {
  const encodedUserId = encodeURIComponent(userId);
  const [favourites, listItems, events] = await Promise.all([
    tryFetchJson(
      `${baseUrl}/rest/v1/user_favourites?select=product_id,products(category,brand)&user_id=eq.${encodedUserId}`,
      key
    ),
    tryFetchJson(
      `${baseUrl}/rest/v1/list_items?select=product_id,products(category,brand),shopping_lists!inner(user_id)&shopping_lists.user_id=eq.${encodedUserId}`,
      key
    ),
    tryFetchJson(
      `${baseUrl}/rest/v1/user_product_events?select=product_id,event_type,products(category,brand)&user_id=eq.${encodedUserId}&order=created_at.desc&limit=200`,
      key
    ),
  ]);

  const productIds = new Set<number>();
  const categories = new Map<string, number>();
  const brands = new Map<string, number>();

  const bump = (map: Map<string, number>, rawValue: unknown, amount: number) => {
    const value = String(rawValue || '').trim().toLowerCase();
    if (!value) return;
    map.set(value, (map.get(value) || 0) + amount);
  };

  const consumeProduct = (row: any, amount: number) => {
    const productId = Number(row?.product_id);
    if (Number.isFinite(productId) && productId > 0) {
      productIds.add(productId);
    }

    const product = getSingle(row?.products);
    bump(categories, product?.category, amount);
    bump(brands, product?.brand, amount * 0.7);
  };

  (Array.isArray(favourites) ? favourites : []).forEach((row: any) => consumeProduct(row, 3));
  (Array.isArray(listItems) ? listItems : []).forEach((row: any) => consumeProduct(row, 2));
  (Array.isArray(events) ? events : []).forEach((row: any) => consumeProduct(row, 1));

  return { productIds, categories, brands };
}

function scoreDeal(deal: any, signals: UserSignals, nearestBranches: Map<number, NearestBranch>) {
  const product = getSingle(deal.products);
  const retailer = getSingle(deal.retailers);
  const nearestBranch = nearestBranches.get(Number(deal.retailer_id));

  if (!product?.name) {
    return null;
  }

  const discountedPrice = Number(deal.deal_price || 0);
  const originalPrice = Number(deal.original_price || deal.deal_price || 0);
  if (!Number.isFinite(discountedPrice) || discountedPrice <= 0) {
    return null;
  }

  const discountPercentage = Number(
    deal.discount || (originalPrice > discountedPrice ? ((originalPrice - discountedPrice) / originalPrice) * 100 : 0)
  );

  let score = discountPercentage;
  score += Math.max(0, originalPrice - discountedPrice) * 0.35;

  const categoryKey = String(product.category || '').trim().toLowerCase();
  const brandKey = String(product.brand || '').trim().toLowerCase();
  if (signals.productIds.has(Number(deal.product_id))) {
    score += 18;
  }
  if (signals.categories.has(categoryKey)) {
    score += Math.min(20, (signals.categories.get(categoryKey) || 0) * 4);
  }
  if (signals.brands.has(brandKey)) {
    score += Math.min(12, (signals.brands.get(brandKey) || 0) * 3);
  }

  const hasSignals = signals.productIds.size > 0 || signals.categories.size > 0 || signals.brands.size > 0;

  return {
    product_id: Number(deal.product_id),
    product_name: product.name,
    category: product.category || 'General',
    brand: product.brand || null,
    image_url: product.image_url || null,
    retailer: retailer?.name || 'Unknown retailer',
    original_price: Math.round(originalPrice * 100) / 100,
    discounted_price: Math.round(discountedPrice * 100) / 100,
    discount_percentage: Math.round(discountPercentage * 100) / 100,
    retailer_id: Number(deal.retailer_id || 0),
    supermarket_id: nearestBranch?.supermarket_id || Number(deal.retailer_id || 0),
    supermarket_name: nearestBranch?.branch_name || retailer?.name || 'Unknown supermarket',
    distance: nearestBranch?.distance_km,
    reason: signals.productIds.has(Number(deal.product_id))
      ? 'A saved product is on deal'
      : signals.categories.has(categoryKey)
      ? `Based on your ${product.category || 'shopping'} preferences`
      : hasSignals
      ? 'Picked from your shopping activity'
      : 'Strong value deal right now',
    strategy: hasSignals ? 'content_based' : 'cold_start',
    content_score: Math.round(score * 10) / 10,
    score: Math.round(score * 10) / 10,
    valid_from: deal.start_date,
    valid_to: deal.end_date,
  };
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const { url, key, ok } = getConfig();
  if (!ok) {
    return res.status(500).json({ error: 'Missing Supabase configuration' });
  }

  const userId = Array.isArray(req.query.user_id) ? req.query.user_id[0] : req.query.user_id;
  if (!userId) {
    return res.status(400).json({ error: 'user_id is required' });
  }

  const limitRaw = Array.isArray(req.query.limit) ? req.query.limit[0] : req.query.limit;
  const limit = Math.min(50, Math.max(1, parseInt(String(limitRaw || '20'), 10) || 20));
  const latitudeRaw = Array.isArray(req.query.latitude) ? req.query.latitude[0] : req.query.latitude;
  const longitudeRaw = Array.isArray(req.query.longitude) ? req.query.longitude[0] : req.query.longitude;
  const latitude = latitudeRaw !== undefined ? Number(latitudeRaw) : undefined;
  const longitude = longitudeRaw !== undefined ? Number(longitudeRaw) : undefined;
  const today = new Date().toISOString().split('T')[0];

  const select = [
    'deal_id',
    'product_id',
    'retailer_id',
    'title',
    'deal_price',
    'original_price',
    'discount',
    'start_date',
    'end_date',
    'products(name,category,brand,image_url)',
    'retailers(name)',
  ].join(',');

  try {
    const [signals, activeDeals, nearestBranches] = await Promise.all([
      getUserSignals(url, key, String(userId)),
      tryFetchJson(
        `${url}/rest/v1/deals?select=${encodeURIComponent(select)}&end_date=gte.${today}&order=discount.desc.nullslast&order=deal_price.asc&limit=120`,
        key
      ),
      getNearestBranchMap(url, key, latitude, longitude),
    ]);

    const deals = Array.isArray(activeDeals) && activeDeals.length > 0
      ? activeDeals
      : await tryFetchJson(
          `${url}/rest/v1/deals?select=${encodeURIComponent(select)}&order=end_date.desc&order=discount.desc.nullslast&limit=120`,
          key
        );

    const recommendations = (Array.isArray(deals) ? deals : [])
      .map((deal: any) => scoreDeal(deal, signals, nearestBranches))
      .filter(Boolean)
      .sort((a: any, b: any) => b.score - a.score)
      .slice(0, limit);

    return res.status(200).json({
      success: true,
      count: recommendations.length,
      recommendations,
    });
  } catch (error: any) {
    return res.status(500).json({
      error: 'Failed to get recommendations',
      details: error?.message || 'Unknown error',
    });
  }
}
