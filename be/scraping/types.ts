// Database types matching Supabase schema
export interface Product {
  product_id?: number;
  name: string;
  brand?: string;
  category?: string;
  unit?: string;
  image_url?: string;
  page_image_url?: string;
  image_bbox?: {
    x: number;
    y: number;
    width: number;
    height: number;
  };
  description?: string;
  created_at?: string;
}

export interface Deal {
  deal_id?: number;
  product_id?: number;
  supermarket_id?: number | null;
  retailer_id: number;
  pamphlet_id?: number;
  title: string;
  deal_price: number;
  original_price?: number;
  discount?: number;
  start_date: string;
  end_date: string;
  source: string;
  created_at?: string;
}

export interface Retailer {
  retailer_id?: number;
  name: string;
  description?: string;
  website_url: string;
}

export interface Supermarket {
  supermarket_id?: number;
  retailer_id: number;
  name: string;
  location?: string;
  contact_no?: string;
  logo_url?: string;
  opening_hours?: any;
  created_at?: string;
}

export interface ScraperConfig {
  baseUrl: string;
  headers?: Record<string, string>;
  timeout?: number;
  retryAttempts?: number;
  insecureTLS?: boolean;
}

export interface ScrapedProduct {
  name: string;
  brand?: string;
  category?: string;
  unit?: string;
  image_url?: string;
  page_image_url?: string;
  image_bbox?: {
    x: number;
    y: number;
    width: number;
    height: number;
  };
  description?: string;
  salePrice?: number;
  originalPrice?: number;
  discount?: number;
  ocrPrices?: number[];
  ocrNextPrices?: number[];
  ocrDiscountPercent?: number;
  ocrSourceLine?: string;
  ocrNextLine?: string;
  url?: string;
  dealTitle?: string;  // Deal/promotion name (not product name)
}

export interface ScraperResult {
  success: boolean;
  products: ScrapedProduct[];
  deals: Deal[];
  errors: string[];
  retailer: string;
  scrapedAt: Date;
}
