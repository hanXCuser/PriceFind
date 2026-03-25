function getConfig() {
    const url = process.env.EXPO_PUBLIC_SUPABASE_URL || '';
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY || '';
    return { url, key, ok: Boolean(url && key) };
}
function calculateDistanceKm(startLat, startLng, endLat, endLng) {
    const toRadians = (degrees) => (degrees * Math.PI) / 180;
    const earthRadiusKm = 6371;
    const dLat = toRadians(endLat - startLat);
    const dLng = toRadians(endLng - startLng);
    const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
        Math.cos(toRadians(startLat)) *
            Math.cos(toRadians(endLat)) *
            Math.sin(dLng / 2) *
            Math.sin(dLng / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return earthRadiusKm * c;
}
async function fetchJson(url, key) {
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
async function getNearestBranchMap(baseUrl, key, latitude, longitude) {
    const nearestBranches = new Map();
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
        return nearestBranches;
    }
    const branches = await fetchJson(`${baseUrl}/rest/v1/supermarkets?select=supermarket_id,retailer_id,branch_name,latitude,longitude,is_active&is_active=eq.true`, key);
    for (const row of Array.isArray(branches) ? branches : []) {
        const retailerId = Number(row?.retailer_id);
        const branchLat = Number(row?.latitude);
        const branchLng = Number(row?.longitude);
        const supermarketId = Number(row?.supermarket_id);
        if (!Number.isFinite(retailerId) ||
            !Number.isFinite(branchLat) ||
            !Number.isFinite(branchLng) ||
            !Number.isFinite(supermarketId)) {
            continue;
        }
        const distanceKm = calculateDistanceKm(latitude, longitude, branchLat, branchLng);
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
export default async function handler(req, res) {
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
    const limitRaw = Array.isArray(req.query.limit) ? req.query.limit[0] : req.query.limit;
    const limit = Math.min(50, Math.max(1, parseInt(String(limitRaw || '20'), 10) || 20));
    const latitudeRaw = Array.isArray(req.query.latitude) ? req.query.latitude[0] : req.query.latitude;
    const longitudeRaw = Array.isArray(req.query.longitude) ? req.query.longitude[0] : req.query.longitude;
    const latitude = latitudeRaw !== undefined ? Number(latitudeRaw) : undefined;
    const longitude = longitudeRaw !== undefined ? Number(longitudeRaw) : undefined;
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
    const endpoint = `${url}/rest/v1/deals?select=${encodeURIComponent(select)}&order=discount.desc.nullslast&order=deal_price.asc&limit=${limit}`;
    try {
        const [deals, nearestBranches] = await Promise.all([
            fetchJson(endpoint, key),
            getNearestBranchMap(url, key, latitude, longitude),
        ]);
        const recommendations = (Array.isArray(deals) ? deals : []).map((deal) => {
            const product = Array.isArray(deal.products) ? deal.products[0] : deal.products;
            const retailer = Array.isArray(deal.retailers) ? deal.retailers[0] : deal.retailers;
            const nearestBranch = nearestBranches.get(Number(deal.retailer_id));
            return {
                product_id: deal.product_id,
                product_name: product?.name || `Product ${deal.product_id}`,
                deal_title: deal.title || null,
                category: product?.category || 'General',
                brand: product?.brand || null,
                image_url: product?.image_url || null,
                retailer: retailer?.name || String(deal.retailer_id ?? ''),
                original_price: Number(deal.original_price || deal.deal_price || 0),
                discounted_price: Number(deal.deal_price || 0),
                discount_percentage: Number(deal.discount || 0),
                retailer_id: Number(deal.retailer_id || 0),
                supermarket_id: nearestBranch?.supermarket_id || Number(deal.retailer_id || 0),
                supermarket_name: nearestBranch?.branch_name || retailer?.name || String(deal.retailer_id ?? ''),
                distance: nearestBranch?.distance_km,
                reason: 'Trending high-value deal',
                strategy: 'cold_start',
                score: Number(deal.discount || 0),
                valid_from: deal.start_date,
                valid_to: deal.end_date,
            };
        });
        return res.status(200).json({
            success: true,
            count: recommendations.length,
            recommendations,
        });
    }
    catch (error) {
        return res.status(500).json({
            error: 'Failed to get trending deals',
            details: error?.message || 'Unknown error',
        });
    }
}
//# sourceMappingURL=trending.js.map