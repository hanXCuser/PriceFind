import { supabase } from '@/lib/supabase';

export type DealSnapshot = {
  deal_id: number;
  product_id: number;
  retailer_id: number;
  supermarket_id?: number | null;
  deal_price: number;
  original_price?: number | null;
  discount?: number | null;
  start_date: string;
  end_date: string;
  title?: string | null;
  retailer_name?: string;
  supermarket_name?: string;
  product_name?: string;
  category?: string | null;
  brand?: string | null;
};

export type StoreRecommendation = {
  storeKey: string;
  retailerId?: number;
  supermarketId?: number | null;
  supermarketName: string;
  retailerName: string;
  totalCost: number;
  itemCoverage: number;
  missingItems: number;
  distanceKm?: number;
};

export type ComparableProductSeed = {
  product_id?: number;
  name?: string;
  brand?: string | null;
  category?: string | null;
  unit?: string | null;
  image_url?: string | null;
  description?: string | null;
};

type ComparisonDescriptor = {
  name: string;
  brand: string;
  category: string;
};

type BranchSnapshot = {
  supermarket_id: number;
  retailer_id: number;
  branch_name?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  is_active?: boolean | null;
};

function getToday() {
  return new Date().toISOString().split('T')[0];
}

function normalizeRelation<T>(value: T | T[] | null | undefined): T | null {
  if (!value) return null;
  return Array.isArray(value) ? value[0] || null : value;
}

