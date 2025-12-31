
/**
 * Cloudflare Pages Function
 * Path: /api/proxy
 * 
 * This function intercepts requests to /api/proxy and forwards them to Binance.
 * It runs on Cloudflare's global network (The Edge).
 */
export async function onRequest(context) {
  const { request } = context;
  const url = new URL(request.url);
  const targetUrl = url.searchParams.get('url');

  // 1. Validate Input
  if (!targetUrl) {
    return new Response(JSON.stringify({ error: 'URL parameter is required' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' }
    });
  }

  try {
    const decodedUrl = decodeURIComponent(targetUrl);

    // 2. Fetch from Binance
    // Cloudflare Workers fetch API is standard and allows SSL
    const response = await fetch(decodedUrl, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Compatible; Cloudflare-Monitor/1.0)',
        'Content-Type': 'application/json'
      }
    });

    // 3. Handle Errors
    if (!response.ok) {
        return new Response(JSON.stringify({ error: `Binance API error: ${response.status}` }), {
            status: response.status,
            headers: { 'Content-Type': 'application/json' }
        });
    }

    // 4. Return Data
    // We clone the response to ensure we can read the body
    const data = await response.text();

    return new Response(data, {
      status: 200,
      headers: {
        'Content-Type': 'application/json',
        // Cache for 10 seconds to save request quota and improve speed
        'Cache-Control': 'public, max-age=10, s-maxage=10',
        // Allow CORS if you ever need to call this from another domain
        'Access-Control-Allow-Origin': '*' 
      }
    });

  } catch (err) {
    return new Response(JSON.stringify({ error: 'Proxy failed', details: err.message }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' }
    });
  }
}
