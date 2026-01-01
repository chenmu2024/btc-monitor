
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

const generateId = (prefix: string, label: string) => `${prefix}-${label}-${new Date().getMinutes()}`;

/**
 * Smart Money Analysis Engine V5 (Swing Trading Edition)
 * Includes:
 * 1. Swing Trend Analysis (Daily EMA Crosses)
 * 2. Cumulative Flow Accumulation (Multi-day)
 * 3. Funding Rate Overheating Check
 * 4. Volatility Compression (Daily)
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
  // 1. SWING TREND ANALYSIS (波段趋势)
  // Logic: EMA20 vs EMA50 on Daily Chart
  // =========================================================
  if (futuresDaily.length >= 60) {
      const closes = futuresDaily.map(k => parseFloat(k[4]));
      const ema20 = calculateEMA(closes, 20);
      const ema50 = calculateEMA(closes, 50);
      const prevCloses = closes.slice(0, closes.length - 1);
      const prevEma20 = calculateEMA(prevCloses, 20);
      const prevEma50 = calculateEMA(prevCloses, 50);

      // Golden Cross Condition (Trend Start)
      if (prevEma20 <= prevEma50 && ema20 > ema50) {
           signals.push({
              id: generateId('SWING', 'GOLDEN_CROSS'),
              timestamp: currentTimeStr,
              unixtime: nowUnix,
              title: '日线金叉 (趋势启动)',
              message: `日线级别 EMA20 上穿 EMA50。这是一个经典的波段上涨启动信号，趋势大概率转多。`,
              type: 'SWING',
              severity: SignalSeverity.BULLISH,
              score: 5,
              tags: ['趋势', '日线'],
              price: currentPrice
           });
      }

      // Strong Bullish Trend Alignment
      if (ema20 > ema50 && currentPrice > ema20) {
           // No alert needed for "Just Holding", but if price pulls back to EMA20, it's a buy
           if ((currentPrice - ema20) / ema20 < 0.02) {
               signals.push({
                  id: generateId('SWING', 'EMA20_SUPPORT'),
                  timestamp: currentTimeStr,
                  unixtime: nowUnix,
                  title: '日线趋势回调到位',
                  message: `大趋势向上(EMA20>50)，价格回踩EMA20支撑。这是波段交易的最佳加仓点。`,
                  type: 'SWING',
                  severity: SignalSeverity.BULLISH,
                  score: 4,
                  tags: ['趋势', '回踩'],
                  price: currentPrice
               });
           }
      }
  }

  // =========================================================
  // 2. CUMULATIVE FLOW ACCUMULATION (累计吸筹)
  // Logic: Calculate Net Flow over last 7 days
  // =========================================================
  if (spotDaily.length >= 7) {
      const last7Days = spotDaily.slice(-7);
      const cumulativeFlow = last7Days.reduce((acc, k) => acc + getKlineFlow(k), 0);
      
      const priceStart = parseFloat(last7Days[0][1]);
      const priceEnd = parseFloat(last7Days[6][4]);
      const priceChange = (priceEnd - priceStart) / priceStart;

      // Accumulation: High Inflow (>100M) but price flat/down (<5%)
      if (cumulativeFlow > 100000000 && priceChange < 0.05) {
           signals.push({
              id: generateId('SWING', 'ACCUMULATION_7D'),
              timestamp: currentTimeStr,
              unixtime: nowUnix,
              title: '波段主力吸筹 (7天)',
              message: `过去7天现货资金净流入达 ${formatLargeNumber(cumulativeFlow)}，但价格仅变动 ${(priceChange*100).toFixed(1)}%。资金在持续囤积，蓄势待发。`,
              type: 'SWING',
              severity: SignalSeverity.BULLISH,
              score: 5,
              tags: ['波段', '吸筹'],
              price: currentPrice
           });
      }
  }

  // =========================================================
  // 3. FUNDING RATE / SENTIMENT (费率/情绪)
  // Logic: Funding Rate Check
  // =========================================================
  if (advancedData) {
      const fr = advancedData.fundingRate;
      
      // Extremely High Funding (> 0.05%) -> Market Overheated
      if (fr > 0.05) {
          signals.push({
              id: generateId('SWING', 'HIGH_FR'),
              timestamp: currentTimeStr,
              unixtime: nowUnix,
              title: '费率过热风险',
              message: `资金费率高达 ${(fr * 100).toFixed(4)}% (年化 ${(fr * 3 * 365).toFixed(0)}%)。多头极度拥挤，波段持仓成本过高，谨防大回调清洗。`,
              type: 'SWING',
              severity: SignalSeverity.BEARISH,
              score: 4,
              tags: ['风险', '费率'],
              price: currentPrice
          });
      }
      
      // Negative Funding -> Bearish Sentiment Extreme (Good for contrarian Long)
      if (fr < -0.005) {
          signals.push({
              id: generateId('SWING', 'NEG_FR'),
              timestamp: currentTimeStr,
              unixtime: nowUnix,
              title: '负费率抄底机会',
              message: `资金费率低至 ${(fr * 100).toFixed(4)}%。市场极度看空，空头在通过费率补贴多头，是波段反向做多的良机。`,
              type: 'SWING',
              severity: SignalSeverity.BULLISH,
              score: 4,
              tags: ['机会', '费率'],
              price: currentPrice
          });
      }
  }

  // =========================================================
  // 4. VOLATILITY COMPRESSION (日线盘整)
  // Logic: Daily Bollinger Bandwidth or simple StdDev
  // =========================================================
  if (spotDaily.length >= 20) {
      const closes = spotDaily.slice(-20).map(k => parseFloat(k[4]));
      const stdDev = calculateStdDev(closes);
      const mean = closes.reduce((a, b) => a + b, 0) / closes.length;
      const volatility = stdDev / mean;

      // Low Volatility on Daily (< 2%)
      if (volatility < 0.02) {
          // Check recent flow to see direction
          const recentFlow = spotDaily.slice(-3).reduce((acc, k) => acc + getKlineFlow(k), 0);
          
          if (recentFlow > 50000000) {
               signals.push({
                  id: generateId('SWING', 'VCP_BULL'),
                  timestamp: currentTimeStr,
                  unixtime: nowUnix,
                  title: '日线极度缩量 (变盘前夕)',
                  message: `日线波动率降至冰点(${(volatility*100).toFixed(2)}%)，且近期资金在流入。大级别行情即将爆发(向上概率大)。`,
                  type: 'SWING',
                  severity: SignalSeverity.BULLISH,
                  score: 5,
                  tags: ['变盘', '日线'],
                  price: currentPrice
              });
          }
      }
  }

  // --- Retaining Existing Short-term Logics (Whale, MTF, etc) but filter for High Quality ---
  
  // Whale Accumulation (Short term but valid for entry)
  if (spot1h.length >= 24) {
      const currentSpotK = spot1h[spot1h.length - 1];
      const currentAvgTradeSize = getAvgTradeSize(currentSpotK);
      const last24 = spot1h.slice(-25, -1);
      const avgTradeSizeSMA = last24.reduce((acc, k) => acc + getAvgTradeSize(k), 0) / last24.length;
      
      if (currentAvgTradeSize > avgTradeSizeSMA * 2.5) { // Increased threshold for swing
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

  // MTF Confluence (Still very useful for entry timing)
  const futures4hData = futuresData.find(r => r.interval === '4h');
  const futures1hData = futuresData.find(r => r.interval === '1h');
  if (futures4hData && futures1hData) {
      if (futures4hData.netInflow > 50000000 && futures1hData.netInflow > 20000000) { // Higher threshold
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
  
  // Support Defense (Key Levels are valid for swing)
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
                  message: `价格触及短期低点，出现大量资金承接。可尝试波段建仓，止损设于前低之下。`,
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
