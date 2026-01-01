
/**
 * BTC 7x24 Cloudflare Monitor
 * 运行机制: Cron Trigger (每分钟触发)
 * 功能: 复刻前端 SmartMonitor 的核心逻辑 (资金流、深度墙、RSI)
 * 通知方式: Email (Resend API) + KV Storage (History)
 */

const CONFIG = {
  SYMBOL: 'BTCUSDT',
  // 邮件配置
  EMAIL_API_KEY: 're_becoqk6f_Pemb65UXXCGv6NN9gya5sP3p',
  EMAIL_TO: '1366629390@qq.com',
  EMAIL_FROM: 'BTC Monitor <onboarding@resend.dev>',
  
  // 阈值设置
  THRESHOLDS: {
    LARGE_WALL: 5000000,     // 500万U 挂单墙
    NET_FLOW: 20000000,      // 2000万U 净流入/流出
    RSI_OVERBOUGHT: 70,
    RSI_OVERSOLD: 30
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
    // 简单的去重逻辑：如果最近的一条标题相同且时间在30分钟内，则不添加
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
            <td style="padding: 4px 0; color: #666;">RSI (14):</td>
            <td style="padding: 4px 0; text-align: right; font-weight: bold; font-family: monospace;">${snapshot.rsi.toFixed(1)}</td>
          </tr>
          <tr>
            <td style="padding: 4px 0; color: #666;">Net Flow (1H):</td>
            <td style="padding: 4px 0; text-align: right; font-weight: bold; font-family: monospace; color: ${flowColor};">
              ${snapshot.netFlow > 0 ? '+' : ''}$${formatLarge(snapshot.netFlow)}
            </td>
          </tr>
          <tr>
            <td style="padding: 4px 0; color: #666;">Volume (1H):</td>
            <td style="padding: 4px 0; text-align: right; font-weight: bold; font-family: monospace;">$${formatLarge(snapshot.volume)}</td>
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
  } catch (e) {
    console.error('Network Error Sending Email', e);
  }
}

