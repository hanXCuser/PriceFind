export async function runRouteHandler(req, res, handler) {
    const method = req.method || 'GET';
    const protocol = req.headers['x-forwarded-proto'] || 'https';
    const host = req.headers.host || 'localhost';
    const requestUrl = new URL(req.url || '/', `${protocol}://${host}`);
    const response = await handler(new Request(requestUrl.toString(), {
        method,
        headers: new Headers(Object.entries(req.headers)
            .filter(([, value]) => typeof value === 'string')
            .map(([key, value]) => [key, value])),
    }));
    res.status(response.status);
    response.headers.forEach((value, key) => {
        res.setHeader(key, value);
    });
    const text = await response.text();
    return res.send(text);
}
//# sourceMappingURL=_shared.js.map