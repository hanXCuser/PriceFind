import type { VercelRequest, VercelResponse } from '@vercel/node';

export async function runRouteHandler(
  req: VercelRequest,
  res: VercelResponse,
  handler: (request: Request) => Promise<Response>
) {
  const method = req.method || 'GET';
  const protocol = (req.headers['x-forwarded-proto'] as string) || 'https';
  const host = req.headers.host || 'localhost';
  const requestUrl = new URL(req.url || '/', `${protocol}://${host}`);

  const response = await handler(
    new Request(requestUrl.toString(), {
      method,
      headers: new Headers(
        Object.entries(req.headers)
          .filter(([, value]) => typeof value === 'string')
          .map(([key, value]) => [key, value as string])
      ),
    })
  );

  res.status(response.status);
  response.headers.forEach((value, key) => {
    res.setHeader(key, value);
  });

  const text = await response.text();
  return res.send(text);
}
