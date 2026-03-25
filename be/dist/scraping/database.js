import { supabase } from './supabase-node';
import { normalizePriceHistorySource } from './price-history-source';
export class DatabaseService {
    normalizeTitle(text) {
        return (text || '')
            .toLowerCase()
            .replace(/\.(pdf|jpg|jpeg|png|webp)$/gi, '')
            .replace(/[_-]+/g, ' ')
            .replace(/\s+/g, ' ')
            .trim();
    }
    derivePamphletTitle(fileUrl) {
        if (!fileUrl)
            return '';
        try {
            const withoutQuery = fileUrl.split('?')[0];
            const lastSegment = withoutQuery.split('/').pop() || '';
            return this.normalizeTitle(lastSegment)
                .split(' ')
                .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
                .join(' ');
        }
        catch {
            return '';
        }
    }
    titleMatchScore(dealTitle, pamphletTitle) {
        const deal = this.normalizeTitle(dealTitle);
        const pamphlet = this.normalizeTitle(pamphletTitle);
        if (!deal || !pamphlet)
            return 0;
        if (deal === pamphlet)
            return 3;
        if (deal.includes(pamphlet) || pamphlet.includes(deal))
            return 2;
        const dealTokens = new Set(deal.split(' ').filter(Boolean));
        const pamphletTokens = new Set(pamphlet.split(' ').filter(Boolean));
        let overlap = 0;
        for (const token of dealTokens) {
            if (pamphletTokens.has(token))
                overlap++;
        }
        return overlap > 0 ? 1 : 0;
    }
    /**
     * Link existing pamphlet-source deals to pamphlets by retailer/date/title
     * and populate missing pamphlet titles from file_url slug when possible.
     */
    async linkDealsToPamphlets() {
        let dealsUpdated = 0;
        let pamphletsUpdated = 0;
        const { data: pamphlets, error: pamphletsError } = await supabase
            .from('pamphlets')
            .select('pamphlet_id, retailer_id, title, file_url, valid_from, valid_to');
        if (pamphletsError)
            throw pamphletsError;
        const pamphletList = (pamphlets || []).map((pamphlet) => {
            const existingTitle = pamphlet.title?.trim() || '';
            const derivedTitle = this.derivePamphletTitle(pamphlet.file_url);
            return {
                ...pamphlet,
                title: existingTitle || derivedTitle,
            };
        });
        for (const pamphlet of pamphletList) {
            const originalTitle = (pamphlet.title || '').trim();
            const derivedTitle = this.derivePamphletTitle(pamphlet.file_url);
            if (!originalTitle && derivedTitle) {
                const { error: updatePamphletError } = await supabase
                    .from('pamphlets')
                    .update({ title: derivedTitle })
                    .eq('pamphlet_id', pamphlet.pamphlet_id);
                if (!updatePamphletError) {
                    pamphlet.title = derivedTitle;
                    pamphletsUpdated++;
                }
            }
        }
        const { data: deals, error: dealsError } = await supabase
            .from('deals')
            .select('deal_id, retailer_id, title, start_date, end_date, pamphlet_id, source')
            .eq('source', 'pamphlet')
            .is('pamphlet_id', null);
        if (dealsError)
            throw dealsError;
        for (const deal of deals || []) {
            const candidates = pamphletList.filter((pamphlet) => {
                if (pamphlet.retailer_id !== deal.retailer_id)
                    return false;
                const dealStart = deal.start_date || '';
                const dealEnd = deal.end_date || '';
                const pamphletStart = pamphlet.valid_from || '';
                const pamphletEnd = pamphlet.valid_to || '';
                const startsBeforePamphletEnds = !pamphletEnd || dealStart <= pamphletEnd;
                const endsAfterPamphletStarts = !pamphletStart || dealEnd >= pamphletStart;
                return startsBeforePamphletEnds && endsAfterPamphletStarts;
            });
            if (candidates.length === 0)
                continue;
            let selected = candidates[0];
            let bestScore = this.titleMatchScore(deal.title, selected.title);
            for (let i = 1; i < candidates.length; i++) {
                const score = this.titleMatchScore(deal.title, candidates[i].title);
                if (score > bestScore) {
                    selected = candidates[i];
                    bestScore = score;
                }
            }
            const { error: updateDealError } = await supabase
                .from('deals')
                .update({ pamphlet_id: selected.pamphlet_id })
                .eq('deal_id', deal.deal_id)
                .is('pamphlet_id', null);
            if (!updateDealError) {
                dealsUpdated++;
            }
        }
        return { dealsUpdated, pamphletsUpdated };
    }
    /**
     * Get or create retailer by name
     */
    async getOrCreateRetailer(name, website_url, description) {
        // Check if retailer exists
        const { data: existing, error: fetchError } = await supabase
            .from('retailers')
            .select('retailer_id')
            .eq('name', name)
            .single();
        if (existing) {
            return existing.retailer_id;
        }
        // Create new retailer
        const { data, error } = await supabase
            .from('retailers')
            .insert({ name, description, website_url })
            .select('retailer_id')
            .single();
        if (error)
            throw error;
        return data.retailer_id;
    }
    /**
     * Get or create product by name and brand
     * Checks for duplicates before creating
     */
    async getOrCreateProduct(product) {
        // Build query to check if product exists
        let query = supabase
            .from('products')
            .select('product_id')
            .eq('name', product.name);
        // Handle brand comparison (null, undefined, or value)
        if (product.brand) {
            query = query.eq('brand', product.brand);
        }
        else {
            query = query.is('brand', null);
        }
        const { data: existing, error: fetchError } = await query.maybeSingle();
        if (existing) {
            console.log(`✓ Product already exists: ${product.name} (ID: ${existing.product_id})`);
            return existing.product_id;
        }
        // Create new product
        const { data, error } = await supabase
            .from('products')
            .insert(product)
            .select('product_id')
            .single();
        if (error)
            throw error;
        console.log(`✓ Created new product: ${product.name} (ID: ${data.product_id})`);
        return data.product_id;
    }
    /**
     * Get supermarket by retailer and branch name
     * Returns the first active branch if branch_name not specified
     */
    async getSupermarket(retailer_id, branch_name) {
        let query = supabase
            .from('supermarkets')
            .select('supermarket_id')
            .eq('retailer_id', retailer_id)
            .eq('is_active', true);
        if (branch_name) {
            query = query.eq('branch_name', branch_name);
        }
        const { data, error } = await query.limit(1).single();
        if (error || !data)
            return null;
        return data.supermarket_id;
    }
    /**
     * Get or create pamphlet by retailer, file URL, and date range
     */
    async getOrCreatePamphlet(retailer_id, file_url, valid_from, valid_to, title, status = 'processed') {
        const { data: existing, error: fetchError } = await supabase
            .from('pamphlets')
            .select('pamphlet_id')
            .eq('retailer_id', retailer_id)
            .eq('file_url', file_url)
            .eq('valid_from', valid_from)
            .eq('valid_to', valid_to)
            .maybeSingle();
        if (existing) {
            return existing.pamphlet_id;
        }
        if (fetchError && fetchError.code !== 'PGRST116') {
            throw fetchError;
        }
        const { data, error } = await supabase
            .from('pamphlets')
            .insert({
            retailer_id,
            title: title || null,
            file_url,
            valid_from,
            valid_to,
            status,
            uploaded_date: new Date().toISOString()
        })
            .select('pamphlet_id')
            .single();
        if (error)
            throw error;
        return data.pamphlet_id;
    }
    /**
     * Create or update deal
     * Prevents duplicate deals for same product/supermarket/dates
     * Automatically archives old price to price_history when price changes
     */
    async upsertDeal(deal) {
        // Check if deal exists (same product, supermarket, and date range)
        const { data: existing, error: fetchError } = await supabase
            .from('deals')
            .select('deal_id, deal_price, product_id, retailer_id, source, title, pamphlet_id')
            .eq('product_id', deal.product_id)
            .eq('retailer_id', deal.retailer_id)
            .eq('start_date', deal.start_date)
            .eq('end_date', deal.end_date)
            .maybeSingle();
        if (existing) {
            const priceChanged = existing.deal_price !== deal.deal_price;
            const titleChanged = existing.title !== deal.title;
            const pamphletChanged = !existing.pamphlet_id && !!deal.pamphlet_id;
            // Update existing deal if price or title changed
            if (priceChanged || titleChanged || pamphletChanged) {
                // Archive old price to price_history before updating (only if price changed)
                if (priceChanged) {
                    await this.archiveDealPrice(existing.product_id, existing.retailer_id, existing.deal_price, normalizePriceHistorySource(existing.source));
                }
                const { data, error } = await supabase
                    .from('deals')
                    .update(deal)
                    .eq('deal_id', existing.deal_id)
                    .select('deal_id')
                    .single();
                if (error)
                    throw error;
                const changes = [];
                if (priceChanged)
                    changes.push(`Price: R${existing.deal_price} → R${deal.deal_price}`);
                if (titleChanged)
                    changes.push(`Title: "${existing.title}" → "${deal.title}"`);
                if (pamphletChanged)
                    changes.push(`Pamphlet: ${existing.pamphlet_id || 'null'} → ${deal.pamphlet_id}`);
                console.log(`✓ Updated existing deal (ID: ${data.deal_id}) - ${changes.join(', ')}`);
                return data.deal_id;
            }
            else {
                console.log(`✓ Deal already exists (ID: ${existing.deal_id}) - No changes needed`);
                return existing.deal_id;
            }
        }
        // Create new deal
        const { data, error } = await supabase
            .from('deals')
            .insert(deal)
            .select('deal_id')
            .single();
        if (error)
            throw error;
        console.log(`✓ Created new deal (ID: ${data.deal_id}) at R${deal.deal_price}`);
        return data.deal_id;
    }
    /**
     * Archive a deal's price to price_history
     * Called automatically when a deal's price changes
     */
    async archiveDealPrice(product_id, retailer_id, old_price, source) {
        try {
            const { error } = await supabase
                .from('price_history')
                .insert({
                product_id,
                retailer_id,
                old_price,
                collected_at: new Date().toISOString(),
                source: normalizePriceHistorySource(source)
            });
            // Ignore duplicate errors (constraint 23505) - they're expected and harmless
            if (error) {
                if (error.code === '23505') {
                    // Duplicate price history entry - already archived, skip silently
                    return;
                }
                throw error;
            }
            console.log(`📊 Archived old price R${old_price} to history`);
        }
        catch (error) {
            console.error(`⚠️  Failed to archive price R${old_price}:`, error.message);
            // Don't throw - we don't want archiving failure to block the deal update
        }
    }
    /**
     * Batch insert deals
     */
    async batchInsertDeals(deals) {
        if (deals.length === 0)
            return 0;
        const { data, error } = await supabase
            .from('deals')
            .insert(deals)
            .select('deal_id');
        if (error)
            throw error;
        return data?.length || 0;
    }
    /**
     * Save scraped products and create deals
     */
    async saveScrapedData(retailer_id, _supermarket_id, scrapedProducts, source, startDate, endDate, pamphlet_id) {
        let productsCreated = 0;
        let dealsCreated = 0;
        for (const scraped of scrapedProducts) {
            try {
                // Create or get product
                const product_id = await this.getOrCreateProduct({
                    name: scraped.name,
                    brand: scraped.brand,
                    category: scraped.category,
                    unit: scraped.unit,
                    image_url: scraped.image_url,
                    description: scraped.description,
                });
                productsCreated++;
                // Create deal
                const deal = {
                    product_id,
                    retailer_id,
                    pamphlet_id,
                    title: scraped.dealTitle || `${source} - ${startDate}`, // Use deal title or fallback
                    deal_price: scraped.salePrice,
                    original_price: scraped.originalPrice,
                    discount: scraped.discount,
                    start_date: startDate,
                    end_date: endDate,
                    source: pamphlet_id ? 'pamphlet' : source, // Use 'pamphlet' if pamphlet_id exists
                };
                await this.upsertDeal(deal);
                dealsCreated++;
            }
            catch (error) {
                console.error(`Failed to save product ${scraped.name}:`, error);
            }
        }
        return { productsCreated, dealsCreated };
    }
    /**
     * Get all active deals for a retailer
     */
    async getActiveDeals(retailer_id) {
        const today = new Date().toISOString().split('T')[0];
        const { data, error } = await supabase
            .from('deals')
            .select('*')
            .eq('retailer_id', retailer_id)
            .lte('start_date', today)
            .gte('end_date', today);
        if (error)
            throw error;
        return data || [];
    }
}
//# sourceMappingURL=database.js.map