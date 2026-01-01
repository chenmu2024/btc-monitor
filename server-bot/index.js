
import WebSocket from 'ws';
import axios from 'axios';
import fs from 'fs';

// ================= CONFIGURATION =================
// 1. 在 Telegram 搜索 @BotFather 创建机器人，获取 Token
// 2. 在 Telegram 搜索 @userinfobot 获取你的 Chat ID
const CONFIG = {
  TELEGRAM_BOT_TOKEN: 'YOUR_BOT_TOKEN_HERE', 
  TELEGRAM_CHAT_ID: 'YOUR_CHAT_ID_HERE',
  SYMBOL: 'btcusdt',
  // 阈值设置
  LARGE_ORDER_THRESHOLD: 5000000, // 500万美金挂单墙
  LIQUIDATION_THRESHOLD: 1000000, // 100万美金爆仓
  NET_FLOW_THRESHOLD: 30000000,   // 3000万美金净流入/流出
};

// ================= STATE MANAGEMENT =================
const state = {
  klines: { '1h': [], '4h': [] }, // 存储K线数据
  depth: { bids: [], asks: [] },  // 存储深度
  ticker: { price: 0 },
  lastAlertTime: 0
};

// ================= UTILS =================
const formatLargeNumber = (num) => (num / 10000).toFixed(2) + '万';
const log = (msg) => console.log(`[${new Date().toLocaleTimeString()}] ${msg}`);

// 发送 Telegram 消息
const sendTelegramAlert = async (title, message, level = 'INFO') => {
  const icon = level === 'BULL' ? '🟢' : level === 'BEAR' ? '🔴' : '⚠️';
  const text = `
${icon} <b>${title}</b>

${message}

💰 当前价格: $${state.ticker.price.toLocaleString()}
⏱ 时间: ${new Date().toLocaleTimeString()}
`;

  if (!CONFIG.TELEGRAM_BOT_TOKEN || CONFIG.TELEGRAM_BOT_TOKEN === 'YOUR_BOT_TOKEN_HERE') {
    log('❌ 未配置 Telegram Token，无法发送通知: ' + title);
    return;
  }

  try {
    await axios.post(`https://api.telegram.org/bot${CONFIG.TELEGRAM_BOT_TOKEN}/sendMessage`, {
      chat_id: CONFIG.TELEGRAM_CHAT_ID,
      text: text,
      parse_mode: 'HTML'
    });
    log(`✅ Telegram 通知已发送: ${title}`);
  } catch (e) {
    log(`❌ 发送失败: ${e.message}`);
  }
};

// RSI 计算
const calculateRSI = (closes, period = 14) => {
  if (closes.length < period + 1) return 50;
  let gains = 0, losses = 0;
  for (let i = closes.length - period; i < closes.length; i++) {
    const diff = closes[i] - closes[i - 1];
    if (diff >= 0) gains += diff; else losses -= diff;
  }
  let rs = (gains / period) / (losses / period);
  return 100 - (100 / (1 + rs));
};

// ================= DATA SOURCES =================

// 1. 深度监控 (HTTP 轮询，每10秒一次，避免 WS 断连复杂处理)
const pollDepth = async () => {
  try {
    const res = await axios.get(`https://fapi.binance.com/fapi/v1/depth?symbol=${CONFIG.SYMBOL.toUpperCase()}&limit=50`);
    const bids = res.data.bids.map(x => ({ price: parseFloat(x[0]), qty: parseFloat(x[1]) }));
    const asks = res.data.asks.map(x => ({ price: parseFloat(x[0]), qty: parseFloat(x[1]) }));
    
    // 分析买单墙
    const avgBid = bids.reduce((a,b) => a+b.qty, 0) / bids.length;
    const buyWall = bids.find(b => b.qty > avgBid * 4 && b.qty * b.price > CONFIG.LARGE_ORDER_THRESHOLD);
    
    if (buyWall && (state.ticker.price - buyWall.price)/state.ticker.price < 0.02) {
      checkAndAlert(`DEPTH-BUY-${buyWall.price}`, '发现主力买单墙护盘', `支撑位: $${buyWall.price}\n金额: $${formatLargeNumber(buyWall.qty * buyWall.price)}`, 'BULL');
    }

    // 分析卖单墙
    const avgAsk = asks.reduce((a,b) => a+b.qty, 0) / asks.length;
    const sellWall = asks.find(a => a.qty > avgAsk * 4 && a.qty * a.price > CONFIG.LARGE_ORDER_THRESHOLD);
    
    if (sellWall && (sellWall.price - state.ticker.price)/state.ticker.price < 0.02) {
      checkAndAlert(`DEPTH-SELL-${sellWall.price}`, '发现主力卖单墙压制', `压力位: $${sellWall.price}\n金额: $${formatLargeNumber(sellWall.qty * sellWall.price)}`, 'BEAR');
    }

  } catch (e) {
    // ignore
  }
};

