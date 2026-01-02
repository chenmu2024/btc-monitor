
/**
 * BTC 7x24 Cloudflare Monitor
 * 运行机制: Cron Trigger (每分钟触发)
 * 功能: 复刻前端 SmartMonitor 的核心逻辑 (资金流、深度墙、RSI)
 * 通知方式: Email (Resend API) + KV Storage (History)
 */

const CONFIG = {
  SYMBOL: 'BTCUSDT',
  // 邮件配置 (优先读取 env 环境变量)
  EMAIL_API_KEY: 're_becoqk6f_Pemb65UXXCGv6NN9gya5sP3p',
  EMAIL_TO: '1366629390@qq.com',
  EMAIL_FROM: 'BTC Monitor <onboarding@resend.dev>',
  
  // --- 阈值设置 (已降低，适合震荡行情调试) ---
  THRESHOLDS: {
    LARGE_WALL: 1000000,     // 100万U 挂单墙 (原 500万)
    NET_FLOW: 5000000,       // 500万U 净流入/流出 (原 2000万)
    RSI_OVERBOUGHT: 65,      // RSI > 65 预警 (原 70)
    RSI_OVERSOLD: 35         // RSI < 35 预警 (原 30)
  }
};

// --- 辅助函数 ---
const formatLarge = (num) => {
  const abs = Math.abs(num);
  if (abs > 100000000) return (num / 100000000).toFixed(2) + '亿';
  return (num / 10000).toFixed(2) + '万';
};
const formatCurrency = (num) => num?.toLocaleString('en-US', { style: 'currency', currency: 'USD' });
const formatPercent = (num) => (num * 100).toFixed(2) + '%';

// 生成唯一ID
const generateId = (prefix) => `${prefix}-${Date.now()}`;

// --- 核心：保存历史记录到 Cloudflare KV ---
async function saveSignalToKV(env, signal) {
  if (!env.BTC_MONITOR_KV) {
    console.log('KV Namespace NOT bound. Skip saving.');
    return;
  }

  try {
    // 1. 获取现有历史
    const historyStr = await env.BTC_MONITOR_KV.get('SIGNAL_HISTORY');
    let history = historyStr ? JSON.parse(historyStr) : [];

    // 2. 添加新信号 (去重)
    const lastSignal = history[0];
    if (lastSignal && lastSignal.title === signal.title && (signal.unixtime - lastSignal.unixtime) < 1800) {
      console.log('Duplicate signal skipped for KV');
      return;
    }

    // 插入头部
    history.unshift(signal);

    // 3. 限制长度 (只保留最近100条)
    if (history.length > 100) {
      history = history.slice(0, 100);
    }

    // 4. 写回 KV
    await env.BTC_MONITOR_KV.put('SIGNAL_HISTORY', JSON.stringify(history));
    console.log('Signal saved to KV history');
  } catch (e) {
    console.error('Failed to save to KV:', e);
  }
}

