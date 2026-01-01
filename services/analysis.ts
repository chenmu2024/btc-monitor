
import { FlowDataRow, AnalysisSignal, SignalSeverity, TickerData, AdvancedMarketData, OrderBookData, KlineData, LiquidationEvent } from '../types';
import { formatLargeNumber } from '../utils';

// --- Helper Functions ---

const calculateRSI = (closes: number[], period: number = 14): number => {
  if (closes.length < period + 1) return 50;
  let gains = 0;
  let losses = 0;
  for (let i = closes.length - period; i < closes.length; i++) {
    const diff = closes[i] - closes[i - 1];
    if (diff >= 0) gains += diff;
    else losses -= diff;
  }
  let avgGain = gains / period;
  let avgLoss = losses / period;
  if (avgLoss === 0) return 100;
  const rs = avgGain / avgLoss;
  return 100 - (100 / (1 + rs));
};

export const calculateVWAP = (klines: KlineData[]): number => {
    if (!klines || klines.length === 0) return 0;
    let cumVol = 0;
    let cumVolPrice = 0;
    klines.forEach(k => {
        const close = parseFloat(k[4]);
        const high = parseFloat(k[2]);
        const low = parseFloat(k[3]);
        const vol = parseFloat(k[7]);
        const typicalPrice = (high + low + close) / 3;
        cumVol += vol;
        cumVolPrice += (typicalPrice * vol);
    });
    return cumVol > 0 ? cumVolPrice / cumVol : 0;
}

const getKlineFlow = (k: KlineData): number => {
    const volume = parseFloat(k[7]); // Quote Volume
    const buyVolume = parseFloat(k[10]); // Taker Buy Quote Volume
    return buyVolume - (volume - buyVolume); // Net Inflow
}

// Calculate Standard Deviation for Volatility
const calculateStdDev = (values: number[]): number => {
    const mean = values.reduce((a, b) => a + b, 0) / values.length;
    const variance = values.reduce((a, b) => a + Math.pow(b - mean, 2), 0) / values.length;
    return Math.sqrt(variance);
};

// Calculate Average Trade Size (Whale metric)
const getAvgTradeSize = (k: KlineData): number => {
    const quoteVol = parseFloat(k[7]);
    const numTrades = k[8];
    return numTrades > 0 ? quoteVol / numTrades : 0;
}

const generateId = (prefix: string, label: string) => `${prefix}-${label}-${new Date().getMinutes()}`;

/**
 * Smart Money Analysis Engine V3 (Ultimate)
 * Upgrades: Whale Analysis, MTF Confluence, Support Defense
 */