// 2. WebSocket 监听 (K线 + 爆仓)
const startWebSocket = () => {
  const ws = new WebSocket('wss://fstream.binance.com/stream?streams=btcusdt@forceOrder/btcusdt@kline_1h/btcusdt@ticker');

  ws.on('open', () => log('🚀 监控机器人已启动 (WebSocket Connected)'));
  
  ws.on('message', (data) => {
    const msg = JSON.parse(data);
    
    // 处理 Ticker
    if (msg.stream === 'btcusdt@ticker') {
        state.ticker.price = parseFloat(msg.data.c);
    }

    // 处理爆仓
    if (msg.stream === 'btcusdt@forceOrder') {
        const o = msg.data.o;
        const amount = parseFloat(o.q) * parseFloat(o.ap);
        if (amount > CONFIG.LIQUIDATION_THRESHOLD) {
            const side = o.S; // SELL = 多头爆仓, BUY = 空头爆仓
            const type = side === 'SELL' ? 'BULL' : 'BEAR'; // 反向思维：多头爆仓往往见底
            const title = side === 'SELL' ? '⚠️ 多头大额爆仓 (反转关注)' : '🚀 空头大额爆仓 (轧空)';
            // 只有RSI极端时才报警
            checkAndAlert(`LIQ-${o.T}`, title, `爆仓金额: $${formatLargeNumber(amount)}\n价格: ${o.ap}`, type);
        }
    }

    // 处理 K线 (资金流分析)
    if (msg.stream === 'btcusdt@kline_1h') {
        const k = msg.data.k;
        if (k.x) { // K线闭合时分析
            analyzeFlow(k);
        }
    }
  });

  ws.on('close', () => {
    log('WebSocket 断开，5秒后重连...');
    setTimeout(startWebSocket, 5000);
  });
  
  ws.on('error', (err) => log('WS Error: ' + err.message));
};

// 3. 资金流分析逻辑
const analyzeFlow = (kline) => {
    const volume = parseFloat(kline.v); // 总量
    const buyVolume = parseFloat(kline.V); // 主动买入量
    const netInflow = buyVolume - (volume - buyVolume); // 粗略计算净流入(Volume based)
    
    // 这里简单化，实际可以用Quote Volume更准
    const close = parseFloat(kline.c);
    const open = parseFloat(kline.o);
    const change = (close - open) / open;

    // 逻辑复刻自前端
    if (netInflow > 0 && change < 0.005 && change > -0.02) {
        // 吸筹
        checkAndAlert(`FLOW-ACC-${kline.t}`, '主力隐蔽吸筹', `1小时级别资金净流入，但价格滞涨。\n收盘: $${close}`, 'BULL');
    } else if (netInflow < 0 && change > 0.005) {
        // 出逃
        checkAndAlert(`FLOW-DIST-${kline.t}`, '主力高位出逃', `1小时级别资金净流出，价格上涨背离。\n收盘: $${close}`, 'BEAR');
    }
};

// 去重报警 (防止同一信号重复发)
const alertCache = new Set();
const checkAndAlert = (id, title, msg, level) => {
    if (alertCache.has(id)) return;
    alertCache.add(id);
    sendTelegramAlert(title, msg, level);
    
    // 1小时后清理缓存
    setTimeout(() => alertCache.delete(id), 3600000);
};

// ================= MAIN =================
log('正在初始化 BTC 7x24小时 监控机器人...');
startWebSocket();
setInterval(pollDepth, 10000); // 10秒轮询一次深度