// 发送 Email 消息 (使用 Resend API)
async function sendAlert(env, title, message, level = 'INFO', snapshot = null) {
  // 1. 并行保存到 KV 历史记录
  if (snapshot) {
    const signalObj = {
      id: generateId(level),
      timestamp: new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' }),
      unixtime: Math.floor(Date.now() / 1000),
      title: title,
      message: message, // 简化消息用于前端展示
      type: 'BOT',
      severity: level === 'BULL' ? 'bullish' : level === 'BEAR' ? 'bearish' : 'neutral',
      score: 5, // Bot 产生的信号权重默认较高
      tags: ['后台监控', level],
      price: snapshot.price
    };
    // 异步执行保存，不阻塞邮件发送
    await saveSignalToKV(env, signalObj); 
  }

  const apiKey = env.RESEND_API_KEY || CONFIG.EMAIL_API_KEY;
  const toEmail = env.EMAIL_TO || CONFIG.EMAIL_TO;

  if (!apiKey || apiKey.includes('re_123')) {
    console.log('Missing Email API Key');
    return;
  }
  
  if (toEmail.includes('example.com')) {
    return;
  }

  const icon = level === 'BULL' ? '🟢' : level === 'BEAR' ? '🔴' : '⚠️';
  const color = level === 'BULL' ? '#0ecb81' : level === 'BEAR' ? '#f6465d' : '#f0b90b';
  const subject = `[${level}] ${title} - BTCUSDT`;
  const time = new Date().toISOString().replace('T', ' ').substring(0, 19) + ' UTC';
  
  // 构建快照 HTML
  let snapshotHtml = '';
  if (snapshot) {
    const flowColor = snapshot.netFlow > 0 ? '#0ecb81' : '#f6465d';
    const changeColor = snapshot.changePercent > 0 ? '#0ecb81' : '#f6465d';
    
    snapshotHtml = `
      <div style="background-color: #f5f7fa; padding: 15px; border-radius: 6px; border-left: 4px solid ${color}; margin-top: 15px;">
        <h3 style="margin: 0 0 10px 0; font-size: 14px; color: #666; text-transform: uppercase; border-bottom: 1px solid #e5e7eb; padding-bottom: 5px;">
          Market Snapshot (1H)
        </h3>
        <table style="width: 100%; font-size: 14px; border-collapse: collapse;">
          <tr>
            <td style="padding: 4px 0; color: #666;">Current Price:</td>
            <td style="padding: 4px 0; text-align: right; font-weight: bold; font-family: monospace;">${formatCurrency(snapshot.price)}</td>
          </tr>
          <tr>
            <td style="padding: 4px 0; color: #666;">24h Change:</td>
            <td style="padding: 4px 0; text-align: right; font-weight: bold; font-family: monospace; color: ${changeColor};">
              ${snapshot.changePercent > 0 ? '+' : ''}${formatPercent(snapshot.changePercent)}
            </td>
          </tr>
          <tr>
            <td style="padding: 4px 0; color: #666;">RSI (1H):</td>
            <td style="padding: 4px 0; text-align: right; font-weight: bold; font-family: monospace;">${snapshot.rsi.toFixed(1)}</td>
          </tr>
          <tr>
            <td style="padding: 4px 0; color: #666;">Net Flow (Latest):</td>
            <td style="padding: 4px 0; text-align: right; font-weight: bold; font-family: monospace; color: ${flowColor};">
              ${snapshot.netFlow > 0 ? '+' : ''}$${formatLarge(snapshot.netFlow)}
            </td>
          </tr>
        </table>
      </div>
    `;
  }

  // 构建完整 HTML 邮件内容
  const htmlContent = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; max-width: 600px; margin: 0 auto; background-color: #ffffff; border: 1px solid #e5e7eb; border-radius: 8px; overflow: hidden;">
      <div style="background-color: ${color}; color: white; padding: 15px; text-align: center;">
        <h2 style="margin: 0; font-size: 20px;">${icon} ${title}</h2>
      </div>
      <div style="padding: 20px;">
        <p style="font-size: 16px; color: #333; line-height: 1.6; margin-top: 0;">
          ${message.replace(/\n/g, '<br>')}
        </p>
        
        ${snapshotHtml}
        
        <div style="margin-top: 20px; padding-top: 15px; border-top: 1px solid #f3f4f6; text-align: center; font-size: 12px; color: #9ca3af;">
          Generated by Cloudflare Bot • ${time} • ${CONFIG.SYMBOL}
        </div>
      </div>
    </div>
  `;

  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${apiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        from: CONFIG.EMAIL_FROM,
        to: [toEmail],
        subject: subject,
        html: htmlContent
      })
    });
    const result = await res.json();
    console.log('Email sent:', result);
    return result;
  } catch (e) {
    console.error('Network Error Sending Email', e);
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
  if (losses === 0) return 100;
  let rs = (gains / period) / (losses / period);
  return 100 - (100 / (1 + rs));
}

// --- 核心分析逻辑 ---
async function checkMarket(env) {
  try {
    // 1. 获取数据
    const [tickerRes, klineRes, depthRes] = await Promise.all([
      fetch(`https://api.binance.com/api/v3/ticker/price?symbol=${CONFIG.SYMBOL}`),
      fetch(`https://fapi.binance.com/fapi/v1/klines?symbol=${CONFIG.SYMBOL}&interval=1h&limit=50`),
      fetch(`https://fapi.binance.com/fapi/v1/depth?symbol=${CONFIG.SYMBOL}&limit=20`)
    ]);

    const ticker = await tickerRes.json();
    const klines = await klineRes.json();
    const depth = await depthRes.json();

    const currentPrice = parseFloat(ticker.price);
    
    // 2. K线分析
    // 获取最新一根未收盘的K线 (Realtime) 和上一根已收盘的K线 (Confirmed)
    const currentK = klines[klines.length - 1]; 
    const prevK = klines[klines.length - 2];

    const calculateFlow = (k) => {
        const quoteVolume = parseFloat(k[7]); 
        const buyVolume = parseFloat(k[9]); // Taker buy base asset volume
        // 粗略计算: 主动买入 - (总成交 - 主动买入) = 净买入
        const buyQuoteVal = buyVolume * currentPrice;
        const totalQuoteVal = parseFloat(k[5]) * currentPrice; // Volume * Price
        return buyQuoteVal - (totalQuoteVal - buyQuoteVal);
    };

    const currentFlow = calculateFlow(currentK);
    const prevFlow = calculateFlow(prevK);
    const flowToWatch = Math.abs(currentFlow) > Math.abs(prevFlow) ? currentFlow : prevFlow; // 取波动更大那个

    const changePercent = (currentPrice - parseFloat(prevK[4])) / parseFloat(prevK[4]); 
    const closes = klines.map(k => parseFloat(k[4]));
    const rsi = calculateRSI(closes);

    const snapshot = {
        price: currentPrice,
        changePercent: changePercent,
        rsi: rsi,
        netFlow: flowToWatch,
        volume: parseFloat(currentK[7]),
        symbol: CONFIG.SYMBOL
    };

    // --- A. 深度墙分析 ---
    const checkDepth = async () => {
        const bids = depth.bids.map(x => ({ p: parseFloat(x[0]), q: parseFloat(x[1]) }));
        const asks = depth.asks.map(x => ({ p: parseFloat(x[0]), q: parseFloat(x[1]) }));
        
        const avgBid = bids.reduce((a,b) => a+b.q, 0) / bids.length;
        const avgAsk = asks.reduce((a,b) => a+b.q, 0) / asks.length;
        
        const buyWall = bids.find(b => b.q > avgBid * 4 && b.p * b.q > CONFIG.THRESHOLDS.LARGE_WALL);
        const sellWall = asks.find(a => a.q > avgAsk * 4 && a.p * a.q > CONFIG.THRESHOLDS.LARGE_WALL);

        // 墙必须非常靠近现价 (1.5%)
        if (buyWall && (currentPrice - buyWall.p)/currentPrice < 0.015) {
             await sendAlert(env, '发现主力买单墙', `位置: $${buyWall.p}\n金额: $${formatLarge(buyWall.p * buyWall.q)}`, 'BULL', snapshot);
        }
        if (sellWall && (sellWall.p - currentPrice)/currentPrice < 0.015) {
             await sendAlert(env, '发现主力卖单墙', `位置: $${sellWall.p}\n金额: $${formatLarge(sellWall.p * sellWall.q)}`, 'BEAR', snapshot);
        }
    };

    // --- B. 资金流与 RSI ---
    const checkFlow = async () => {
        // 逻辑 1: 隐蔽吸筹 (流正，价不涨)
        if (currentFlow > CONFIG.THRESHOLDS.NET_FLOW && changePercent < 0.005) {
            await sendAlert(env, '主力吸筹 (资金流入)', `资金净流入 $${formatLarge(currentFlow)}，价格未明显上涨。`, 'BULL', snapshot);
        }
        // 逻辑 2: 高位出逃 (流负，价涨)
        else if (currentFlow < -CONFIG.THRESHOLDS.NET_FLOW && changePercent > -0.002) {
            await sendAlert(env, '主力出逃 (资金流出)', `资金净流出 $${formatLarge(Math.abs(currentFlow))}，注意诱多。`, 'BEAR', snapshot);
        }
        
        // 逻辑 3: RSI 预警
        if (rsi > CONFIG.THRESHOLDS.RSI_OVERBOUGHT) {
            await sendAlert(env, 'RSI 超买预警', `RSI(1H) 达到 ${rsi.toFixed(1)}，短期可能回调。`, 'BEAR', snapshot);
        } else if (rsi < CONFIG.THRESHOLDS.RSI_OVERSOLD) {
            await sendAlert(env, 'RSI 超卖预警', `RSI(1H) 达到 ${rsi.toFixed(1)}，短期可能反弹。`, 'BULL', snapshot);
        }
    };

    await Promise.all([checkDepth(), checkFlow()]);

  } catch (e) {
    console.error('Check Market Error', e);
  }
}

export default {
  // 1. Cron Trigger (每分钟自动运行)
  async scheduled(event, env, ctx) {
    ctx.waitUntil(checkMarket(env));
  },
  
  // 2. HTTP 入口 (用于手动测试)
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    
    // 前端获取历史
    if (url.pathname === '/history') {
       if (!env.BTC_MONITOR_KV) return new Response('KV Not Bound', { status: 500 });
       const history = await env.BTC_MONITOR_KV.get('SIGNAL_HISTORY');
       return new Response(history || '[]', {
           headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
       });
    }

    // 强制发送测试邮件: 访问 你的worker地址?test_email=true
    if (url.searchParams.get('test_email') === 'true') {
        const testSnapshot = { price: 65000, changePercent: 0.01, rsi: 50, netFlow: 1000000, volume: 5000000, symbol: 'TEST' };
        await sendAlert(env, '测试邮件 (Test Alert)', '如果您收到这封邮件，说明机器人邮件发送功能正常。', 'BULL', testSnapshot);
        return new Response("Test email sent. Check your inbox.");
    }

    // 手动触发一次检查
    await checkMarket(env);
    return new Response("Bot checked successfully (Manual Trigger).");
  }
};