function normalizeName(value?: string | null) {
  return String(value || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractMeaningfulTokens(value?: string | null) {
  const stopWords = new Set([
    'and',
    'for',
    'the',
    'with',
    'from',
    'pack',
    'packs',
    'piece',
    'pieces',
    'item',
    'items',
    'product',
    'products',
    'fresh',
    'new',
    'large',
    'small',
    'medium',
    'kg',
    'g',
    'mg',
    'ml',
    'cl',
    'l',
    'lt',
    'x',
  ]);

  return normalizeName(value)
    .split(' ')
    .filter((token) => token.length > 2 && !stopWords.has(token) && !/^\d+$/.test(token));
}

function buildComparisonDescriptor(
  product?: ComparableProductSeed | null,
  title?: string | null
): ComparisonDescriptor {
  return {
    name: normalizeName(product?.name || title),
    brand: normalizeName(product?.brand),
    category: normalizeName(product?.category),
  };
}

function scoreNameSimilarity(targetName: string, candidateName: string) {
  if (!targetName || !candidateName) return 0;
  if (targetName === candidateName) return 100;
  if (targetName.includes(candidateName) || candidateName.includes(targetName)) return 80;

  const targetTokens = new Set(targetName.split(' ').filter((token) => token.length > 2));
  const candidateTokens = new Set(candidateName.split(' ').filter((token) => token.length > 2));
  if (targetTokens.size === 0 || candidateTokens.size === 0) return 0;

  let overlap = 0;
  targetTokens.forEach((token) => {
    if (candidateTokens.has(token)) overlap += 1;
  });

  return (overlap / Math.max(targetTokens.size, candidateTokens.size)) * 100;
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

async function fetchDealsForProducts(productIds: number[]) {
  if (productIds.length === 0) {
    return [];
  }

  const select = `
    deal_id,
    product_id,
    retailer_id,
    title,
    deal_price,
    original_price,
    discount,
    start_date,
    end_date,
    created_at,
    products (
      product_id,
      name,
      category,
      brand,
      unit
    ),
    retailers (
      name
    )
  `;

  let { data, error } = await supabase
    .from('deals')
    .select(select)
    .in('product_id', productIds)
    .gte('end_date', getToday())
    .order('deal_price', { ascending: true });

  if (error) {
    console.error('Error fetching active deals for products:', error);
    return [];
  }

  if (!data || data.length === 0) {
    const fallback = await supabase
      .from('deals')
      .select(select)
      .in('product_id', productIds)
      .order('end_date', { ascending: false })
      .order('deal_price', { ascending: true });

    if (fallback.error) {
      console.error('Error fetching fallback deals for products:', fallback.error);
      return [];
    }

    data = fallback.data;
  }

  return data || [];
}

async function fetchProductsByIds(productIds: number[]) {
  if (productIds.length === 0) {
    return [];
  }

  const { data, error } = await supabase
    .from('products')
    .select('product_id, name, brand, category, unit')
    .in('product_id', productIds);

  if (error) {
    console.error('Error fetching products for deal fallback:', error);
    return [];
  }

  return data || [];
}

async function fetchAllDealsCatalog() {
  const select = `
    deal_id,
    product_id,
    retailer_id,
    title,
    deal_price,
    original_price,
    discount,
    start_date,
    end_date,
    created_at,
    products (
      product_id,
      name,
      category,
      brand,
      unit
    ),
    retailers (
      name
    )
  `;

  const { data, error } = await supabase
    .from('deals')
    .select(select)
    .order('start_date', { ascending: false })
    .order('end_date', { ascending: false });

  if (error) {
    console.error('Error fetching full deals catalog fallback:', error);
    return [];
  }

  return data || [];
}

function getDealSortScore(row: any) {
  const createdAt = Date.parse(String(row?.created_at || ''));
  if (Number.isFinite(createdAt)) return createdAt;

  const startDate = Date.parse(String(row?.start_date || ''));
  if (Number.isFinite(startDate)) return startDate;

  const endDate = Date.parse(String(row?.end_date || ''));
  if (Number.isFinite(endDate)) return endDate;

  const dealId = Number(row?.deal_id || 0);
  return Number.isFinite(dealId) ? dealId : 0;
}

function buildSnapshotFromRow(row: any, productIdOverride?: number): DealSnapshot {
  const product = normalizeRelation(row.products);
  const retailer = normalizeRelation(row.retailers);

  return {
    deal_id: Number(row.deal_id),
    product_id: productIdOverride ?? Number(row.product_id),
    retailer_id: Number(row.retailer_id || 0),
    supermarket_id: null,
    deal_price: Number(row.deal_price || 0),
    original_price: row.original_price ? Number(row.original_price) : null,
    discount: row.discount ? Number(row.discount) : null,
    start_date: row.start_date,
    end_date: row.end_date,
    title: row.title,
    retailer_name: retailer?.name || 'Unknown retailer',
    supermarket_name: retailer?.name || 'Unknown supermarket',
    product_name: product?.name,
    category: product?.category || null,
    brand: product?.brand || null,
  };
}

async function fetchBranchesByRetailerIds(retailerIds: number[]) {
  if (!retailerIds.length) {
    return [] as BranchSnapshot[];
  }

  const { data, error } = await supabase
    .from('supermarkets')
    .select('supermarket_id, retailer_id, branch_name, latitude, longitude, is_active')
    .in('retailer_id', retailerIds)
    .eq('is_active', true);

  if (error) {
    console.error('Error fetching branches for retailers:', error);
    return [] as BranchSnapshot[];
  }

  return (data || []) as BranchSnapshot[];
}

function pickNearestBranch(
  branches: BranchSnapshot[],
  userLocation?: { latitude: number; longitude: number } | null
) {
  if (!branches.length) return null;
  if (!userLocation) {
    return {
      branch: branches[0],
      distanceKm: undefined as number | undefined,
    };
  }

  let best: { branch: BranchSnapshot; distanceKm: number } | null = null;

  for (const branch of branches) {
    const latitude = Number(branch.latitude);
    const longitude = Number(branch.longitude);
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) continue;

    const distanceKm = calculateDistanceKm(
      userLocation.latitude,
      userLocation.longitude,
      latitude,
      longitude
    );

    if (!best || distanceKm < best.distanceKm) {
      best = { branch, distanceKm };
    }
  }

  if (best) return best;

  return {
    branch: branches[0],
    distanceKm: undefined as number | undefined,
  };
}

export async function fetchBestDealsMap(productIds: number[]) {
  const deals = await fetchDealsForProducts(productIds);
  const bestDeals = new Map<number, DealSnapshot>();

  for (const row of deals as any[]) {
    const product = normalizeRelation(row.products);
    const retailer = normalizeRelation(row.retailers);
    const productId = Number(row.product_id);
    const price = Number(row.deal_price || 0);

    if (!Number.isFinite(productId) || !Number.isFinite(price) || price <= 0) {
      continue;
    }

    const current = bestDeals.get(productId);
    if (current && current.deal_price <= price) {
      continue;
    }

    bestDeals.set(productId, buildSnapshotFromRow(row));
  }

  const missingProductIds = productIds.filter((productId) => !bestDeals.has(productId));
  if (missingProductIds.length > 0) {
    const [missingProducts, catalogDeals] = await Promise.all([
      fetchProductsByIds(missingProductIds),
      fetchAllDealsCatalog(),
    ]);

    for (const product of missingProducts as any[]) {
      const targetName = normalizeName(product?.name);
      const targetBrand = normalizeName(product?.brand);
      const targetUnit = normalizeName(product?.unit);

      if (!targetName) {
        continue;
      }

      const match = (catalogDeals as any[])
        .filter((row) => {
          const rowProduct = normalizeRelation(row.products);
          const rowName = normalizeName(rowProduct?.name || row.title);
          const rowBrand = normalizeName(rowProduct?.brand);
          const rowUnit = normalizeName(rowProduct?.unit);

          if (rowName !== targetName) {
            return false;
          }

          if (targetBrand && rowBrand && targetBrand !== rowBrand) {
            return false;
          }

          if (targetUnit && rowUnit && targetUnit !== rowUnit) {
            return false;
          }

          return true;
        })
        .sort((a, b) => {
          const recencyDiff = getDealSortScore(b) - getDealSortScore(a);
          if (recencyDiff !== 0) {
            return recencyDiff;
          }

          return Number(a.deal_price || 0) - Number(b.deal_price || 0);
        })[0];

      if (match) {
        bestDeals.set(Number(product.product_id), buildSnapshotFromRow(match, Number(product.product_id)));
      }
    }
  }

  return bestDeals;
}

export async function fetchComparableDealsForProduct(
  productId: number,
  seedProduct?: ComparableProductSeed | null
) {
  const baseSelect = `
      deal_id,
      product_id,
      retailer_id,
      title,
      deal_price,
      original_price,
      discount,
      start_date,
      end_date,
      products (
        product_id,
        name,
        brand,
        category,
        unit,
        image_url,
        description
      ),
      retailers (
        retailer_id,
        name
      )
    `;

  let { data: exactDeals, error: exactDealsError } = await supabase
    .from('deals')
    .select(baseSelect)
    .eq('product_id', productId)
    .gte('end_date', getToday())
    .order('deal_price', { ascending: true })
    .limit(50);

  if (exactDealsError) {
    console.error('Error loading exact comparison deals:', exactDealsError);
    return [];
  }

  if (!exactDeals || exactDeals.length === 0) {
    const exactFallback = await supabase
      .from('deals')
      .select(baseSelect)
      .eq('product_id', productId)
      .order('end_date', { ascending: false })
      .order('deal_price', { ascending: true })
      .limit(50);

    if (exactFallback.error) {
      console.error('Error loading fallback exact comparison deals:', exactFallback.error);
      return [];
    }

    exactDeals = exactFallback.data || [];
  }

  const { data: product, error: productError } = await supabase
    .from('products')
    .select('product_id,name,brand,category,unit,image_url,description')
    .eq('product_id', productId)
    .maybeSingle();

  if (productError) {
    console.error('Error loading product for comparisons:', productError);
  }

  const exactProduct = exactDeals.length > 0 ? normalizeRelation((exactDeals[0] as any).products) : null;
  const resolvedProduct = (product as ComparableProductSeed | null) || seedProduct || exactProduct;

  if (!resolvedProduct) {
    return (exactDeals || []).sort((a: any, b: any) => Number(a.deal_price || 0) - Number(b.deal_price || 0));
  }

  const exactTitle = exactDeals.length > 0 ? (exactDeals[0] as any).title : null;
  const targetDescriptor = buildComparisonDescriptor(resolvedProduct, exactTitle);
  const targetName = targetDescriptor.name;
  const targetBrand = targetDescriptor.brand;
  const targetCategory = targetDescriptor.category;
  const targetTokens = extractMeaningfulTokens(resolvedProduct.name || exactTitle);

  let { data: candidateDeals, error } = await supabase
    .from('deals')
    .select(baseSelect)
    .gte('end_date', getToday())
    .order('deal_price', { ascending: true })
    .limit(1000);

  if (error) {
    console.error('Error loading active comparison candidates:', error);
    return (exactDeals || []).sort((a: any, b: any) => Number(a.deal_price || 0) - Number(b.deal_price || 0));
  }

  if (!candidateDeals || candidateDeals.length === 0) {
    const fallback = await supabase
      .from('deals')
      .select(baseSelect)
      .order('end_date', { ascending: false })
      .order('deal_price', { ascending: true })
      .limit(1000);

    if (fallback.error) {
      console.error('Error loading fallback comparison candidates:', fallback.error);
      return (exactDeals || []).sort((a: any, b: any) => Number(a.deal_price || 0) - Number(b.deal_price || 0));
    }

    candidateDeals = fallback.data;
  }

  const uniqueDeals = new Map<number, any>();
  [...(exactDeals || []), ...(candidateDeals || [])].forEach((row: any) => {
    if (!row?.deal_id) return;
    uniqueDeals.set(Number(row.deal_id), row);
  });

  const filtered = Array.from(uniqueDeals.values()).filter((row: any) => {
    const candidateProduct = normalizeRelation(row.products);
    const descriptor = buildComparisonDescriptor(candidateProduct, row.title);
    if (!descriptor.name) return false;

    const candidateName = descriptor.name;
    const candidateBrand = descriptor.brand;
    const candidateCategory = descriptor.category;
    const candidateTokens = extractMeaningfulTokens(candidateProduct?.name || row.title);
    const sharedTokenCount = targetTokens.filter((token) => candidateTokens.includes(token)).length;

    if (Number(row.product_id) === productId) {
      return true;
    }

    const nameScore = scoreNameSimilarity(targetName, candidateName);
    const sameBrand = targetBrand && candidateBrand && targetBrand === candidateBrand;
    const sameCategory = targetCategory && candidateCategory && targetCategory === candidateCategory;
    const singleKeywordMatch =
      targetTokens.length === 1 &&
      candidateTokens.includes(targetTokens[0]) &&
      (sameCategory || sameBrand || nameScore >= 35);

    return (
      nameScore >= 55 ||
      (sameBrand && (nameScore >= 35 || sharedTokenCount >= 1)) ||
      (sameCategory && (sharedTokenCount >= 1 || nameScore >= 35)) ||
      sharedTokenCount >= 2 ||
      (targetTokens.length > 0 && sharedTokenCount === targetTokens.length) ||
      singleKeywordMatch
    );
  });

  return filtered.sort((a: any, b: any) => Number(a.deal_price || 0) - Number(b.deal_price || 0));
}

export async function fetchStoreRecommendationForProducts(
  productIds: number[],
  userLocation?: { latitude: number; longitude: number } | null
) {
  const deals = await fetchDealsForProducts(productIds);
  if (deals.length === 0) {
    return null;
  }

  const bestByProductAndRetailer = new Map<string, DealSnapshot>();

  for (const row of deals as any[]) {
    const product = normalizeRelation(row.products);
    const retailer = normalizeRelation(row.retailers);
    const productId = Number(row.product_id);
    const retailerId = Number(row.retailer_id || 0);
    const price = Number(row.deal_price || 0);

    if (!Number.isFinite(productId) || !Number.isFinite(retailerId) || !Number.isFinite(price) || price <= 0) {
      continue;
    }

    const key = `${retailerId}:${productId}`;
    const current = bestByProductAndRetailer.get(key);
    if (current && current.deal_price <= price) {
      continue;
    }

    bestByProductAndRetailer.set(key, {
      deal_id: Number(row.deal_id),
      product_id: productId,
      retailer_id: retailerId,
      supermarket_id: null,
      deal_price: price,
      original_price: row.original_price ? Number(row.original_price) : null,
      discount: row.discount ? Number(row.discount) : null,
      start_date: row.start_date,
      end_date: row.end_date,
      title: row.title,
      retailer_name: retailer?.name || 'Unknown retailer',
      supermarket_name: retailer?.name || 'Unknown supermarket',
      product_name: product?.name,
      category: product?.category || null,
      brand: product?.brand || null,
    });
  }

  const retailerIds = Array.from(
    new Set(Array.from(bestByProductAndRetailer.values()).map((deal) => deal.retailer_id).filter(Boolean))
  );
  const branches = await fetchBranchesByRetailerIds(retailerIds);
  const branchesByRetailer = new Map<number, BranchSnapshot[]>();

  for (const branch of branches) {
    const retailerId = Number(branch.retailer_id);
    const current = branchesByRetailer.get(retailerId) || [];
    current.push(branch);
    branchesByRetailer.set(retailerId, current);
  }

  const summaries = new Map<string, StoreRecommendation>();

  bestByProductAndRetailer.forEach((deal) => {
    const retailerId = deal.retailer_id;
    const storeKey = `retailer:${retailerId}`;
    const current = summaries.get(storeKey);
    const nearest = pickNearestBranch(branchesByRetailer.get(retailerId) || [], userLocation);

    if (!current) {
      summaries.set(storeKey, {
        storeKey,
        retailerId,
        supermarketId: nearest?.branch.supermarket_id || null,
        supermarketName: nearest?.branch.branch_name || deal.retailer_name || 'Unknown supermarket',
        retailerName: deal.retailer_name || 'Unknown retailer',
        totalCost: deal.deal_price,
        itemCoverage: 1,
        missingItems: 0,
        distanceKm: nearest?.distanceKm,
      });
      return;
    }

    current.totalCost += deal.deal_price;
    current.itemCoverage += 1;
    if (
      nearest?.distanceKm !== undefined &&
      (current.distanceKm === undefined || nearest.distanceKm < current.distanceKm)
    ) {
      current.distanceKm = nearest.distanceKm;
      current.supermarketId = nearest.branch.supermarket_id;
      current.supermarketName = nearest.branch.branch_name || current.supermarketName;
    }
  });

  const requiredItems = new Set(productIds).size;
  const ranked = Array.from(summaries.values()).map((summary) => ({
    ...summary,
    missingItems: Math.max(requiredItems - summary.itemCoverage, 0),
  }));

  ranked.sort((a, b) => {
    if (a.missingItems !== b.missingItems) return a.missingItems - b.missingItems;
    if (a.totalCost !== b.totalCost) return a.totalCost - b.totalCost;
    if (a.distanceKm !== undefined && b.distanceKm !== undefined) return a.distanceKm - b.distanceKm;
    if (a.distanceKm !== undefined) return -1;
    if (b.distanceKm !== undefined) return 1;
    return 0;
  });

  return ranked[0] || null;
}

export async function fetchRetailerDistanceMap(userLocation?: { latitude: number; longitude: number } | null) {
  const map = new Map<number, number>();
  if (!userLocation) {
    return map;
  }

  const { data, error } = await supabase
    .from('supermarkets')
    .select('retailer_id, latitude, longitude, is_active')
    .eq('is_active', true)
    .not('retailer_id', 'is', null)
    .not('latitude', 'is', null)
    .not('longitude', 'is', null);

  if (error) {
    console.error('Error fetching retailer distances:', error);
    return map;
  }

  for (const row of data || []) {
    const retailerId = Number((row as any).retailer_id);
    const latitude = Number((row as any).latitude);
    const longitude = Number((row as any).longitude);

    if (!Number.isFinite(retailerId) || !Number.isFinite(latitude) || !Number.isFinite(longitude)) {
      continue;
    }

    const distanceKm = calculateDistanceKm(userLocation.latitude, userLocation.longitude, latitude, longitude);
    const current = map.get(retailerId);
    if (current === undefined || distanceKm < current) {
      map.set(retailerId, distanceKm);
    }
  }

  return map;
}
