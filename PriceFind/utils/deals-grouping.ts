import { supabase } from '@/lib/supabase';

export interface Deal {
  deal_id: number;
  product_id: number;
  retailer_id: number;
  title?: string;
  description?: string;
  deal_price: number;
  original_price?: number;
  discount?: number;
  start_date: string;
  end_date: string;
  created_at?: string;
  retailers?: {
    retailer_id: number;
    name: string;
  };
}

export interface Product {
  product_id: number;
  name: string;
  brand?: string;
  category?: string;
  unit?: string;
  image_url?: string;
  description?: string;
}

export interface DealWithProduct extends Deal {
  products?: Product;
}

export interface GroupedDeals {
  dateRange: string;
  startDate: string;
  endDate: string;
  dealCount: number;
  deals: DealWithProduct[];
}

function normalizeDealText(value: unknown) {
  return String(value ?? '')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function getDealIdentityKey(deal: any) {
  const retailerId = Number(deal?.retailer_id || 0);
  const product = deal?.products;
  const productId = Number(product?.product_id ?? deal?.product_id ?? 0);
  const nameKey = normalizeDealText(product?.name || deal?.title);
  const brandKey = normalizeDealText(product?.brand);
  const unitKey = normalizeDealText(product?.unit);

  if (nameKey) {
    return `${retailerId}|${nameKey}|${brandKey}|${unitKey}`;
  }

  return `${retailerId}|product:${productId}`;
}

function getDealRecencyScore(deal: any) {
  const createdAt = Date.parse(String(deal?.created_at || ''));
  if (Number.isFinite(createdAt)) {
    return createdAt;
  }

  const startDate = Date.parse(String(deal?.start_date || ''));
  if (Number.isFinite(startDate)) {
    return startDate;
  }

  const endDate = Date.parse(String(deal?.end_date || ''));
  if (Number.isFinite(endDate)) {
    return endDate;
  }

  const dealId = Number(deal?.deal_id || 0);
  return Number.isFinite(dealId) ? dealId : 0;
}

function dedupeDealsByLatestProductRetailer<T extends DealWithProduct>(deals: T[]) {
  const latestDeals = new Map<string, T>();

  for (const deal of deals) {
    const key = getDealIdentityKey(deal);
    const current = latestDeals.get(key);

    if (!current || getDealRecencyScore(deal) >= getDealRecencyScore(current)) {
      latestDeals.set(key, deal);
    }
  }

  return Array.from(latestDeals.values());
}

/**
 * Fetch all active deals grouped by their valid date range
 * @param limit Optional limit per group (default: no limit)
 * @returns Array of grouped deals sorted by expiration date (closest first)
 */
export async function fetchDealsGroupedByDateRange(limit?: number): Promise<GroupedDeals[]> {
  const today = new Date().toISOString().split('T')[0];
  
  // Fetch all active deals with product and retailer information
  const { data: deals, error } = await supabase
    .from('deals')
    .select(`
      *,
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
    `)
    .gte('end_date', today)
    .order('start_date', { ascending: false })
    .order('end_date', { ascending: false });

  if (error) {
    console.error('❌ Error fetching deals:', error);
    throw error;
  }

  if (!deals || deals.length === 0) {
    return [];
  }

  // Group deals by date range
  const groupedMap = new Map<string, GroupedDeals>();

  deals.forEach((deal: any) => {
    const key = `${deal.start_date}|${deal.end_date}`;
    
    if (!groupedMap.has(key)) {
      groupedMap.set(key, {
        dateRange: formatDateRange(deal.start_date, deal.end_date),
        startDate: deal.start_date,
        endDate: deal.end_date,
        dealCount: 0,
        deals: []
      });
    }
    
    const group = groupedMap.get(key)!;
    
    // Apply limit if specified
    if (!limit || group.deals.length < limit) {
      group.deals.push(deal);
    }
    group.dealCount++;
  });

  // Convert map to array and sort by end date (closest expiry first)
  return Array.from(groupedMap.values()).sort((a, b) => {
    return new Date(a.endDate).getTime() - new Date(b.endDate).getTime();
  });
}

/**
 * Format date range for display
 * @param startDate ISO date string
 * @param endDate ISO date string
 * @returns Formatted date range string
 */
export function formatDateRange(startDate: string, endDate: string): string {
  const start = new Date(startDate);
  const end = new Date(endDate);
  
  const options: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric', year: 'numeric' };
  
  // Check if it's the same month and year
  if (start.getMonth() === end.getMonth() && start.getFullYear() === end.getFullYear()) {
    const monthYear = start.toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
    return `${start.getDate()}-${end.getDate()} ${monthYear}`;
  }
  
  // Check if it's the same year
  if (start.getFullYear() === end.getFullYear()) {
    const startMonth = start.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
    const endMonth = end.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
    return `${startMonth} - ${endMonth}, ${start.getFullYear()}`;
  }
  
  const startFormatted = start.toLocaleDateString('en-US', options);
  const endFormatted = end.toLocaleDateString('en-US', options);
  return `${startFormatted} - ${endFormatted}`;
}

/**
 * Fetch deals for a specific date range
 * @param startDate Start date in ISO format (YYYY-MM-DD)
 * @param endDate End date in ISO format (YYYY-MM-DD)
 * @returns Array of deals for the specified date range
 */
export async function fetchDealsByDateRange(startDate: string, endDate: string): Promise<DealWithProduct[]> {
  const { data: deals, error } = await supabase
    .from('deals')
    .select(`
      *,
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
    `)
    .eq('start_date', startDate)
    .eq('end_date', endDate)
    .order('deal_price', { ascending: true });

  if (error) {
    console.error('❌ Error fetching deals:', error);
    throw error;
  }

  return dedupeDealsByLatestProductRetailer((deals as DealWithProduct[]) || []);
}

export interface CheapestProduct {
  product_id: number;
  name: string;
  brand?: string;
  category?: string;
  unit?: string;
  image_url?: string;
  description?: string;
  cheapest_price: number;
  original_price?: number;
  discount?: number;
  store_name: string;
  retailer_id: number;
  deal_id: number;
  savings?: number;
}

function getSearchScore(product: CheapestProduct, query: string) {
  const normalizedQuery = query.trim().toLowerCase();
  if (!normalizedQuery) return 0;

  const name = product.name.toLowerCase();
  const brand = product.brand?.toLowerCase() || '';
  const category = product.category?.toLowerCase() || '';
  const description = product.description?.toLowerCase() || '';

  if (name === normalizedQuery) return 100;
  if (name.startsWith(normalizedQuery)) return 85;
  if (name.includes(normalizedQuery)) return 70;
  if (brand.startsWith(normalizedQuery)) return 55;
  if (brand.includes(normalizedQuery)) return 45;
  if (description.startsWith(normalizedQuery)) return 40;
  if (description.includes(normalizedQuery)) return 30;
  if (category.startsWith(normalizedQuery)) return 35;
  if (category.includes(normalizedQuery)) return 25;
  return 0;
}
export interface RetailerDeals {
  retailer_id: number;
  retailer_name: string;
  deal_title: string;
  start_date: string;
  end_date: string;
  dateRange: string;
  deal_count: number;
}

/**
 * Fetch cheapest products across all stores
 * @param limit Number of products to return (default: 20)
 * @param category Optional category filter
 * @returns Array of products with their cheapest prices
 */
export async function fetchCheapestProducts(
  limit: number = 20,
  category?: string,
  searchQuery?: string
): Promise<CheapestProduct[]> {
  const today = new Date().toISOString().split('T')[0];

  const baseSelect = `
      *,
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

  let { data: deals, error } = await supabase
    .from('deals')
    .select(baseSelect)
    .gte('end_date', today)
    .order('deal_price', { ascending: true });

  if (error) {
    console.error('Error fetching cheapest products:', error);
    return [];
  }

  if (!deals || deals.length === 0) {
    const fallback = await supabase
      .from('deals')
      .select(baseSelect)
      .order('end_date', { ascending: false })
      .order('deal_price', { ascending: true })
      .limit(Math.max(limit * 4, 40));

    if (fallback.error) {
      console.error('Error fetching fallback cheapest products:', fallback.error);
      return [];
    }

    deals = fallback.data;
  }

  if (!deals || deals.length === 0) {
    return [];
  }

  let filteredDeals = dedupeDealsByLatestProductRetailer((deals as DealWithProduct[]) || []);
  if (category && category !== 'All') {
    filteredDeals = deals.filter((deal: any) =>
      deal.products?.category?.toLowerCase() === category.toLowerCase()
    );
  }

  const normalizedSearch = searchQuery?.trim().toLowerCase();
  if (normalizedSearch) {
    filteredDeals = filteredDeals.filter((deal: any) => {
      const name = deal.products?.name?.toLowerCase() || '';
      const brand = deal.products?.brand?.toLowerCase() || '';
      const categoryName = deal.products?.category?.toLowerCase() || '';
      const description = deal.products?.description?.toLowerCase() || '';
      const title = deal.title?.toLowerCase() || '';

      return (
        name.includes(normalizedSearch) ||
        brand.includes(normalizedSearch) ||
        categoryName.includes(normalizedSearch) ||
        description.includes(normalizedSearch) ||
        title.includes(normalizedSearch)
      );
    });
  }

  const productMap = new Map<number, CheapestProduct>();

  filteredDeals.forEach((deal: any) => {
    if (!deal.products || !deal.products.product_id) return;

    const productId = deal.products.product_id;
    const storeName = deal.retailers?.name || 'Unknown Store';

    if (!productMap.has(productId)) {
      const allPricesForProduct = filteredDeals
        .filter((d: any) => d.product_id === productId)
        .map((d: any) => d.deal_price);

      const avgPrice = allPricesForProduct.length > 1
        ? allPricesForProduct.reduce((a: number, b: number) => a + b, 0) / allPricesForProduct.length
        : deal.original_price || deal.deal_price;

      const savings = avgPrice - deal.deal_price;

      productMap.set(productId, {
        product_id: productId,
        name: deal.products.name,
        brand: deal.products.brand,
        category: deal.products.category,
        unit: deal.products.unit,
        image_url: deal.products.image_url,
        description: deal.products.description,
        cheapest_price: deal.deal_price,
        original_price: deal.original_price,
        discount: deal.discount,
        store_name: storeName,
        retailer_id: deal.retailer_id,
        deal_id: deal.deal_id,
        savings: savings > 0 ? savings : undefined,
      });
    }
  });

  return Array.from(productMap.values())
    .sort((a, b) => a.cheapest_price - b.cheapest_price)
    .slice(0, limit);
}

export async function fetchActiveDeals(
  limit?: number,
  category?: string,
  searchQuery?: string
): Promise<DealWithProduct[]> {
  const select = `
      *,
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

  let { data: deals, error } = await supabase
    .from('deals')
    .select(select)
    .order('end_date', { ascending: true })
    .order('deal_price', { ascending: true });

  if (error) {
    console.error('Error fetching active deals:', error);
    return [];
  }

  if (!deals || deals.length === 0) {
    const fallback = await supabase
      .from('deals')
      .select(select)
      .order('end_date', { ascending: false })
      .order('deal_price', { ascending: true })
      .limit(limit ? Math.max(limit * 4, 40) : 500);

    if (fallback.error) {
      console.error('Error fetching fallback active deals:', fallback.error);
      return [];
    }

    deals = fallback.data;
  }

  if (!deals || deals.length === 0) {
    return [];
  }

  let filteredDeals = dedupeDealsByLatestProductRetailer((deals as DealWithProduct[]) || []);

  if (category && category !== 'All') {
    filteredDeals = filteredDeals.filter((deal: any) =>
      deal.products?.category?.toLowerCase() === category.toLowerCase()
    );
  }

  const normalizedSearch = searchQuery?.trim().toLowerCase();
  if (normalizedSearch) {
    filteredDeals = filteredDeals.filter((deal: any) => {
      const name = deal.products?.name?.toLowerCase() || '';
      const brand = deal.products?.brand?.toLowerCase() || '';
      const categoryName = deal.products?.category?.toLowerCase() || '';
      const description = deal.products?.description?.toLowerCase() || '';
      const title = deal.title?.toLowerCase() || '';

      return (
        name.includes(normalizedSearch) ||
        brand.includes(normalizedSearch) ||
        categoryName.includes(normalizedSearch) ||
        description.includes(normalizedSearch) ||
        title.includes(normalizedSearch)
      );
    });
  }

  return limit ? filteredDeals.slice(0, limit) : filteredDeals;
}

/**
 * Fetch deals grouped by retailer/supermarket
 * @returns Array of retailer deals with counts
 */
export async function fetchDealsByRetailer(): Promise<RetailerDeals[]> {
  const baseSelect = `
      *,
      retailers (
        retailer_id,
        name
      )
    `;

  let { data: deals, error } = await supabase
    .from('deals')
    .select(baseSelect)
    .order('start_date', { ascending: false });

  if (error) {
    console.error('Error fetching retailer deals:', error);
    return [];
  }

  if (!deals || deals.length === 0) {
    const fallback = await supabase
      .from('deals')
      .select(baseSelect)
      .order('end_date', { ascending: false })
      .order('start_date', { ascending: false })
      .limit(250);

    if (fallback.error) {
      console.error('Error fetching fallback retailer deals:', fallback.error);
      return [];
    }

    deals = fallback.data;
  }

  if (!deals || deals.length === 0) {
    return [];
  }

  const retailerMap = new Map<string, RetailerDeals>();
  const dedupedDeals = dedupeDealsByLatestProductRetailer((deals as DealWithProduct[]) || []);

  dedupedDeals.forEach((deal: any) => {
    if (!deal.retailers) return;

    const key = `${deal.retailer_id}|${deal.start_date}|${deal.end_date}`;

    if (!retailerMap.has(key)) {
      const retailerName = deal.retailers.name;
      retailerMap.set(key, {
        retailer_id: deal.retailer_id,
        retailer_name: retailerName,
        deal_title: `${retailerName} Weekly Specials`,
        start_date: deal.start_date,
        end_date: deal.end_date,
        deal_count: 0,
        dateRange: formatDateRange(deal.start_date, deal.end_date),
      });
    }

    const group = retailerMap.get(key)!;
    group.deal_count++;
  });

  return Array.from(retailerMap.values()).sort((a, b) =>
    new Date(a.end_date).getTime() - new Date(b.end_date).getTime()
  );
}
export interface Supermarket {
  supermarket_id: number;
  name: string;
  logo_url?: string;
}

export interface Retailer {
  retailer_id: number;
  name: string;
}

export interface ProductDealComparison extends DealWithProduct {
  retailers?: Retailer;
}

/**
 * Fetch all active deals for a specific product across all supermarkets
 * @param productId The product ID to fetch deals for
 * @returns Array of deals sorted by price (cheapest first)
 */
export async function fetchAllDealsForProduct(productId: number): Promise<ProductDealComparison[]> {
  const today = new Date().toISOString().split('T')[0];
  
  const { data, error } = await supabase
    .from('deals')
    .select(`
      *,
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
    `)
    .eq('product_id', productId)
    .gte('end_date', today)
    .order('deal_price', { ascending: true });

  if (error) {
    console.error('❌ Error fetching product deals:', error);
    return [];
  }

  console.log(`✅ Found ${data?.length || 0} deals for product ${productId}`);
  return (data || []) as ProductDealComparison[];
}

/**
 * Fetch unique categories from the products table
 * @returns Array of category names starting with 'All'
 */
export async function fetchCategories(): Promise<string[]> {
  console.log('Fetching categories from products table');

  const { data, error } = await supabase
    .from('products')
    .select('category')
    .not('category', 'is', null);

  if (error) {
    console.error('Error fetching categories:', error);
    return ['All'];
  }

  if (!data || data.length === 0) {
    console.log('No categories found in database');
    return ['All'];
  }

  const normalizeCategory = (value: unknown) =>
    String(value ?? '')
      .replace(/[\u200B-\u200D\uFEFF]/g, '')
      .replace(/\s+/g, ' ')
      .trim();

  // Unique by normalized lowercase to avoid duplicate chips like "Dairy" / " dairy "
  const categoryMap = new Map<string, string>();
  for (const row of data as Array<{ category?: string | null }>) {
    const normalized = normalizeCategory(row.category);
    if (!normalized) continue;
    const key = normalized.toLowerCase();
    if (!categoryMap.has(key)) {
      categoryMap.set(key, normalized);
    }
  }

  const uniqueCategories = Array.from(categoryMap.values()).sort((a, b) =>
    a.localeCompare(b, undefined, { sensitivity: 'base' })
  );

  const categories = ['All', ...uniqueCategories];

  console.log(`Found ${uniqueCategories.length} unique categories`, uniqueCategories);
  return categories;
}






