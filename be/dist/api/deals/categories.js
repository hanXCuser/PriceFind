import { runRouteHandler } from '../_shared';
import { supabase } from '../../scraping/supabase-node';
import { archiveExpiredDealsToHistoryIfNeeded } from '../../scraping/archive-expired-deals';
/**
 * GET /api/deals/categories
 * Get available categories with deal counts
 */
export async function GET(request) {
    try {
        await archiveExpiredDealsToHistoryIfNeeded().catch((err) => {
            console.warn('Expired-deal archive skipped:', err?.message || err);
        });
        // Get distinct categories from products that have deals
        const { data, error } = await supabase
            .from('products')
            .select(`
        category,
        deals!inner(
          deal_id,
          start_date,
          end_date
        )
      `)
            .not('category', 'is', null);
        if (error) {
            console.error('Database error:', error);
            return Response.json({ error: 'Failed to fetch categories' }, { status: 500 });
        }
        // Count deals per category
        const categoryCounts = {};
        data?.forEach(item => {
            const category = item.category;
            if (category) {
                categoryCounts[category] = (categoryCounts[category] || 0) + 1;
            }
        });
        // Convert to array and sort by count
        const categories = Object.entries(categoryCounts)
            .map(([name, count]) => ({ name, count }))
            .sort((a, b) => b.count - a.count);
        return Response.json({
            success: true,
            data: categories
        });
    }
    catch (error) {
        console.error('API error:', error);
        return Response.json({ error: 'Internal server error' }, { status: 500 });
    }
}
export default async function handler(req, res) {
    return runRouteHandler(req, res, GET);
}
//# sourceMappingURL=categories.js.map