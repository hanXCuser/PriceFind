import { supabase } from './supabase-node';
import { normalizePriceHistorySource } from './price-history-source';
let lastRunAt = 0;
const MIN_INTERVAL_MS = 5 * 60 * 1000;
export async function archiveExpiredDealsToHistoryIfNeeded() {
    const now = Date.now();
    if (now - lastRunAt < MIN_INTERVAL_MS) {
        return { checked: false, inserted: 0, skipped: true };
    }
    lastRunAt = now;
    const today = new Date().toISOString().split('T')[0];
    const { data: expiredDeals, error: dealsError } = await supabase
        .from('deals')
        .select('deal_id, product_id, retailer_id, deal_price, end_date')
        .lte('end_date', today);
    if (dealsError)
        throw dealsError;
    if (!expiredDeals?.length) {
        return { checked: true, inserted: 0, skipped: false };
    }
    const records = expiredDeals
        .map((deal) => ({
        product_id: deal.product_id,
        retailer_id: deal.retailer_id,
        old_price: deal.deal_price,
        collected_at: `${deal.end_date}T23:59:59.000Z`,
        source: normalizePriceHistorySource(`expired_deal:${deal.deal_id}`),
    }));
    if (!records.length) {
        return { checked: true, inserted: 0, skipped: false };
    }
    const BATCH_SIZE = 200;
    let inserted = 0;
    for (let i = 0; i < records.length; i += BATCH_SIZE) {
        const batch = records.slice(i, i + BATCH_SIZE);
        const { error } = await supabase.from('price_history').insert(batch);
        if (error) {
            // Ignore duplicate key conflicts if constraints exist.
            if (error.code === '23505') {
                continue;
            }
            throw error;
        }
        inserted += batch.length;
    }
    return { checked: true, inserted, skipped: false };
}
//# sourceMappingURL=archive-expired-deals.js.map