// RSI 计算 (简化版)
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
    // 1. 获取数据 (并行请求以提高速度)
    const [tickerRes, klineRes, depthRes] = await Promise.all([
      fetch(`https://api.binance.com/api/v3/ticker/price?symbol=${CONFIG.SYMBOL}`),
      fetch(`https://fapi.binance.com/fapi/v1/klines?symbol=${CONFIG.SYMBOL}&interval=1h&limit=50`), // Fetch more klines for accurate RSI
      fetch(`https://fapi.binance.com/fapi/v1/depth?symbol=${CONFIG.SYMBOL}&limit=20`)
    ]);

    const ticker = await tickerRes.json();
    const klines = await klineRes.json();
    const depth = await depthRes.json();

    const currentPrice = parseFloat(ticker.price);
    
    // 2. 预计算市场指标 (Market Snapshot)
    const lastK = klines[klines.length - 1]; 
    const quoteVolume = parseFloat(lastK[7]); // Quote Volume in USDT
    const buyVolume = parseFloat(lastK[9]); // Taker buy base asset volume
    
    // 计算净流入 (U本位近似值)
    const netInflow = (buyVolume - (parseFloat(lastK[5]) - buyVolume)) * currentPrice;
    const changePercent = (currentPrice - parseFloat(klines[klines.length-2][4])) / parseFloat(klines[klines.length-2][4]); 
    const closes = klines.map(k => parseFloat(k[4]));
    const rsi = calculateRSI(closes);

    const snapshot = {
        price: currentPrice,
        changePercent: changePercent,
        rsi: rsi,
        netFlow: netInflow,
        volume: quoteVolume,
        symbol: CONFIG.SYMBOL
    };

    // --- A. 深度墙分析 (Order Book) ---
    const checkDepth = async () => {
        const bids = depth.bids.map(x => ({ p: parseFloat(x[0]), q: parseFloat(x[1]) }));
        const asks = depth.asks.map(x => ({ p: parseFloat(x[0]), q: parseFloat(x[1]) }));
        
        const avgBid = bids.reduce((a,b) => a+b.q, 0) / bids.length;
        const avgAsk = asks.reduce((a,b) => a+b.q, 0) / asks.length;
        
        // 4倍均值且金额大于阈值
        const buyWall = bids.find(b => b.q > avgBid * 4 && b.p * b.q > CONFIG.THRESHOLDS.LARGE_WALL);
        const sellWall = asks.find(a => a.q > avgAsk * 4 && a.p * a.q > CONFIG.THRESHOLDS.LARGE_WALL);

        // 必须在现价 2% 范围内
        if (buyWall && (currentPrice - buyWall.p)/currentPrice < 0.02) {
             await sendAlert(env, '发现主力买单墙', `位置: $${buyWall.p}\n金额: $${formatLarge(buyWall.p * buyWall.q)}`, 'BULL', snapshot);
        }
        if (sellWall && (sellWall.p - currentPrice)/currentPrice < 0.02) {
             await sendAlert(env, '发现主力卖单墙', `位置: $${sellWall.p}\n金额: $${formatLarge(sellWall.p * sellWall.q)}`, 'BEAR', snapshot);
        }
    };

    // --- B. 资金流与技术分析 (Smart Money) ---
    const checkFlow = async () => {
        // 逻辑 1: 隐蔽吸筹
        if (netInflow > CONFIG.THRESHOLDS.NET_FLOW && changePercent < 0.002 && changePercent > -0.01) {
            let msg = `1小时内主力资金净流入 $${formatLarge(netInflow)}，但价格滞涨，可能正在吸筹。`;
            if (rsi < 40) msg += `\n⚡ RSI(${rsi.toFixed(1)}) 处于低位，共振看涨。`;
            await sendAlert(env, '主力隐蔽吸筹 (1H)', msg, 'BULL', snapshot);
        }
        // 逻辑 2: 高位出逃
        else if (netInflow < -CONFIG.THRESHOLDS.NET_FLOW && changePercent > 0.005) {
            let msg = `1小时内主力资金净流出 $${formatLarge(Math.abs(netInflow))}，价格背离上涨，注意诱多风险。`;
            if (rsi > 65) msg += `\n⚡ RSI(${rsi.toFixed(1)}) 处于高位，注意回调。`;
            await sendAlert(env, '主力高位出逃 (1H)', msg, 'BEAR', snapshot);
        }
        // 逻辑 3: 极端行情
        else if (rsi > 80) {
            await sendAlert(env, 'RSI 极度超买警告', `RSI(1H) 达到 ${rsi.toFixed(1)}，市场情绪过热，随时可能回调。`, 'BEAR', snapshot);
        } else if (rsi < 20) {
            await sendAlert(env, 'RSI 极度超卖警告', `RSI(1H) 达到 ${rsi.toFixed(1)}，市场进入超卖区，可能出现反弹。`, 'BULL', snapshot);
        }
    };

    await Promise.all([checkDepth(), checkFlow()]);

  } catch (e) {
    console.error('Check Market Error', e);
  }
}

export default {
  // Cron Trigger 入口 (Cloudflare 定时任务)
  async scheduled(event, env, ctx) {
    ctx.waitUntil(checkMarket(env));
  },
  // HTTP 入口 (兼顾手动测试和API服务)
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    
    // 如果是请求历史数据 (用于前端 App 获取)
    // 实际上通常建议使用 Pages Functions 访问 KV，但这里为了方便测试也可以保留
    if (url.pathname === '/history') {
       if (!env.BTC_MONITOR_KV) return new Response('KV Not Bound', { status: 500 });
       const history = await env.BTC_MONITOR_KV.get('SIGNAL_HISTORY');
       return new Response(history || '[]', {
           headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
       });
    }

    await checkMarket(env);
    return new Response("Bot checked successfully. History saved to KV.");
  }
};
