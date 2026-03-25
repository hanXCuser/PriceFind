import { runRouteHandler } from '../_shared';
import { supabase } from '../../scraping/supabase-node';
import { archiveExpiredDealsToHistoryIfNeeded } from '../../scraping/archive-expired-deals';
export async function GET(request) {
    try {
        await archiveExpiredDealsToHistoryIfNeeded().catch((err) => {
            console.warn('Expired-deal archive skipped:', err?.message || err);
        });
        const { searchParams } = new URL(request.url);
        const lat = parseFloat(searchParams.get('lat') || '0');
        const lng = parseFloat(searchParams.get('lng') || '0');
        const radius = parseFloat(searchParams.get('radius') || '10');
        const limit = parseInt(searchParams.get('limit') || '50');
        const category = searchParams.get('category') || null;
        if (!lat || !lng) {
            return Response.json({ error: 'Missing required parameters: lat, lng' }, { status: 400 });
        }
        let dealsQuery = supabase
            .from('deals')
            .select(`
        deal_id,
        retailer_id,
        title,
        deal_price,
        discount,
        start_date,
        end_date,
        product:products (
          product_id,
          name,
          brand,
          category,
          unit,
          image_url
        ),
        retailer:retailers (
          retailer_id,
          name,
          website_url
        )
      `)
            .limit(limit * 4);
        if (category) {
            dealsQuery = dealsQuery.eq('products.category', category);
        }
        const { data: deals, error } = await dealsQuery;
        if (error) {
            console.error('Database error:', error);
            return Response.json({ error: 'Failed to fetch deals' }, { status: 500 });
        }
        const { data: branches, error: branchError } = await supabase
            .from('supermarkets')
            .select('supermarket_id, retailer_id, branch_name, latitude, longitude, address, contact_no, logo_url, is_active')
            .eq('is_active', true)
            .not('latitude', 'is', null)
            .not('longitude', 'is', null);
        if (branchError) {
            console.error('Supermarket lookup error:', branchError);
            return Response.json({ error: 'Failed to fetch supermarkets' }, { status: 500 });
        }
        const nearestByRetailer = new Map();
        for (const row of branches || []) {
            const item = row;
            const retailerId = Number(item.retailer_id);
            const latitude = Number(item.latitude);
            const longitude = Number(item.longitude);
            if (!Number.isFinite(retailerId) || !Number.isFinite(latitude) || !Number.isFinite(longitude))
                continue;
            const R = 6371;
            const dLat = (latitude - lat) * Math.PI / 180;
            const dLng = (longitude - lng) * Math.PI / 180;
            const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
                Math.cos(lat * Math.PI / 180) * Math.cos(latitude * Math.PI / 180) *
                    Math.sin(dLng / 2) * Math.sin(dLng / 2);
            const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
            const distance = R * c;
            const current = nearestByRetailer.get(retailerId);
            if (!current || distance < current.distance_km) {
                nearestByRetailer.set(retailerId, {
                    supermarket_id: item.supermarket_id,
                    branch_name: item.branch_name,
                    latitude,
                    longitude,
                    address: item.address,
                    contact_no: item.contact_no,
                    logo_url: item.logo_url,
                    distance_km: parseFloat(distance.toFixed(2)),
                });
            }
        }
        const dealsWithDistance = (deals || [])
            .map((deal) => {
            const branch = nearestByRetailer.get(Number(deal.retailer_id));
            if (!branch || branch.distance_km > radius)
                return null;
            return {
                ...deal,
                supermarket: branch,
                distance_km: branch.distance_km,
            };
        })
            .filter((deal) => deal)
            .sort((a, b) => a.distance_km - b.distance_km)
            .slice(0, limit);
        return Response.json({
            success: true,
            deals: dealsWithDistance,
            count: dealsWithDistance.length,
            location: { lat, lng },
            radius_km: radius,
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
//# sourceMappingURL=nearby.js.map