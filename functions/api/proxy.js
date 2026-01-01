
/**
 * Cloudflare Pages Function
 * Path: /api/proxy
 * 
 * 作用: 中转请求以解决浏览器的 CORS (跨域) 问题
 */

// 统一的 CORS 头部
const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, HEAD, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};

export async function onRequest(context) {
  const { request } = context;

  // 1. 处理浏览器的预检请求 (OPTIONS)
  // 手机浏览器在发送真实请求前，往往会先发一个 OPTIONS 探测，如果不处理，请求就会失败
  if (request.method === "OPTIONS") {
    return new Response(null, {
      headers: corsHeaders,
    });
  }

  const url = new URL(request.url);
  const targetUrl = url.searchParams.get('url');

  if (!targetUrl) {
    return new Response(JSON.stringify({ error: 'URL parameter is required' }), {
      status: 400,
      headers: { 
        ...corsHeaders,
        'Content-Type': 'application/json' 
      }
    });
  }

  try {
    const decodedUrl = decodeURIComponent(targetUrl);

    // 2. 由 Cloudflare 服务器向币安发起请求 (服务器之间通常没有 CORS 限制)
    const response = await fetch(decodedUrl, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Compatible; Cloudflare-Monitor/1.0)',
        'Content-Type': 'application/json'
      }
    });

    // 3. 读取数据
    const data = await response.text();

    // 4. 将数据返回给用户手机，并带上允许跨域的 Header
    return new Response(data, {
      status: response.status,
      headers: {
        ...corsHeaders,
        'Content-Type': 'application/json',
        // 缓存 5 秒，避免频繁刷新导致币安限流
        'Cache-Control': 'public, max-age=5, s-maxage=5',
      }
    });

  } catch (err) {
    return new Response(JSON.stringify({ error: 'Proxy failed', details: err.message }), {
      status: 500,
      headers: { 
        ...corsHeaders,
        'Content-Type': 'application/json' 
      }
    });
  }
}
