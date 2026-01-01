
/**
 * BTC 7x24 Cloudflare Monitor
 * 运行机制: Cron Trigger (每分钟触发)
 * 功能: 复刻前端 SmartMonitor 的核心逻辑 (资金流、深度墙、RSI)
 * 通知方式: Email (Resend API)
 */

const CONFIG = {
  SYMBOL: 'BTCUSDT',
  // 邮件配置
  // 1. 去 https://resend.com 注册获取 API Key
  // 2. 将 API Key 填入 Cloudflare 后台变量或下方 (生产环境建议用 Cloudflare 环境变量)
  EMAIL_API_KEY: 're_becoqk6f_Pemb65UXXCGv6NN9gya5sP3p', // 你的 Resend API Key
  EMAIL_TO: '1366629390@qq.com', // 接收通知的邮箱
  EMAIL_FROM: 'BTC Monitor <onboarding@resend.dev>', // 发件人 (Resend 默认测试发件人，绑定域名后可改)
  
  // 阈值设置 (可以根据波动率调整)
  THRESHOLDS: {
    LARGE_WALL: 5000000,     // 500万U 挂单墙
    NET_FLOW: 20000000,      // 2000万U 净流入/流出
    RSI_OVERBOUGHT: 70,
    RSI_OVERSOLD: 30
  }
};

// --- 辅助函数 ---
const formatLarge = (num) => (num / 10000).toFixed(2) + '万';

// 发送 Email 消息 (使用 Resend API)
async function sendAlert(env, title, message, level = 'INFO') {
  const apiKey = env.RESEND_API_KEY || CONFIG.EMAIL_API_KEY;
  const toEmail = env.EMAIL_TO || CONFIG.EMAIL_TO;

  if (!apiKey || apiKey.includes('re_123')) {
    console.log('Missing Email API Key');
    return;
  }
  
  // 检查是否修改了默认邮箱
  if (toEmail.includes('example.com')) {
    console.log('配置错误: 请先在代码中修改 EMAIL_TO 为你的真实邮箱地址');
    return;
  }

  const icon = level === 'BULL' ? '🟢' : level === 'BEAR' ? '🔴' : '⚠️';
  const subject = `${icon} ${title} - BTC 监控警报`;
  const time = new Date().toISOString().substring(11, 16) + ' (UTC)';
  
  // 构建 HTML 邮件内容
  const htmlContent = `
    <div style="font-family: Arial, sans-serif; padding: 20px; border: 1px solid #eee; border-radius: 8px;">
      <h2 style="color: ${level === 'BULL' ? '#0ecb81' : level === 'BEAR' ? '#f6465d' : '#333'};">
        ${icon} ${title}
      </h2>
      <p style="font-size: 16px; line-height: 1.6; color: #555;">
        ${message.replace(/\n/g, '<br>')}
      </p>
      <hr style="border: none; border-top: 1px solid #eee; margin: 20px 0;">
      <p style="font-size: 12px; color: #999;">
        ⏱ 触发时间: ${time}<br>
        🤖 来自 Cloudflare Worker 监控机器人
      </p>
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

    if (!res.ok) {
        const err = await res.text();
        console.error('Email Send Failed:', err);
    } else {
        console.log('Email Sent Successfully');
    }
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
      fetch(`https://fapi.binance.com/fapi/v1/klines?symbol=${CONFIG.SYMBOL}&interval=1h&limit=20`),
      fetch(`https://fapi.binance.com/fapi/v1/depth?symbol=${CONFIG.SYMBOL}&limit=20`)
    ]);

    const ticker = await tickerRes.json();
    const klines = await klineRes.json();
    const depth = await depthRes.json();

    const currentPrice = parseFloat(ticker.price);
    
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
             await sendAlert(env, '发现主力买单墙', `位置: $${buyWall.p}\n金额: $${formatLarge(buyWall.p * buyWall.q)}`, 'BULL');
        }
        if (sellWall && (sellWall.p - currentPrice)/currentPrice < 0.02) {
             await sendAlert(env, '发现主力卖单墙', `位置: $${sellWall.p}\n金额: $${formatLarge(sellWall.p * sellWall.q)}`, 'BEAR');
        }
    };

    // --- B. 资金流与技术分析 (Smart Money) ---
    const checkFlow = async () => {
        // 取最近完成的一根K线
        const lastK = klines[klines.length - 1]; 
        const openPrice = parseFloat(lastK[1]);
        const closePrice = parseFloat(lastK[4]);
        const volume = parseFloat(lastK[5]);
        const buyVolume = parseFloat(lastK[9]); // Taker buy base asset volume
        
        // 计算净流入 (U本位)
        const netInflow = (buyVolume - (volume - buyVolume)) * currentPrice;
        const changePercent = (closePrice - openPrice) / openPrice;
        
        // 计算 RSI
        const closes = klines.map(k => parseFloat(k[4]));
        const rsi = calculateRSI(closes);

        // 逻辑 1: 隐蔽吸筹 (资金进，价格不涨)
        if (netInflow > CONFIG.THRESHOLDS.NET_FLOW && changePercent < 0.002 && changePercent > -0.01) {
            let msg = `1小时内主力资金净流入 $${formatLarge(netInflow)}，但价格滞涨。`;
            if (rsi < 40) msg += `\n⚡ RSI(${rsi.toFixed(1)}) 处于低位，共振看涨。`;
            await sendAlert(env, '主力隐蔽吸筹 (1H)', msg, 'BULL');
        }

        // 逻辑 2: 高位出逃 (资金出，价格涨)
        else if (netInflow < -CONFIG.THRESHOLDS.NET_FLOW && changePercent > 0.005) {
            let msg = `1小时内主力资金净流出 $${formatLarge(Math.abs(netInflow))}，价格背离上涨。`;
            if (rsi > 65) msg += `\n⚡ RSI(${rsi.toFixed(1)}) 处于高位，注意回调。`;
            await sendAlert(env, '主力高位出逃 (1H)', msg, 'BEAR');
        }
        
        // 逻辑 3: 极端行情 (RSI 超买超卖)
        else if (rsi > 80) {
            await sendAlert(env, 'RSI 极度超买警告', `RSI(1H) 达到 ${rsi.toFixed(1)}，市场情绪过热。`, 'BEAR');
        } else if (rsi < 20) {
            await sendAlert(env, 'RSI 极度超卖警告', `RSI(1H) 达到 ${rsi.toFixed(1)}，可能出现超跌反弹。`, 'BULL');
        }
    };

    await Promise.all([checkDepth(), checkFlow()]);

  } catch (e) {
    console.error('Check Market Error', e);
  }
}

export default {
  // Cron Trigger 入口
  async scheduled(event, env, ctx) {
    ctx.waitUntil(checkMarket(env));
  },
  // HTTP 入口 (用于测试)
  async fetch(request, env, ctx) {
    await checkMarket(env);
    return new Response("Bot checked successfully.");
  }
};
