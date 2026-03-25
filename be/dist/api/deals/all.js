function getConfig() {
    const url = process.env.EXPO_PUBLIC_SUPABASE_URL || '';
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY || '';
    return { url, key, ok: Boolean(url && key) };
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
    const pageRaw = Array.isArray(req.query.page) ? req.query.page[0] : req.query.page;
    const limit = Math.min(100, Math.max(1, parseInt(String(limitRaw || '20'), 10) || 20));
    const page = Math.max(1, parseInt(String(pageRaw || '1'), 10) || 1);
    const offset = (page - 1) * limit;
    const endpoint = `${url}/rest/v1/deals?select=deal_id,title,deal_price,original_price,discount,start_date,end_date,source,created_at&order=created_at.desc&limit=${limit}&offset=${offset}`;
    try {
        const response = await fetch(endpoint, {
            headers: {
                apikey: key,
                Authorization: `Bearer ${key}`,
                Prefer: 'count=exact',
            },
        });
        const bodyText = await response.text();
        const total = Number(response.headers.get('content-range')?.split('/')[1] || '0');
        const data = bodyText ? JSON.parse(bodyText) : [];
        if (!response.ok) {
            return res.status(500).json({
                error: 'Failed to fetch deals',
                details: bodyText,
            });
        }
        const totalPages = Math.ceil(total / limit);
        return res.status(200).json({
            success: true,
            data,
            pagination: {
                page,
                limit,
                total,
                totalPages,
                hasNext: page < totalPages,
                hasPrev: page > 1,
            },
        });
    }
    catch (error) {
        return res.status(500).json({
            error: 'Internal server error',
            details: error?.message || 'Unknown error',
        });
    }
}
//# sourceMappingURL=all.js.map