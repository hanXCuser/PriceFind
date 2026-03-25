import 'dotenv/config';
import { MUCataloguesScraper } from '../mu-catalogues/mu-catalogues-scraper';
import { DatabaseService } from '../database';
import { createClient } from '@supabase/supabase-js';
import { pathToFileURL } from 'url';
import pLimit from 'p-limit';
import { ScraperLogger } from '../utils';
import { normalizePriceHistorySource } from '../price-history-source';
const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL;
const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;
const supabase = createClient(supabaseUrl, supabaseKey);
const logger = new ScraperLogger({ scraper: 'run-mucatalogue' });
function isPlaceholderImageUrl(value) {
    const url = String(value || '').trim().toLowerCase();
    if (!url)
        return true;
    return (url.includes('your-image-url') ||
        url.includes('brochure-image.jpg') ||
        url.includes('brochure_page_image.jpg') ||
        url.includes('example.com') ||
        url.includes('placeholder'));
}
function sanitizeImageUrl(value) {
    const url = String(value || '').trim();
    if (!url)
        return undefined;
    if (isPlaceholderImageUrl(url))
        return undefined;
    if (url.startsWith('data:'))
        return undefined;
    if (!/^https?:\/\//i.test(url))
        return undefined;
    return url;
}
async function getRetailerAndSupermarketIds(retailerName) {
    try {
        const variants = new Set();
        variants.add(retailerName);
        if (retailerName.toLowerCase().endsWith('mart')) {
            variants.add(retailerName.replace(/mart$/i, 'markt'));
        }
        if (retailerName.toLowerCase().endsWith('markt')) {
            variants.add(retailerName.replace(/markt$/i, 'mart'));
        }
        if (retailerName.toLowerCase().endsWith('t')) {
            variants.add(`${retailerName}k`);
        }
        if (retailerName.toLowerCase().endsWith('k')) {
            variants.add(retailerName.slice(0, -1));
        }
        let retailer = null;
        for (const variant of variants) {
            const { data: found, error: retailerError } = await supabase
                .from('retailers')
                .select('retailer_id')
                .ilike('name', variant)
                .limit(1)
                .single();
            if (!retailerError && found) {
                retailer = found;
                break;
            }
        }
        if (!retailer) {
            return null;
        }
        const retailerId = retailer.retailer_id;
        // Get any supermarket_id for this retailer
        const { data: supermarket, error: supermarketError } = await supabase
            .from('supermarkets')
            .select('supermarket_id')
            .eq('retailer_id', retailerId)
            .order('supermarket_id', { ascending: true })
            .limit(1)
            .single();
        if (supermarketError || !supermarket) {
            return null;
        }
        return {
            retailerId,
            supermarketId: supermarket.supermarket_id
        };
    }
    catch (error) {
        logger.error('Error fetching IDs', error);
        return null;
    }
}
async function getExistingPamphletId(retailerId, fileUrl, validFrom, validTo) {
    const { data, error } = await supabase
        .from('pamphlets')
        .select('pamphlet_id')
        .eq('retailer_id', retailerId)
        .eq('file_url', fileUrl)
        .eq('valid_from', validFrom)
        .eq('valid_to', validTo)
        .limit(1)
        .maybeSingle();
    if (error || !data)
        return null;
    return data.pamphlet_id;
}
async function getExistingDealId(productId, retailerId, startDate, endDate, dealPrice) {
    const { data, error } = await supabase
        .from('deals')
        .select('deal_id')
        .eq('product_id', productId)
        .eq('retailer_id', retailerId)
        .eq('start_date', startDate)
        .eq('end_date', endDate)
        .eq('deal_price', dealPrice)
        .limit(1)
        .maybeSingle();
    if (error || !data)
        return null;
    return data.deal_id;
}
async function processRetailer(retailer, muScraper, db) {
    const log = logger.withStep(retailer.name);
    const stats = {
        retailerName: retailer.name,
        pamphletId: null,
        productsCreated: 0,
        productsUpdated: 0,
        dealsCreated: 0,
        errors: []
    };
    try {
        // Get retailer and supermarket IDs from database
        log.info(`Looking up ${retailer.name} in database...`);
        const ids = await getRetailerAndSupermarketIds(retailer.retailerName);
        if (!ids) {
            stats.errors.push('Retailer or supermarket not found in database');
            log.warn(`${retailer.name} not found in database`);
            return stats;
        }
        log.info(`Found: retailer_id=${ids.retailerId}, supermarket_id=${ids.supermarketId}`);
        // Step 1: Get latest catalogue info from MU Catalogues
        log.info(`Fetching catalogue for ${retailer.name}...`);
        const catalogue = await muScraper.getLatestCatalogue(retailer.slug);
        if (!catalogue) {
            stats.errors.push('No catalogue found');
            log.warn(`No catalogue found for ${retailer.name}`);
            return stats;
        }
        log.info(`Found catalogue: ${catalogue.title}`);
        log.info(`Valid: ${catalogue.validFrom} -> ${catalogue.validTo}`);
        log.info(`URL: ${catalogue.url}`);
        const fallbackDate = new Date().toISOString().split('T')[0];
        const dealStartDate = catalogue.validFrom || fallbackDate;
        const dealEndDate = catalogue.validTo || fallbackDate;
        // Step 2: Save pamphlet to database
        log.info('Saving pamphlet to database...');
        const existingPamphletId = await getExistingPamphletId(ids.retailerId, catalogue.url, dealStartDate, dealEndDate);
        if (existingPamphletId) {
            stats.pamphletId = existingPamphletId;
            log.info(`Pamphlet already exists (ID: ${stats.pamphletId})`);
        }
        else {
            const { data: pamphletData, error: pamphletError } = await supabase
                .from('pamphlets')
                .insert({
                retailer_id: ids.retailerId,
                title: catalogue.title,
                file_url: catalogue.url,
                valid_from: dealStartDate,
                valid_to: dealEndDate,
                status: 'pending',
                uploaded_date: new Date().toISOString()
            })
                .select('pamphlet_id')
                .single();
            if (pamphletError || !pamphletData) {
                stats.errors.push(`Failed to save pamphlet: ${pamphletError?.message}`);
                log.error('Pamphlet save failed', pamphletError);
                return stats;
            }
            stats.pamphletId = pamphletData.pamphlet_id;
            log.info(`Pamphlet saved (ID: ${stats.pamphletId})`);
        }
        // Step 3: Extract products (prefer MU catalogue HTML for leaflet pages)
        // Step 3: Extract products using image-based OCR
        log.info('Extracting products from brochure images...');
        const scrapedProducts = await muScraper.scrapeProducts(catalogue.url);
        if (scrapedProducts.length === 0) {
            stats.errors.push('No products extracted from OCR');
            log.warn('No products extracted');
            await supabase
                .from('pamphlets')
                .update({ status: 'processed' })
                .eq('pamphlet_id', stats.pamphletId);
            return stats;
        }
        log.info(`OCR extracted ${scrapedProducts.length} products`);
        // Step 4: Process each product
        log.info('Processing products...');
        for (let i = 0; i < scrapedProducts.length; i++) {
            const scraped = scrapedProducts[i];
            try {
                // Check if product already exists (case-insensitive match)
                let productQuery = supabase
                    .from('products')
                    .select('product_id, base_price, brand, image_url, category, unit')
                    .ilike('name', scraped.name.trim());
                if (scraped.brand) {
                    productQuery = productQuery.eq('brand', scraped.brand);
                }
                else {
                    productQuery = productQuery.is('brand', null);
                }
                const { data: existingProducts, error: lookupError } = await productQuery.limit(1);
                if (lookupError) {
                    stats.errors.push(`Lookup failed for "${scraped.name}": ${lookupError.message}`);
                    continue;
                }
                let productId;
                if (existingProducts && existingProducts.length > 0) {
                    // Product exists - update price and backfill missing metadata/images
                    productId = existingProducts[0].product_id;
                    const oldPrice = parseFloat(existingProducts[0].base_price);
                    const newBasePrice = scraped.originalPrice || scraped.salePrice;
                    const updateFields = {};
                    let shouldArchivePrice = false;
                    if (Number.isFinite(oldPrice) && Math.abs(oldPrice - newBasePrice) > 0.01) {
                        shouldArchivePrice = true;
                        updateFields.base_price = newBasePrice;
                    }
                    if (scraped.brand && !existingProducts[0].brand) {
                        updateFields.brand = scraped.brand;
                    }
                    const currentImage = String(existingProducts[0].image_url || '').trim();
                    const newImage = sanitizeImageUrl(scraped.image_url);
                    if (newImage &&
                        (!currentImage ||
                            currentImage.startsWith('data:') ||
                            !/^https?:\/\//i.test(currentImage) ||
                            isPlaceholderImageUrl(currentImage))) {
                        updateFields.image_url = newImage;
                    }
                    if (scraped.category && !existingProducts[0].category) {
                        updateFields.category = scraped.category;
                    }
                    if (scraped.unit && !existingProducts[0].unit) {
                        updateFields.unit = scraped.unit;
                    }
                    if (shouldArchivePrice) {
                        const { error: historyError } = await supabase
                            .from('price_history')
                            .insert({
                            product_id: productId,
                            retailer_id: ids.retailerId,
                            old_price: oldPrice,
                            collected_at: new Date().toISOString(),
                            source: normalizePriceHistorySource('mu-catalogues-scraper')
                        });
                        if (historyError) {
                            log.warn(`Price history insert failed: ${historyError.message}`);
                        }
                    }
                    if (Object.keys(updateFields).length > 0) {
                        const { error: updateError } = await supabase
                            .from('products')
                            .update(updateFields)
                            .eq('product_id', productId);
                        if (updateError) {
                            stats.errors.push(`Update failed for "${scraped.name}": ${updateError.message}`);
                        }
                        else {
                            stats.productsUpdated++;
                            log.info(`Updated product metadata/price: ${scraped.name}`);
                        }
                    }
                    else {
                        log.info(`Unchanged: ${scraped.name}`);
                    }
                }
                else {
                    // Product doesn't exist — create it
                    const { data: newProduct, error: insertError } = await supabase
                        .from('products')
                        .insert({
                        name: scraped.name.trim(),
                        brand: scraped.brand || null,
                        category: scraped.category || 'General',
                        unit: scraped.unit || null,
                        base_price: scraped.originalPrice || scraped.salePrice,
                        image_url: sanitizeImageUrl(scraped.image_url) || null,
                        created_at: new Date().toISOString()
                    })
                        .select('product_id')
                        .single();
                    if (insertError || !newProduct) {
                        stats.errors.push(`Failed to create product "${scraped.name}": ${insertError?.message}`);
                        log.error(`Create failed: ${scraped.name}`);
                        continue;
                    }
                    productId = newProduct.product_id;
                    stats.productsCreated++;
                    log.info(`Created: ${scraped.name}`);
                }
                // Create deal for the product
                const discount = scraped.originalPrice && scraped.originalPrice > scraped.salePrice
                    ? Math.round(((scraped.originalPrice - scraped.salePrice) / scraped.originalPrice) * 100)
                    : 0;
                const rawPrices = scraped.ocrPrices?.length ? scraped.ocrPrices.join(',') : 'n/a';
                const rawNextPrices = scraped.ocrNextPrices?.length ? scraped.ocrNextPrices.join(',') : 'n/a';
                const rawDiscount = scraped.ocrDiscountPercent ?? 'n/a';
                log.info(`Extracted: ${scraped.name} | sale=${scraped.salePrice} | original=${scraped.originalPrice ?? 'n/a'} | discount=${discount} | ocrPrices=[${rawPrices}] | ocrNext=[${rawNextPrices}] | ocrPercent=${rawDiscount}`);
                const existingDealId = await getExistingDealId(productId, ids.retailerId, dealStartDate, dealEndDate, scraped.salePrice);
                if (existingDealId) {
                    log.info(`Deal already exists for ${scraped.name}`);
                }
                else {
                    const { error: dealError } = await supabase
                        .from('deals')
                        .insert({
                        product_id: productId,
                        retailer_id: ids.retailerId,
                        pamphlet_id: stats.pamphletId,
                        title: scraped.name,
                        deal_price: scraped.salePrice,
                        original_price: scraped.originalPrice || null,
                        discount: discount,
                        start_date: dealStartDate,
                        end_date: dealEndDate,
                        created_at: new Date().toISOString()
                    });
                    if (dealError) {
                        stats.errors.push(`Deal insert failed for "${scraped.name}": ${dealError.message}`);
                        log.error(`Deal failed: ${scraped.name} - ${dealError.message}`);
                    }
                    else {
                        stats.dealsCreated++;
                    }
                }
            }
            catch (productError) {
                const errorMsg = `Failed to save "${scraped.name}": ${productError.message}`;
                stats.errors.push(errorMsg);
                log.error(errorMsg, productError);
            }
        }
        // Update pamphlet status to processed
        await supabase
            .from('pamphlets')
            .update({ status: 'processed' })
            .eq('pamphlet_id', stats.pamphletId);
        log.info(`${retailer.name} processing complete`);
    }
    catch (error) {
        const errorMsg = `${retailer.name} failed: ${error.message}`;
        stats.errors.push(errorMsg);
        log.error(errorMsg, error);
        if (stats.pamphletId) {
            try {
                await supabase
                    .from('pamphlets')
                    .update({ status: 'pending' })
                    .eq('pamphlet_id', stats.pamphletId);
            }
            catch (updateError) {
                log.error('Failed to update pamphlet status', updateError);
            }
        }
    }
    return stats;
}
async function main() {
    logger.info('='.repeat(70));
    logger.info('MU CATALOGUES SCRAPER WITH OCR');
    logger.info('='.repeat(70));
    logger.info('Starting process...');
    const muScraper = new MUCataloguesScraper();
    const db = new DatabaseService();
    const retailers = [
        {
            slug: 'intermart',
            name: 'Intermart',
            website: 'https://intermartmauritius.com/',
            retailerName: 'Intermarkt'
        },
        {
            slug: 'winners',
            name: 'Winners',
            website: 'https://www.winnersmauritius.com',
            retailerName: 'Winners'
        },
        {
            slug: 'super-u',
            name: 'Super U',
            website: 'https://www.superu.mu',
            retailerName: 'Super U'
        }
    ];
    const allStats = [];
    const concurrency = Number(process.env.SCRAPER_CONCURRENCY ?? 2);
    const limit = pLimit(Number.isFinite(concurrency) && concurrency > 0 ? concurrency : 2);
    const tasks = retailers.map((retailer) => limit(async () => {
        logger.info('='.repeat(70));
        logger.info(`PROCESSING: ${retailer.name.toUpperCase()}`);
        logger.info('='.repeat(70));
        return processRetailer(retailer, muScraper, db);
    }));
    const results = await Promise.allSettled(tasks);
    results.forEach((result, index) => {
        if (result.status === 'fulfilled') {
            allStats.push(result.value);
            return;
        }
        const failedRetailer = retailers[index];
        const errorMessage = result.reason instanceof Error
            ? result.reason.message
            : String(result.reason);
        logger.error(`Retailer failed: ${failedRetailer?.name || 'unknown'}`, result.reason);
        allStats.push({
            retailerName: failedRetailer?.name || 'unknown',
            pamphletId: null,
            productsCreated: 0,
            productsUpdated: 0,
            dealsCreated: 0,
            errors: [errorMessage],
        });
    });
    // Print final summary
    logger.info('='.repeat(70));
    logger.info('FINAL SUMMARY');
    logger.info('='.repeat(70));
    let totalProductsCreated = 0;
    let totalProductsUpdated = 0;
    let totalDealsCreated = 0;
    let totalErrors = 0;
    allStats.forEach(stats => {
        logger.info(`${stats.retailerName}:`);
        logger.info(`  Pamphlet ID: ${stats.pamphletId || 'N/A'}`);
        logger.info(`  Products Created: ${stats.productsCreated}`);
        logger.info(`  Products Updated: ${stats.productsUpdated}`);
        logger.info(`  Deals Created: ${stats.dealsCreated}`);
        if (stats.errors.length > 0) {
            logger.warn(`  Errors: ${stats.errors.length}`);
            stats.errors.forEach(err => logger.warn(`    - ${err}`));
        }
        totalProductsCreated += stats.productsCreated;
        totalProductsUpdated += stats.productsUpdated;
        totalDealsCreated += stats.dealsCreated;
        totalErrors += stats.errors.length;
    });
    logger.info('-'.repeat(70));
    logger.info(`Total Products Created: ${totalProductsCreated}`);
    logger.info(`Total Products Updated: ${totalProductsUpdated}`);
    logger.info(`Total Deals Created: ${totalDealsCreated}`);
    logger.info(`Total Errors: ${totalErrors}`);
    logger.info('-'.repeat(70));
    logger.info('All retailers processed');
    logger.info(`Process completed at: ${new Date().toISOString()}`);
}
const entryFile = process.argv[1];
const isMain = entryFile ? import.meta.url === pathToFileURL(entryFile).href : false;
if (isMain) {
    main()
        .then(() => {
        logger.info('Script finished successfully');
        process.exit(0);
    })
        .catch((error) => {
        logger.error('Fatal error', error);
        process.exit(1);
    });
}
export { processRetailer };
//# sourceMappingURL=run-mucatalogue.js.map