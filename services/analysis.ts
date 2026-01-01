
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

const calculateEMA = (values: number[], period: number): number => {
    if (values.length < period) return values[values.length - 1];
    const k = 2 / (period + 1);
    let ema = values[0];
    for (let i = 1; i < values.length; i++) {
        ema = values[i] * k + ema * (1 - k);
    }
    return ema;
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

// Calculate Anchored VWAP (e.g., Monthly)
const calculateAnchoredVWAP = (klines: KlineData[], anchorTimestamp: number): number | null => {
    let cumVol = 0;
    let cumVolPrice = 0;
    let foundStart = false;

    for (const k of klines) {
        if (k[0] >= anchorTimestamp) {
            foundStart = true;
            const high = parseFloat(k[2]);
            const low = parseFloat(k[3]);
            const close = parseFloat(k[4]);
            const vol = parseFloat(k[7]); // Quote volume
            const typicalPrice = (high + low + close) / 3;
            
            cumVol += vol;
            cumVolPrice += (typicalPrice * vol);
        }
    }

    return foundStart && cumVol > 0 ? cumVolPrice / cumVol : null;
}

const generateId = (prefix: string, label: string) => `${prefix}-${label}-${new Date().getMinutes()}`;

/**
 * Smart Money Analysis Engine V6 (Institutional Swing Edition)
 * Includes:
 * 1. Monthly VWAP (Institutional Cost Basis)
 * 2. 30-Day Structural Levels (Support/Resistance)
 * 3. Swing Trend Analysis (Daily EMA Crosses)
 * 4. Cumulative Flow Accumulation (Multi-day)
 * 5. Funding Rate Overheating Check
 */
export const analyzeMarket = (
  spotData: FlowDataRow[],
  futuresData: FlowDataRow[],
  ticker: TickerData | null,
  advancedData: AdvancedMarketData | null,
  orderBook: OrderBookData | null,
  recentFuturesKlines: Record<string, KlineData[]>,
  recentSpotKlines: Record<string, KlineData[]>,
  recentLiquidations: LiquidationEvent[]
): AnalysisSignal[] => {
  const signals: AnalysisSignal[] = [];

  if (!ticker) return [];

  const currentTimeStr = new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
  const nowUnix = Math.floor(Date.now() / 1000);
  const currentPrice = ticker.price;
  
  // Data Sources
  const klines1h = recentFuturesKlines['1h'] || []; 
  const spot1h = recentSpotKlines['1h'] || [];
  const spotDaily = recentSpotKlines['1d'] || []; // Crucial for Swing
  const futuresDaily = recentFuturesKlines['1d'] || [];

  // Basic Techs
  let rsi = 50;
  if (klines1h.length > 20) {
      const closes = klines1h.map(k => parseFloat(k[4]));
      rsi = calculateRSI(closes);
  }

  // =========================================================
  // 1. INSTITUTIONAL COST BASIS (月度 VWAP)
  // Logic: Calculate VWAP from the 1st day of current month
  // =========================================================
  if (spotDaily.length > 0) {
      const now = new Date();
      const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
      const mVWAP = calculateAnchoredVWAP(spotDaily, startOfMonth);

      if (mVWAP) {
          // Price Reclaimed Monthly VWAP (Bullish)
          const prevDay = spotDaily[spotDaily.length - 2];
          if (prevDay && parseFloat(prevDay[4]) < mVWAP && currentPrice > mVWAP && currentPrice > parseFloat(prevDay[2])) {
               signals.push({
                  id: generateId('SWING', 'MVWAP_RECLAIM'),
                  timestamp: currentTimeStr,
                  unixtime: nowUnix,
                  title: '突破月度机构成本线 (MVWAP)',
                  message: `价格强势站上本月成交量加权均价($${mVWAP.toFixed(0)})。这通常意味着机构本月转为浮盈状态，可能开启波段拉升。`,
                  type: 'SWING',
                  severity: SignalSeverity.BULLISH,
                  score: 5,
                  tags: ['机构', '成本线'],
                  price: currentPrice
               });
          }
          
          // Price Lost Monthly VWAP (Bearish)
          if (prevDay && parseFloat(prevDay[4]) > mVWAP && currentPrice < mVWAP) {
              signals.push({
                  id: generateId('SWING', 'MVWAP_LOST'),
                  timestamp: currentTimeStr,
                  unixtime: nowUnix,
                  title: '跌破月度机构成本线',
                  message: `价格跌破本月VWAP($${mVWAP.toFixed(0)})。机构资金转为浮亏，可能引发进一步抛压。`,
                  type: 'SWING',
                  severity: SignalSeverity.BEARISH,
                  score: 4,
                  tags: ['机构', '风险'],
                  price: currentPrice
               });
          }
      }
  }

  // =========================================================
  // 2. STRUCTURAL LEVELS (30日高低点)
  // Logic: Find Highest High and Lowest Low of last 30 days
  // =========================================================
  if (spotDaily.length >= 30) {
      const last30 = spotDaily.slice(-30);
      const highestHigh = Math.max(...last30.map(k => parseFloat(k[2])));
      const lowestLow = Math.min(...last30.map(k => parseFloat(k[3])));

      // Testing Resistance
      if ((highestHigh - currentPrice) / currentPrice < 0.01 && currentPrice < highestHigh) {
           signals.push({
              id: generateId('SWING', 'TEST_RES'),
              timestamp: currentTimeStr,
              unixtime: nowUnix,
              title: '测试月线阻力位',
              message: `价格逼近近30天最高点 $${highestHigh.toFixed(0)}。关注能否放量突破，突破即打开波段上涨空间。`,
              type: 'SWING',
              severity: SignalSeverity.NEUTRAL,
              score: 3,
              tags: ['结构', '阻力'],
              price: currentPrice
           });
      }

      // Breakout Resistance
      if (currentPrice > highestHigh) {
          signals.push({
              id: generateId('SWING', 'BREAK_RES'),
              timestamp: currentTimeStr,
              unixtime: nowUnix,
              title: '突破月线新高',
              message: `价格创下近30天新高，波段上升空间打开。顺势做多信号。`,
              type: 'SWING',
              severity: SignalSeverity.BULLISH,
              score: 5,
              tags: ['突破', '新高'],
              price: currentPrice
           });
      }

      // Testing Support
      if ((currentPrice - lowestLow) / lowestLow < 0.01 && currentPrice > lowestLow) {
           signals.push({
              id: generateId('SWING', 'TEST_SUP'),
              timestamp: currentTimeStr,
              unixtime: nowUnix,
              title: '回踩月线支撑位',
              message: `价格回踩近30天最低点 $${lowestLow.toFixed(0)}。若不破则是盈亏比极佳的波段买点。`,
              type: 'SWING',
              severity: SignalSeverity.BULLISH,
              score: 4,
              tags: ['结构', '支撑'],
              price: currentPrice
           });
      }
  }

  // =========================================================
  // 3. SWING TREND ANALYSIS (日线 EMA)
  // =========================================================
  if (futuresDaily.length >= 60) {
      const closes = futuresDaily.map(k => parseFloat(k[4]));
      const ema20 = calculateEMA(closes, 20);
      const ema50 = calculateEMA(closes, 50);
      const prevCloses = closes.slice(0, closes.length - 1);
      const prevEma20 = calculateEMA(prevCloses, 20);
      const prevEma50 = calculateEMA(prevCloses, 50);

      if (prevEma20 <= prevEma50 && ema20 > ema50) {
           signals.push({
              id: generateId('SWING', 'GOLDEN_CROSS'),
              timestamp: currentTimeStr,
              unixtime: nowUnix,
              title: '日线金叉 (趋势启动)',
              message: `日线级别 EMA20 上穿 EMA50。这是一个经典的波段上涨启动信号。`,
              type: 'SWING',
              severity: SignalSeverity.BULLISH,
              score: 5,
              tags: ['趋势', '日线'],
              price: currentPrice
           });
      }

      if (ema20 > ema50 && currentPrice > ema20 && (currentPrice - ema20) / ema20 < 0.02) {
           signals.push({
              id: generateId('SWING', 'EMA20_SUPPORT'),
              timestamp: currentTimeStr,
              unixtime: nowUnix,
              title: '日线趋势回调到位',
              message: `大趋势向上，价格回踩 EMA20 支撑。波段交易的最佳加仓点。`,
              type: 'SWING',
              severity: SignalSeverity.BULLISH,
              score: 4,
              tags: ['趋势', '回踩'],
              price: currentPrice
           });
      }
  }

  // =========================================================
  // 4. CUMULATIVE FLOW (7天吸筹)
  // =========================================================
  if (spotDaily.length >= 7) {
      const last7Days = spotDaily.slice(-7);
      const cumulativeFlow = last7Days.reduce((acc, k) => acc + getKlineFlow(k), 0);
      const priceStart = parseFloat(last7Days[0][1]);
      const priceEnd = parseFloat(last7Days[6][4]);
      const priceChange = (priceEnd - priceStart) / priceStart;

      if (cumulativeFlow > 100000000 && Math.abs(priceChange) < 0.05) {
           signals.push({
              id: generateId('SWING', 'ACCUMULATION_7D'),
              timestamp: currentTimeStr,
              unixtime: nowUnix,
              title: '波段主力吸筹 (7天)',
              message: `过去7天现货资金净流入达 ${formatLargeNumber(cumulativeFlow)}，但价格波动极小。资金在持续囤积，蓄势待发。`,
              type: 'SWING',
              severity: SignalSeverity.BULLISH,
              score: 5,
              tags: ['波段', '吸筹'],
              price: currentPrice
           });
      }
  }

  // =========================================================
  // 5. FUNDING RATE CHECK
  // =========================================================
  if (advancedData) {
      const fr = advancedData.fundingRate;
      if (fr > 0.05) {
          signals.push({
              id: generateId('SWING', 'HIGH_FR'),
              timestamp: currentTimeStr,
              unixtime: nowUnix,
              title: '费率过热风险',
              message: `资金费率高达 ${(fr * 100).toFixed(4)}%。多头极度拥挤，谨防大回调清洗。`,
              type: 'SWING',
              severity: SignalSeverity.BEARISH,
              score: 4,
              tags: ['风险', '费率'],
              price: currentPrice
          });
      }
      if (fr < -0.005) {
          signals.push({
              id: generateId('SWING', 'NEG_FR'),
              timestamp: currentTimeStr,
              unixtime: nowUnix,
              title: '负费率抄底机会',
              message: `资金费率低至 ${(fr * 100).toFixed(4)}%。市场极度看空，是波段反向做多的良机。`,
              type: 'SWING',
              severity: SignalSeverity.BULLISH,
              score: 4,
              tags: ['机会', '费率'],
              price: currentPrice
          });
      }
  }

  // =========================================================
  // 6. VOLATILITY COMPRESSION (VCP)
  // =========================================================
  if (spotDaily.length >= 20) {
      const closes = spotDaily.slice(-20).map(k => parseFloat(k[4]));
      const stdDev = calculateStdDev(closes);
      const mean = closes.reduce((a, b) => a + b, 0) / closes.length;
      const volatility = stdDev / mean;

      if (volatility < 0.02) {
          const recentFlow = spotDaily.slice(-3).reduce((acc, k) => acc + getKlineFlow(k), 0);
          if (recentFlow > 50000000) {
               signals.push({
                  id: generateId('SWING', 'VCP_BULL'),
                  timestamp: currentTimeStr,
                  unixtime: nowUnix,
                  title: '日线极度缩量 (变盘前夕)',
                  message: `日线波动率降至冰点(${(volatility*100).toFixed(2)}%)，且近期资金流入。大级别行情即将爆发。`,
                  type: 'SWING',
                  severity: SignalSeverity.BULLISH,
                  score: 5,
                  tags: ['变盘', '日线'],
                  price: currentPrice
              });
          }
      }
  }

  // --- Short-term Signals (Retained) ---
  
  // Whale Accumulation
  if (spot1h.length >= 24) {
      const currentSpotK = spot1h[spot1h.length - 1];
      const currentAvgTradeSize = getAvgTradeSize(currentSpotK);
      const last24 = spot1h.slice(-25, -1);
      const avgTradeSizeSMA = last24.reduce((acc, k) => acc + getAvgTradeSize(k), 0) / last24.length;
      
      if (currentAvgTradeSize > avgTradeSizeSMA * 2.5) {
           const flow = getKlineFlow(currentSpotK);
           if (flow > 0 && parseFloat(currentSpotK[4]) < parseFloat(currentSpotK[1])) {
                signals.push({
                  id: generateId('WHALE', 'ACCUM'),
                  timestamp: currentTimeStr,
                  unixtime: nowUnix,
                  title: '巨鲸隐蔽吸筹 (Iceberg)',
                  message: `现货出现异常大单买入，但价格被压制。这是优良的波段建仓信号。`,
                  type: 'SPOT',
                  severity: SignalSeverity.BULLISH,
                  score: 5,
                  tags: ['巨鲸', '吸筹'],
                  price: currentPrice
               });
           }
      }
  }

  // MTF Confluence
  const futures4hData = futuresData.find(r => r.interval === '4h');
  const futures1hData = futuresData.find(r => r.interval === '1h');
  if (futures4hData && futures1hData) {
      if (futures4hData.netInflow > 50000000 && futures1hData.netInflow > 20000000) {
           signals.push({
              id: generateId('MTF', 'LONG'),
              timestamp: currentTimeStr,
              unixtime: nowUnix,
              title: '多周期资金共振',
              message: `4小时与1小时资金同步大幅流入。波段上涨动能充足。`,
              type: 'TECHNICAL',
              severity: SignalSeverity.BULLISH,
              score: 5,
              tags: ['共振', '顺势'],
              price: currentPrice
           });
      }
  }
  
  // Support Defense
  if (klines1h.length > 24) {
      const last24h = klines1h.slice(-24);
      const lowestLow = Math.min(...last24h.map(k => parseFloat(k[3])));
      if ((currentPrice - lowestLow) / lowestLow < 0.005 && currentPrice >= lowestLow) {
           const currentFlow = getKlineFlow(klines1h[klines1h.length - 1]);
           if (currentFlow > 20000000) {
               signals.push({
                  id: generateId('SUP', 'DEFENSE'),
                  timestamp: currentTimeStr,
                  unixtime: nowUnix,
                  title: '关键支撑位护盘',
                  message: `价格触及短期低点，出现大量资金承接。可尝试波段建仓。`,
                  type: 'TECHNICAL',
                  severity: SignalSeverity.BULLISH,
                  score: 4,
                  tags: ['护盘', '支撑'],
                  price: currentPrice
               });
           }
      }
  }

  return signals.sort((a, b) => b.score - a.score);
};