export const analyzeMarket = (
  spotData: FlowDataRow[],
  futuresData: FlowDataRow[],
  ticker: TickerData | null,
  advancedData: AdvancedMarketData | null,
  orderBook: OrderBookData | null,
  recentFuturesKlines: Record<string, KlineData[]>,
  recentSpotKlines: Record<string, KlineData[]>, // Needed for Whale Analysis
  recentLiquidations: LiquidationEvent[]
): AnalysisSignal[] => {
  const signals: AnalysisSignal[] = [];

  if (!ticker) return [];

  const currentTimeStr = new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
  const nowUnix = Math.floor(Date.now() / 1000);
  const currentPrice = ticker.price;
  const klines1h = recentFuturesKlines['1h'] || []; // Use Futures for Technicals
  const spot1h = recentSpotKlines['1h'] || [];      // Use Spot for Volume/Whale Analysis

  // Data Pre-processing
  let rsi = 50;
  if (klines1h.length > 20) {
      const closes = klines1h.map(k => parseFloat(k[4]));
      rsi = calculateRSI(closes);
  }

  // =========================================================
  // 1. WHALE ACTIVITY ANALYSIS (鲸鱼行为)
  // Logic: Sudden spike in Average Trade Size (TotalVol / Count)
  // =========================================================
  if (spot1h.length >= 24) {
      const currentSpotK = spot1h[spot1h.length - 1];
      const currentAvgTradeSize = getAvgTradeSize(currentSpotK);
      
      // Calculate SMA of Avg Trade Size for last 24 hours
      const last24 = spot1h.slice(-25, -1);
      const avgTradeSizeSMA = last24.reduce((acc, k) => acc + getAvgTradeSize(k), 0) / last24.length;
      
      // Whale Signal: Current Avg Size > 2x Normal
      if (currentAvgTradeSize > avgTradeSizeSMA * 2) {
           const flow = getKlineFlow(currentSpotK);
           const isBuying = flow > 0;
           
           // Context: Is price dropping while Whales are buying big chunks? (Iceberg)
           const open = parseFloat(currentSpotK[1]);
           const close = parseFloat(currentSpotK[4]);
           const isRedCandle = close < open;

           if (isBuying && isRedCandle) {
                signals.push({
                  id: generateId('WHALE', 'ACCUM'),
                  timestamp: currentTimeStr,
                  unixtime: nowUnix,
                  title: '巨鲸隐蔽吸筹 (Whale Accumulation)',
                  message: `现货平均单笔成交额激增至平时 ${(currentAvgTradeSize/avgTradeSizeSMA).toFixed(1)} 倍，且价格下跌。典型的大户挂单吸筹(Iceberg)。`,
                  type: 'SPOT',
                  severity: SignalSeverity.BULLISH,
                  score: 5,
                  tags: ['巨鲸', '吸筹'],
                  price: currentPrice
               });
           } else if (isBuying) {
               signals.push({
                  id: generateId('WHALE', 'BUY'),
                  timestamp: currentTimeStr,
                  unixtime: nowUnix,
                  title: '大户扫货 (Aggressive Buying)',
                  message: `现货出现大额买单，平均单笔成交额激增。主力正在抢筹。`,
                  type: 'SPOT',
                  severity: SignalSeverity.BULLISH,
                  score: 4,
                  tags: ['大户', '扫货'],
                  price: currentPrice
               });
           }
      }
  }

  // =========================================================
  // 2. MTF CONFLUENCE (多周期共振)
  // Logic: 4H Trend is UP + 1H Entry is UP
  // =========================================================
  const futures4hData = futuresData.find(r => r.interval === '4h');
  const futures1hData = futuresData.find(r => r.interval === '1h');
  
  if (futures4hData && futures1hData) {
      // Trend Following Long
      if (futures4hData.netInflow > 30000000 && futures1hData.netInflow > 10000000 && rsi < 70) {
           signals.push({
              id: generateId('MTF', 'LONG'),
              timestamp: currentTimeStr,
              unixtime: nowUnix,
              title: '多周期共振 (顺势)',
              message: `4小时资金流向(${formatLargeNumber(futures4hData.netInflow)})与1小时同步看涨。大趋势向上，小周期入场。`,
              type: 'TECHNICAL',
              severity: SignalSeverity.BULLISH,
              score: 5,
              tags: ['共振', '顺势'],
              price: currentPrice
           });
      }
      // Trend Following Short
      else if (futures4hData.netInflow < -30000000 && futures1hData.netInflow < -10000000 && rsi > 30) {
          signals.push({
              id: generateId('MTF', 'SHORT'),
              timestamp: currentTimeStr,
              unixtime: nowUnix,
              title: '多周期共振 (顺势下跌)',
              message: `4小时与1小时资金同步大幅流出。空头趋势确立。`,
              type: 'TECHNICAL',
              severity: SignalSeverity.BEARISH,
              score: 5,
              tags: ['共振', '顺势'],
              price: currentPrice
           });
      }
  }

  // =========================================================
  // 3. SUPPORT DEFENSE (关键位护盘)
  // Logic: Price near 24H Low + Net Inflow Spike
  // =========================================================
  if (klines1h.length > 24) {
      const last24h = klines1h.slice(-24);
      const lowestLow = Math.min(...last24h.map(k => parseFloat(k[3])));
      
      // Price is within 0.8% of 24h Low
      if ((currentPrice - lowestLow) / lowestLow < 0.008 && currentPrice >= lowestLow) {
           const currentFlow = getKlineFlow(klines1h[klines1h.length - 1]);
           if (currentFlow > 15000000) {
               signals.push({
                  id: generateId('SUP', 'DEFENSE'),
                  timestamp: currentTimeStr,
                  unixtime: nowUnix,
                  title: '关键位强力护盘',
                  message: `价格触及24小时低点($${lowestLow.toFixed(0)})附近，出现 ${formatLargeNumber(currentFlow)} 资金承接。多头正在防守。`,
                  type: 'TECHNICAL',
                  severity: SignalSeverity.BULLISH,
                  score: 5,
                  tags: ['护盘', '支撑'],
                  price: currentPrice
               });
           }
      }
  }

  // =========================================================
  // 4. DIVERGENCE ANALYSIS (量价背离)
  // =========================================================
  if (klines1h.length >= 10) {
      const recent5 = klines1h.slice(-5);
      const prev5 = klines1h.slice(-10, -5);
      const recentPriceLow = Math.min(...recent5.map(k => parseFloat(k[3])));
      const prevPriceLow = Math.min(...prev5.map(k => parseFloat(k[3])));
      const recentPriceHigh = Math.max(...recent5.map(k => parseFloat(k[2])));
      const prevPriceHigh = Math.max(...prev5.map(k => parseFloat(k[2])));
      const recentNetFlow = recent5.reduce((acc, k) => acc + getKlineFlow(k), 0);
      const prevNetFlow = prev5.reduce((acc, k) => acc + getKlineFlow(k), 0);

      if (recentPriceLow < prevPriceLow * 0.998 && recentNetFlow > 0 && recentNetFlow > prevNetFlow + 10000000) {
          signals.push({
              id: generateId('DIV', 'BULL'),
              timestamp: currentTimeStr,
              unixtime: nowUnix,
              title: '量价底背离 (Bullish Divergence)',
              message: `价格创近10小时新低，但最近5小时资金净流入 ${formatLargeNumber(recentNetFlow)}。主力在“越跌越买”。`,
              type: 'TECHNICAL',
              severity: SignalSeverity.BULLISH,
              score: 5,
              tags: ['背离', '反转'],
              price: currentPrice
          });
      }
      if (recentPriceHigh > prevPriceHigh * 1.002 && recentNetFlow < 0) {
          signals.push({
              id: generateId('DIV', 'BEAR'),
              timestamp: currentTimeStr,
              unixtime: nowUnix,
              title: '量价顶背离 (Bearish Divergence)',
              message: `价格创近10小时新高，但最近5小时资金净流出 ${formatLargeNumber(Math.abs(recentNetFlow))}。主力出货。`,
              type: 'TECHNICAL',
              severity: SignalSeverity.BEARISH,
              score: 5,
              tags: ['背离', '诱多'],
              price: currentPrice
          });
      }
  }

  // =========================================================
  // 5. FLOW ACCELERATION & SQUEEZE
  // =========================================================
  if (klines1h.length >= 2) {
      const currentK = klines1h[klines1h.length - 1];
      const prevK = klines1h[klines1h.length - 2];
      const currentFlow = getKlineFlow(currentK);
      const prevFlow = getKlineFlow(prevK);
      if (currentFlow > 10000000 && prevFlow > 0 && currentFlow > prevFlow * 2.5) {
          signals.push({
              id: generateId('ACC', 'UP'),
              timestamp: currentTimeStr,
              unixtime: nowUnix,
              title: '资金加速进场 (Ignition)',
              message: `本小时净流入 $${formatLargeNumber(currentFlow)}，是上小时的 ${Math.floor(currentFlow/prevFlow)} 倍！`,
              type: 'SPOT',
              severity: SignalSeverity.BULLISH,
              score: 4,
              tags: ['加速', '爆发'],
              price: currentPrice
          });
      }
  }

  // Volatility Squeeze
  if (klines1h.length >= 20) {
      const closes = klines1h.slice(-20).map(k => parseFloat(k[4]));
      const stdDev = calculateStdDev(closes);
      const mean = closes.reduce((a, b) => a + b, 0) / closes.length;
      const volatility = stdDev / mean;
      const last3Flow = klines1h.slice(-3).reduce((acc, k) => acc + getKlineFlow(k), 0);

      if (volatility < 0.004 && last3Flow > 30000000) {
           signals.push({
              id: generateId('SQZ', 'BULL'),
              timestamp: currentTimeStr,
              unixtime: nowUnix,
              title: '变盘前兆：极度缩量+吸筹',
              message: `波动率极低(${(volatility*100).toFixed(2)}%)，且过去3小时资金净买入 ${formatLargeNumber(last3Flow)}。`,
              type: 'TECHNICAL',
              severity: SignalSeverity.BULLISH,
              score: 5,
              tags: ['变盘', '蓄力'],
              price: currentPrice
           });
      }
  }

  // =========================================================
  // 6. SPOT & FUTURES RESONANCE & LIQUIDATIONS (Standard)
  // =========================================================
  const spot1hData = spotData.find(r => r.timeLabel === '1小时');
  if (spot1hData && futures1hData) {
      const spotFlow = spot1hData.netInflow;
      const futuresFlow = futures1hData.netInflow;
      const THRESHOLD = 20000000; 

      if (spotFlow > THRESHOLD && futuresFlow > THRESHOLD) {
          signals.push({
              id: generateId('RES', 'BULL'),
              timestamp: currentTimeStr,
              unixtime: nowUnix,
              title: '期现双重共振 (看涨)',
              message: `现货流入 ${formatLargeNumber(spotFlow)} + 合约流入 ${formatLargeNumber(futuresFlow)}。合力做多。`,
              type: 'TECHNICAL',
              severity: SignalSeverity.BULLISH,
              score: 5,
              tags: ['共振', '大趋势'],
              price: currentPrice
          });
      }
  }

  // Liquidation Analysis
  if (recentLiquidations.length > 0) {
      const oneMinAgo = Date.now() - 60000;
      const recentLiqs = recentLiquidations.filter(l => l.time > oneMinAgo);
      const longLiqVol = recentLiqs.filter(l => l.side === 'SELL').reduce((acc, l) => acc + (l.qty * l.price), 0);
      const shortLiqVol = recentLiqs.filter(l => l.side === 'BUY').reduce((acc, l) => acc + (l.qty * l.price), 0);

      if (longLiqVol > 3000000) {
          let score = 4;
          if (rsi < 35) score = 5;
          signals.push({
            id: generateId('LIQ', 'LONG_BOTTOM'),
            timestamp: currentTimeStr,
            unixtime: nowUnix,
            title: score === 5 ? '多头大额爆仓 (阶段见底)' : '多头连环爆仓',
            message: `1分钟内爆仓 $${formatLargeNumber(longLiqVol)}。${score === 5 ? '配合RSI超卖，反转概率大。' : '抛压沉重。'}`,
            type: 'LIQUIDATION',
            severity: score === 5 ? SignalSeverity.BULLISH : SignalSeverity.NEUTRAL, 
            score,
            tags: ['爆仓'],
            price: currentPrice
         });
      }
      if (shortLiqVol > 3000000) {
          signals.push({
             id: generateId('LIQ', 'SHORT'),
             timestamp: currentTimeStr,
             unixtime: nowUnix,
             title: '空头大额爆仓 (上涨燃料)',
             message: `1分钟内空头爆仓 $${formatLargeNumber(shortLiqVol)}。`,
             type: 'LIQUIDATION',
             severity: SignalSeverity.BULLISH,
             score: 4,
             tags: ['爆仓', '轧空'],
             price: currentPrice
          });
      }
  }

  // Order Book Walls
  if (orderBook) {
    const { bids } = orderBook;
    const avgBidVol = bids.reduce((acc, curr) => acc + curr.qty, 0) / bids.length;
    const buyWall = bids.find(b => b.qty > avgBidVol * 5); 
    if (buyWall && (currentPrice - buyWall.price) / currentPrice < 0.015) {
        const wallVal = buyWall.qty * buyWall.price;
        if (wallVal > 10000000) {
             signals.push({
                id: generateId('DEPTH', 'BUY'),
                timestamp: currentTimeStr,
                unixtime: nowUnix,
                title: '巨额买单墙 (强支撑)',
                message: `主力在 $${buyWall.price.toLocaleString()} 挂出 ${formatLargeNumber(wallVal)} 接货。`,
                type: 'DEPTH',
                severity: SignalSeverity.BULLISH,
                score: 3,
                tags: ['挂单墙'],
                price: currentPrice
             });
        }
    }
  }

  return signals.sort((a, b) => b.score - a.score);
};
