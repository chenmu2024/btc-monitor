
/**
 * Cloudflare Worker Bot
 * 运行机制：通过 Cron Trigger 每分钟触发一次
 * 功能：检查 K线资金流、RSI、深度墙
 * 限制：由于不是长连接，无法捕捉毫秒级爆仓流，但适合捕捉趋势。
 */

// ================= 配置区域 =================
const CONFIG = {
  // 部署后在 Cloudflare 后台配置环境变量，或者直接填在这里(不推荐公开Token)
  TELEGRAM_BOT_TOKEN: 'YOUR_BOT_TOKEN_HERE', 
  TELEGRAM_CHAT_ID: 'YOUR_CHAT_ID_HERE',
  SYMBOL: 'BTCUSDT',
  THRESHOLDS: {
    LARGE_WALL: 5000000,    // 500万U 挂单墙
    NET_FLOW: 20000000      // 2000万U 净流入
  }
};

// ================= 辅助函数 =================
const formatLarge = (num) => (num / 10000).toFixed(2) + '万';

async function sendAlert(env, title, message, level = 'INFO') {
  const token = env.TELEGRAM_BOT_TOKEN || CONFIG.TELEGRAM_BOT_TOKEN;
  const chatId = env.TELEGRAM_CHAT_ID || CONFIG.TELEGRAM_CHAT_ID;

  if (!token || token.includes('YOUR_BOT')) return; // 未配置

  const icon = level === 'BULL' ? '🟢' : level === 'BEAR' ? '🔴' : '⚠️';
  const text = `${icon} <b>${title}</b>\n\n${message}\n\n⏱ ${new Date().toISOString().substring(11, 19)} (UTC)`;

  try {
    await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text: text,
        parse_mode: 'HTML'
      })
    });
  } catch (e) {
    console.error('Send failed', e);
  }
}

// RSI 计算
function calculateRSI(closes, period = 14) {
  if (closes.length < period + 1) return 50;
  let gains = 0, losses = 0;
  for (let i = closes.length - period; i < closes.length; i++) {
    const diff = closes[i] - closes[i - 1];
    if (diff >= 0) gains += diff; else losses -= diff;
  }
  let rs = (gains / period) / (losses / period);
  return 100 - (100 / (1 + rs));
}

// ================= 核心逻辑 =================

async function checkMarket(env) {
  // 并行获取数据：价格、K线、深度
  // Cloudflare 使用原生 fetch
  const [tickerRes, klineRes, depthRes] = await Promise.all([
    fetch(`https://api.binance.com/api/v3/ticker/price?symbol=${CONFIG.SYMBOL}`),
    fetch(`https://fapi.binance.com/fapi/v1/klines?symbol=${CONFIG.SYMBOL}&interval=1h&limit=20`),
    fetch(`https://fapi.binance.com/fapi/v1/depth?symbol=${CONFIG.SYMBOL}&limit=20`)
  ]);

  const ticker = await tickerRes.json();
  const klines = await klineRes.json();
  const depth = await depthRes.json();

  const currentPrice = parseFloat(ticker.price);

  // 1. 深度墙分析
  // 买单墙
  const bids = depth.bids.map(x => ({ p: parseFloat(x[0]), q: parseFloat(x[1]) }));
  const avgBid = bids.reduce((a,b) => a+b.q, 0) / bids.length;
  const buyWall = bids.find(b => b.q > avgBid * 4 && b.p * b.q > CONFIG.THRESHOLDS.LARGE_WALL);
  
  // 必须离现价很近 (2%以内)
  if (buyWall && (currentPrice - buyWall.p)/currentPrice < 0.02) {
    await sendAlert(env, '发现主力买单墙', `在 $${buyWall.p} 处有支撑\n金额: $${formatLarge(buyWall.p * buyWall.q)}`, 'BULL');
  }

  // 卖单墙
  const asks = depth.asks.map(x => ({ p: parseFloat(x[0]), q: parseFloat(x[1]) }));
  const avgAsk = asks.reduce((a,b) => a+b.q, 0) / asks.length;
  const sellWall = asks.find(a => a.q > avgAsk * 4 && a.p * a.q > CONFIG.THRESHOLDS.LARGE_WALL);

  if (sellWall && (sellWall.p - currentPrice)/currentPrice < 0.02) {
    await sendAlert(env, '发现主力卖单墙', `在 $${sellWall.p} 处有压单\n金额: $${formatLarge(sellWall.p * sellWall.q)}`, 'BEAR');
  }

  // 2. K线资金分析 (看最近的一根完成的K线)
  // klines[last] 是当前还没走完的，klines[last-1] 是刚走完的
  const lastK = klines[klines.length - 1]; // 当前正在走的
  const volume = parseFloat(lastK[5]);
  const buyVolume = parseFloat(lastK[9]); // Taker buy base asset volume
  const netInflow = (buyVolume - (volume - buyVolume)) * currentPrice; // 估算U本位净流入
  
  // 简单的背离判断
  const openPrice = parseFloat(lastK[1]);
  const closePrice = parseFloat(lastK[4]);
  const change = (closePrice - openPrice) / openPrice;

  // 价格没涨(微跌或横盘)，但资金大举流入 -> 吸筹
  if (netInflow > CONFIG.THRESHOLDS.NET_FLOW && change < 0.002 && change > -0.01) {
    // 还需要结合 RSI
    const closes = klines.map(k => parseFloat(k[4]));
    const rsi = calculateRSI(closes);
    
    let msg = `1小时级资金净流入 $${formatLarge(netInflow)}，但价格滞涨。`;
    if (rsi < 35) msg += `\n⚡️ RSI (${rsi.toFixed(1)}) 处于低位，共振看涨！`;

    await sendAlert(env, '主力隐蔽吸筹 (1H)', msg, 'BULL');
  }

  // 价格涨了，但资金流出 -> 出货
  else if (netInflow < -CONFIG.THRESHOLDS.NET_FLOW && change > 0.005) {
     const closes = klines.map(k => parseFloat(k[4]));
     const rsi = calculateRSI(closes);

     let msg = `1小时级资金净流出 $${formatLarge(Math.abs(netInflow))}，价格却在上涨(背离)。`;
     if (rsi > 65) msg += `\n⚡️ RSI (${rsi.toFixed(1)}) 处于高位，注意回调！`;

     await sendAlert(env, '主力高位出逃 (1H)', msg, 'BEAR');
  }
}

export default {
  // 这个是 Cloudflare Cron Trigger 的入口
  async scheduled(event, env, ctx) {
    ctx.waitUntil(checkMarket(env));
  },
  
  // 方便调试：如果你通过浏览器访问 worker URL，也会触发一次
  async fetch(request, env, ctx) {
    await checkMarket(env);
    return new Response("Bot Checked successfully.", { status: 200 });
  }
};
