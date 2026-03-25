import * as cheerio from 'cheerio';
import { BrochureOCRProcessor } from '../brochure-ocr';
import { DatabaseService } from '../database';
import { supabase } from '../supabase-node';
import { ScraperUtils } from '../utils';
export class WinnersScraper {
    utils;
    db;
    retailer = 'Winners';
    website = 'https://www.winners.mu';
    constructor() {
        this.utils = new ScraperUtils({
            baseUrl: this.website,
            headers: {
                'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
                'Accept-Language': 'en-US,en;q=0.9',
            },
        });
        this.db = new DatabaseService();
    }
    /**
     * Scrape brochure URLs from Winners ebrochure page
     */
    async scrapeBrochures() {
        const brochures = [];
        try {
            console.log('📖 Fetching Winners brochures...');
            const html = await this.utils.fetchPage('/ebrochure');
            const $ = cheerio.load(html);
            // Find Paperturn brochure links
            $('a[href*="paperturn-view.com"]').each((i, el) => {
                const url = $(el).attr('href');
                if (url) {
                    // Extract title from URL or default
                    const urlParts = url.split('/');
                    const slug = urlParts[urlParts.length - 1]?.split('?')[0] || '';
                    const title = slug.replace(/-/g, ' ').replace(/winners/gi, 'Winners').trim() || 'Winners Brochure';
                    brochures.push({
                        title: this.capitalizeTitle(title),
                        url,
                        validFrom: new Date().toISOString().split('T')[0],
                        validTo: this.getDefaultValidTo(),
                    });
                }
            });
            console.log(`✅ Found ${brochures.length} brochure(s)`);
        }
        catch (error) {
            console.error('❌ Error fetching brochures:', error.message);
        }
        return brochures;
    }
    /**
     * Capitalize title properly
     */
    capitalizeTitle(title) {
        return title
            .split(' ')
            .map(word => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
            .join(' ');
    }
    /**
     * Get default valid_to date (2 weeks from now)
     */
    getDefaultValidTo() {
        const date = new Date();
        date.setDate(date.getDate() + 14);
        return date.toISOString().split('T')[0];
    }
    /**
     * Save brochure to database
     */
    async saveBrochure(retailerId, brochure, uploadedBy = 1) {
        try {
            // Check if brochure already exists
            const { data: existing } = await supabase
                .from('pamphlets')
                .select('pamphlet_id')
                .eq('file_url', brochure.url)
                .eq('retailer_id', retailerId)
                .maybeSingle();
            if (existing) {
                console.log(`📖 Brochure already exists: ${brochure.title}`);
                return existing.pamphlet_id;
            }
            // Insert new brochure
            const { data, error } = await supabase
                .from('pamphlets')
                .insert({
                retailer_id: retailerId,
                uploaded_by: uploadedBy,
                uploaded_date: new Date().toISOString().split('T')[0],
                file_url: brochure.url,
                valid_from: brochure.validFrom,
                valid_to: brochure.validTo,
                status: 'processed',
            })
                .select('pamphlet_id')
                .single();
            if (error)
                throw error;
            console.log(`✅ Saved brochure: ${brochure.title}`);
            return data.pamphlet_id;
        }
        catch (error) {
            console.error(`❌ Error saving brochure: ${error.message}`);
            return null;
        }
    }
    /**
     * Convert extracted product to scraped product format
     */
    convertToScrapedProduct(extracted) {
        return {
            name: extracted.name,
            brand: extracted.brand,
            category: this.categorizeProduct(extracted.name),
            salePrice: extracted.salePrice,
            originalPrice: extracted.originalPrice,
            discount: extracted.discount,
            unit: extracted.unit,
            image_url: undefined, // Would need additional processing to extract from brochure
        };
    }
    /**
     * Simple category detection
     */
    categorizeProduct(name) {
        const nameLower = name.toLowerCase();
        const categories = {
            'Dairy': ['milk', 'cheese', 'butter', 'yogurt', 'cream'],
            'Beverages': ['juice', 'drink', 'water', 'tea', 'coffee', 'soda'],
            'Meat & Poultry': ['chicken', 'beef', 'pork', 'meat'],
            'Bakery': ['bread', 'buns', 'rolls'],
            'Fresh Produce': ['fruit', 'vegetable', 'lettuce', 'tomato'],
            'Pantry': ['pasta', 'rice', 'flour', 'sugar', 'oil'],
            'Snacks': ['chips', 'biscuits', 'cookies', 'crackers'],
            'Personal Care': ['soap', 'shampoo', 'toothpaste'],
        };
        for (const [category, keywords] of Object.entries(categories)) {
            if (keywords.some(keyword => nameLower.includes(keyword))) {
                return category;
            }
        }
        return 'Other';
    }
    /**
     * Attempt to extract deals from Paperturn brochure using OCR
     */
    async extractDealsFromBrochure(brochureUrl) {
        console.log('🔍 Extracting deals using OCR...');
        try {
            const ocrProcessor = new BrochureOCRProcessor();
            const products = await ocrProcessor.processBrochure(brochureUrl, 'Winners Brochure Deal', 5);
            console.log(`✅ OCR extracted ${products.length} products`);
            return products;
        }
        catch (error) {
            console.error('❌ OCR extraction error:', error.message);
            console.log('💡 Falling back to basic extraction...');
            // Fallback to old method
            return this.extractDealsBasic(brochureUrl);
        }
    }
    /**
     * Basic extraction fallback (without OCR)
     */
    async extractDealsBasic(brochureUrl) {
        const products = [];
        try {
            console.log('🔍 Attempting to extract deals from brochure...');
            const html = await this.utils.fetchPage(brochureUrl);
            const $ = cheerio.load(html);
            // Paperturn brochures are image-based, so we look for structured data
            // This might be in JSON-LD, meta tags, or embedded scripts
            // Try to find JSON-LD data
            $('script[type="application/ld+json"]').each((i, el) => {
                try {
                    const jsonData = JSON.parse($(el).html() || '{}');
                    // Process JSON-LD if it contains product info
                    if (jsonData['@type'] === 'Product') {
                        products.push({
                            name: jsonData.name,
                            salePrice: parseFloat(jsonData.offers?.price || 0),
                            image_url: jsonData.image,
                            url: brochureUrl,
                        });
                    }
                }
                catch (e) {
                    // Ignore JSON parse errors
                }
            });
            // Extract from visible text (limited effectiveness)
            const text = $('body').text();
            const pricePattern = /Rs\s*(\d+(?:\.\d{2})?)/gi;
            let match;
            while ((match = pricePattern.exec(text)) !== null) {
                // Extract price context (product name nearby)
                const startPos = Math.max(0, match.index - 100);
                const endPos = Math.min(text.length, match.index + 50);
                const context = text.substring(startPos, endPos).trim();
                // This is very basic - would need ML/OCR for better extraction
                console.log(`Found price: Rs ${match[1]} in context: ${context.substring(0, 50)}...`);
            }
            if (products.length === 0) {
                console.log('⚠️  Paperturn brochures use canvas/images - manual extraction or OCR needed');
                console.log('💡 Recommendation: Manually add featured deals or implement OCR solution');
            }
        }
        catch (error) {
            console.error('❌ Error extracting from brochure:', error.message);
        }
        return products;
    }
    /**
     * Scrape Winners deals (from promos page if available)
     */
    async scrapeDeals() {
        const errors = [];
        const products = [];
        try {
            console.log(`🛒 Scraping ${this.retailer}...`);
            // Try homepage first (where Promos section is), then other URLs
            const possibleUrls = [
                '/', // Homepage with "Promos" section
                '/promotions',
                '/specials',
                '/deals',
                '/offers',
                '/weekly-specials',
            ];
            let html = '';
            let successUrl = '';
            for (const url of possibleUrls) {
                try {
                    html = await this.utils.fetchPage(url);
                    successUrl = url;
                    console.log(`✅ Found Winners page at: ${url}`);
                    break;
                }
                catch (error) {
                    console.log(`❌ URL not found: ${url}`);
                    continue;
                }
            }
            if (!html) {
                errors.push('Could not find Winners promotions page');
                return {
                    success: false,
                    products,
                    deals: [],
                    errors,
                    retailer: this.retailer,
                    scrapedAt: new Date(),
                };
            }
            const $ = cheerio.load(html);
            // Updated selectors for Winners.mu homepage structure
            const selectors = {
                container: '.product-thumb, .product-item, .deal-item, .item, .product',
                name: '.name, .title, h3, h4, .product-name, .caption h4',
                price: '.price, .sale-price, .promo-price, .price-new, .price-old',
                originalPrice: '.original-price, .was, del, .price-tax',
                image: 'img',
                brand: '.brand, .manufacturer',
                category: '.category',
            };
            console.log(`🔍 Searching for products...`);
            console.log(`📍 Trying selectors on: ${successUrl}`);
            $(selectors.container).each((i, el) => {
                try {
                    const $el = $(el);
                    // Try multiple name selectors
                    const name = this.utils.sanitizeText($el.find(selectors.name).first().text() ||
                        $el.find('h2, h3, h4, .heading, .caption h4, a.product-name').first().text() ||
                        $el.find('a[href*="product"]').first().text());
                    if (!name || name.length < 2) {
                        // Skip if no valid product name
                        return;
                    }
                    // Try to find price with multiple patterns
                    // Winners uses .actual-price for sale price and .old-price for original
                    let price = 0;
                    const priceSelectors = [
                        '.actual-price', // Winners specific: actual sale price
                        '.price.actual-price',
                        '.price-new', '.sale-price', '.promo-price', '.price-current',
                        '.price', // Generic fallback
                        'span[class*="price"]', 'div[class*="price"]'
                    ];
                    for (const selector of priceSelectors) {
                        const priceText = $el.find(selector).first().text();
                        price = this.utils.extractPrice(priceText);
                        if (price > 0)
                            break;
                    }
                    // If still no price, try extracting from any text containing Rs or MUR
                    if (price === 0) {
                        const allText = $el.text();
                        const priceMatch = allText.match(/Rs\s*(\d+(?:[.,]\d{2})?)|MUR\s*(\d+(?:[.,]\d{2})?)/i);
                        if (priceMatch) {
                            price = parseFloat((priceMatch[1] || priceMatch[2]).replace(',', '.'));
                        }
                    }
                    if (price === 0) {
                        console.log(`⚠️  Skipping product "${name}" - no price found`);
                        return;
                    }
                    // Enhanced original price extraction (strikethrough/crossed out prices)
                    // Winners uses .old-price for strikethrough prices
                    let originalPrice;
                    const originalPriceSelectors = [
                        '.old-price', // Winners specific: strikethrough price
                        '.price.old-price',
                        'del', 'strike', 's', // HTML strikethrough elements
                        '.price-old', '.original-price', '.was-price', '.regular-price',
                        '.price-before', '.price-retail', '.list-price',
                        'span[style*="text-decoration: line-through"]',
                        'span[style*="text-decoration:line-through"]',
                        '.price-tax' // Sometimes used for original price
                    ];
                    for (const selector of originalPriceSelectors) {
                        const originalText = $el.find(selector).first().text();
                        const extracted = this.utils.extractPrice(originalText);
                        if (extracted > 0 && extracted > price) {
                            originalPrice = extracted;
                            break;
                        }
                    }
                    const discount = originalPrice && originalPrice > price
                        ? Math.round(((originalPrice - price) / originalPrice) * 100)
                        : undefined;
                    let image_url = $el.find(selectors.image).first().attr('src') ||
                        $el.find(selectors.image).first().attr('data-src') ||
                        $el.find(selectors.image).first().attr('data-lazy-src') ||
                        $el.find('img').first().attr('src');
                    if (image_url && !image_url.startsWith('http')) {
                        image_url = image_url.startsWith('//')
                            ? `https:${image_url}`
                            : `${this.website}${image_url.startsWith('/') ? '' : '/'}${image_url}`;
                    }
                    const product = {
                        name,
                        salePrice: price,
                        originalPrice,
                        discount,
                        image_url,
                        brand: this.utils.sanitizeText($el.find(selectors.brand).first().text()) || undefined,
                        category: this.utils.sanitizeText($el.find(selectors.category).first().text()) ||
                            this.categorizeProduct(name),
                        url: successUrl,
                    };
                    products.push(product);
                    // Enhanced logging to show original prices and discounts
                    if (originalPrice && discount) {
                        console.log(`✓ Found: ${name} - Rs ${price} (was Rs ${originalPrice}, ${discount}% off)`);
                    }
                    else {
                        console.log(`✓ Found: ${name} - Rs ${price}`);
                    }
                }
                catch (error) {
                    console.error(`Error parsing product ${i}:`, error.message);
                }
            });
            console.log(`✅ Scraped ${products.length} products from ${this.retailer}`);
            if (products.length === 0) {
                errors.push(`No products found. Check selectors at ${this.website}${successUrl}`);
            }
        }
        catch (error) {
            errors.push(`${this.retailer} scraper error: ${error.message}`);
        }
        return {
            success: errors.length === 0,
            products,
            deals: [],
            errors,
            retailer: this.retailer,
            scrapedAt: new Date(),
        };
    }
    async scrapeAndSave(supermarket_id, startDate, endDate) {
        let brochuresSaved = 0;
        let productsCreated = 0;
        let dealsCreated = 0;
        const errors = [];
        try {
            // Step 1: Scrape and save brochures
            console.log('\n📖 Step 1: Scraping brochures...');
            const retailer_id = await this.db.getOrCreateRetailer(this.retailer, this.website, 'Winners Supermarket Mauritius');
            const brochures = await this.scrapeBrochures();
            for (const brochure of brochures) {
                const pamphletId = await this.saveBrochure(retailer_id, brochure);
                if (pamphletId) {
                    brochuresSaved++;
                    // Step 2: Try to extract deals from brochure
                    console.log(`\n🔍 Step 2: Extracting deals from ${brochure.title}...`);
                    const extractedProducts = await this.extractDealsFromBrochure(brochure.url);
                    if (extractedProducts.length > 0) {
                        const result = await this.db.saveScrapedData(retailer_id, supermarket_id, extractedProducts, 'web_scraping', startDate, endDate, pamphletId);
                        productsCreated += result.productsCreated;
                        dealsCreated += result.dealsCreated;
                    }
                }
            }
            // Step 3: Try regular web scraping (promos page)
            console.log('\n🛒 Step 3: Attempting regular web scraping...');
            const webResult = await this.scrapeDeals();
            if (webResult.success && webResult.products.length > 0) {
                const result = await this.db.saveScrapedData(retailer_id, supermarket_id, webResult.products, 'web_scraping', startDate, endDate);
                productsCreated += result.productsCreated;
                dealsCreated += result.dealsCreated;
            }
            else {
                errors.push(...webResult.errors);
            }
            console.log('\n✅ Winners scraping completed!');
            console.log(`📊 Summary:`);
            console.log(`   - Brochures saved: ${brochuresSaved}`);
            console.log(`   - Products created: ${productsCreated}`);
            console.log(`   - Deals created: ${dealsCreated}`);
            return {
                success: brochuresSaved > 0 || dealsCreated > 0,
                productsCreated,
                dealsCreated,
                brochuresSaved,
                errors: errors.length > 0 ? errors : [],
            };
        }
        catch (error) {
            return {
                success: false,
                productsCreated: 0,
                dealsCreated: 0,
                brochuresSaved: 0,
                errors: [error.message],
            };
        }
    }
}
//# sourceMappingURL=winners-scraper.js.map