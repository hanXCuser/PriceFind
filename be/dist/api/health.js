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
    const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL || '';
    const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY || '';
    const now = new Date().toISOString();
    if (!supabaseUrl || !supabaseKey) {
        return res.status(500).json({
            ok: false,
            service: 'pricefind-backend',
            timestamp: now,
            checks: {
                env: 'missing',
                supabase: 'skipped',
            },
        });
    }
    try {
        const startedAt = Date.now();
        const response = await fetch(`${supabaseUrl}/rest/v1/deals?select=deal_id&limit=1`, {
            method: 'GET',
            headers: {
                apikey: supabaseKey,
                Authorization: `Bearer ${supabaseKey}`,
            },
        });
        if (!response.ok) {
            const body = await response.text();
            return res.status(500).json({
                ok: false,
                service: 'pricefind-backend',
                timestamp: now,
                checks: {
                    env: 'ok',
                    supabase: 'error',
                },
                details: {
                    status: response.status,
                    body,
                },
            });
        }
        const data = await response.json();
        return res.status(200).json({
            ok: true,
            service: 'pricefind-backend',
            timestamp: now,
            checks: {
                env: 'ok',
                supabase: 'ok',
            },
            stats: {
                sample_rows: Array.isArray(data) ? data.length : null,
                latency_ms: Date.now() - startedAt,
            },
        });
    }
    catch (error) {
        return res.status(500).json({
            ok: false,
            service: 'pricefind-backend',
            timestamp: now,
            checks: {
                env: 'ok',
                supabase: 'error',
            },
            details: {
                message: error?.message || 'Unknown error',
            },
        });
    }
}
//# sourceMappingURL=health.js.map