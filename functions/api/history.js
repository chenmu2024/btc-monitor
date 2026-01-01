
/**
 * Cloudflare Pages Function
 * Path: /api/history
 * Description: Serves the analysis history saved by the background bot via KV.
 */

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};

export async function onRequest(context) {
  const { request, env } = context;

  // Handle CORS preflight
  if (request.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    // 检查 KV 绑定
    if (!env.BTC_MONITOR_KV) {
        // 开发环境或未绑定时，返回空数组以免报错
        console.warn('BTC_MONITOR_KV not bound in Pages Functions.');
        return new Response('[]', {
            headers: { ...corsHeaders, 'Content-Type': 'application/json' }
        });
    }

    // 从 KV 读取机器人写入的历史记录
    const historyStr = await env.BTC_MONITOR_KV.get('SIGNAL_HISTORY');
    const history = historyStr || '[]';

    return new Response(history, {
      status: 200,
      headers: {
        ...corsHeaders,
        'Content-Type': 'application/json',
        'Cache-Control': 'public, max-age=60', // 缓存60秒
      }
    });

  } catch (err) {
    return new Response(JSON.stringify({ error: 'Failed to fetch history', details: err.message }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' }
    });
  }
}
