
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

const generateId = (prefix: string, label: string) => `${prefix}-${label}-${new Date().getHours()}`; // ID updates hourly for trend signals

/**
 * Smart Money Analysis Engine V8 (Swing Trader Edition)
 * Focus: 4H/1D Trends, Key Level Tests, Macro Health Checks. Removed 5m/15m noise.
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
  const klines4h = recentFuturesKlines['4h'] || [];
  const futuresDaily = recentFuturesKlines['1d'] || [];
  const spotDaily = recentSpotKlines['1d'] || [];

  // Basic Techs (RSI) - 4H is key for swing
  let rsi4h = 50;
  if (klines4h.length > 14) {
      const closes = klines4h.map(k => parseFloat(k[4]));
      rsi4h = calculateRSI(closes);
  }

  // EMA Calcs
  let ema20Daily = 0;
  let ema50Daily = 0;
  let trendDaily = 'NEUTRAL';
  
  if (futuresDaily.length >= 50) {
      const closes = futuresDaily.map(k => parseFloat(k[4]));
      ema20Daily = calculateEMA(closes, 20);
      ema50Daily = calculateEMA(closes, 50);
      trendDaily = ema20Daily > ema50Daily ? 'UP' : 'DOWN';
  }

  let ema20_4h = 0;
  if (klines4h.length >= 20) {
      const closes = klines4h.map(k => parseFloat(k[4]));
      ema20_4h = calculateEMA(closes, 20);
  }

  // =========================================================
  // 1. SWING OPPORTUNITIES (4H Pullbacks) - The "Add Position" Signal
  // =========================================================
  
  // Scenario: Bull Trend Pullback
  // Daily Trend is UP, and Price pulls back to 4H EMA20
  if (trendDaily === 'UP' && ema20_4h > 0) {
      // Price is close to EMA20 (within 0.8%) but above it or slightly below
      const dist = (currentPrice - ema20_4h) / currentPrice;
      if (Math.abs(dist) < 0.008) {
           signals.push({
               id: generateId('SWING', '4H_PULLBACK_BUY'),
               timestamp: currentTimeStr,
               unixtime: nowUnix,
               title: '4小时趋势回踩 (加仓机会)',
               message: `日线趋势向上，价格回踩 4H EMA20 ($${ema20_4h.toFixed(0)})。这是波段交易中经典的顺势低吸位置。`,
               type: 'SWING',
               severity: SignalSeverity.BULLISH,
               score: 5,
               tags: ['波段', '顺势', '回踩'],
               price: currentPrice
           });
      }
  }

  // Scenario: Bear Trend Rejection
  if (trendDaily === 'DOWN' && ema20_4h > 0) {
      const dist = (currentPrice - ema20_4h) / currentPrice;
      if (Math.abs(dist) < 0.008) {
           signals.push({
               id: generateId('SWING', '4H_RESISTANCE_SELL'),
               timestamp: currentTimeStr,
               unixtime: nowUnix,
               title: '4小时趋势受阻 (做空机会)',
               message: `日线趋势向下，价格反抽测试 4H EMA20 ($${ema20_4h.toFixed(0)}) 受阻。顺势做空关注点。`,
               type: 'SWING',
               severity: SignalSeverity.BEARISH,
               score: 5,
               tags: ['波段', '顺势', '阻力'],
               price: currentPrice
           });
      }
  }

  // =========================================================
  // 2. INSTITUTIONAL COST BASIS (月度 VWAP)
  // =========================================================
  if (spotDaily.length > 0) {
      const now = new Date();
      const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
      const mVWAP = calculateAnchoredVWAP(spotDaily, startOfMonth);

      if (mVWAP) {
          const prevDay = spotDaily[spotDaily.length - 2];
          // Check for reclaim happening TODAY
          if (prevDay && parseFloat(prevDay[4]) < mVWAP && currentPrice > mVWAP) {
               signals.push({
                  id: generateId('SWING', 'MVWAP_RECLAIM'),
                  timestamp: currentTimeStr,
                  unixtime: nowUnix,
                  title: '收复月度机构成本线 (MVWAP)',
                  message: `价格重新站上本月 VWAP ($${mVWAP.toFixed(0)})。机构资金本月整体转盈，多头重掌主导权。`,
                  type: 'SWING',
                  severity: SignalSeverity.BULLISH,
                  score: 5,
                  tags: ['机构', '成本线'],
                  price: currentPrice
               });
          }
      }
  }

  // =========================================================
  // 3. KEY STRUCTURE BREAKS (30 Day High/Low)
  // =========================================================
  if (spotDaily.length >= 30) {
      const last30 = spotDaily.slice(-30);
      const highestHigh = Math.max(...last30.map(k => parseFloat(k[2])));
      const lowestLow = Math.min(...last30.map(k => parseFloat(k[3])));

      if (currentPrice > highestHigh) {
          signals.push({
              id: generateId('SWING', 'BREAK_30D_HIGH'),
              timestamp: currentTimeStr,
              unixtime: nowUnix,
              title: '突破月线新高',
              message: `价格创下近30天新高 ($${highestHigh.toFixed(0)})。震荡区间已被突破，波段上升空间打开。`,
              type: 'SWING',
              severity: SignalSeverity.BULLISH,
              score: 5,
              tags: ['突破', '新高'],
              price: currentPrice
           });
      }

      if (currentPrice < lowestLow) {
           signals.push({
              id: generateId('SWING', 'BREAK_30D_LOW'),
              timestamp: currentTimeStr,
              unixtime: nowUnix,
              title: '跌破月线新低',
              message: `价格跌破近30天最低点 ($${lowestLow.toFixed(0)})。支撑失效，下方空间可能打开。`,
              type: 'SWING',
              severity: SignalSeverity.BEARISH,
              score: 5,
              tags: ['破位', '新低'],
              price: currentPrice
           });
      }
  }

  // =========================================================
  // 4. FUNDING RATE EXTREMES (Sentiment)
  // =========================================================
  if (advancedData) {
      const fr = advancedData.fundingRate;
      // High threshold for swing traders
      if (fr > 0.05) {
          signals.push({
              id: generateId('SWING', 'EXTREME_FR_HIGH'),
              timestamp: currentTimeStr,
              unixtime: nowUnix,
              title: '费率极度过热',
              message: `资金费率 > 0.05% (年化 > 50%)。多头极度拥挤，中线持仓需警惕去杠杆回调。`,
              type: 'SWING',
              severity: SignalSeverity.BEARISH,
              score: 4,
              tags: ['风险', '情绪'],
              price: currentPrice
          });
      }
      if (fr < -0.01) {
           signals.push({
              id: generateId('SWING', 'EXTREME_FR_LOW'),
              timestamp: currentTimeStr,
              unixtime: nowUnix,
              title: '费率极度负值',
              message: `资金费率出现显著负值。市场情绪过度悲观，往往是中线底部的特征。`,
              type: 'SWING',
              severity: SignalSeverity.BULLISH,
              score: 4,
              tags: ['机会', '情绪'],
              price: currentPrice
          });
      }
  }

  // =========================================================
  // 5. RSI DIVERGENCE (4H) - Optional Advanced
  // =========================================================
  if (rsi4h > 75) {
      signals.push({
          id: generateId('TECH', 'RSI_4H_OB'),
          timestamp: currentTimeStr,
          unixtime: nowUnix,
          title: '4小时 RSI 超买',
          message: `4H RSI 达到 ${rsi4h.toFixed(1)}。波段上涨动能可能衰竭，不宜追高，考虑分批止盈。`,
          type: 'TECHNICAL',
          severity: SignalSeverity.BEARISH,
          score: 3,
          tags: ['超买', '波段'],
          price: currentPrice
      });
  }

  // =========================================================
  // 6. HEARTBEAT: TREND HEALTH REPORT (Context instead of Noise)
  // =========================================================
  
  // Sort by score
  signals.sort((a, b) => b.score - a.score);

  // Always output a "Health Check" if no critical swing signals exist, 
  // so the user knows the bot is watching the *Trend*
  if (signals.length === 0) {
     const isBullish = ema20Daily > ema50Daily;
     const priceVsEma = currentPrice > ema20Daily ? "之上 (强势)" : "之下 (弱势)";
     const rsiStatus = rsi4h > 60 ? "偏强" : rsi4h < 40 ? "偏弱" : "中性";

     signals.push({
          id: generateId('STATUS', 'HEALTH_CHECK'),
          timestamp: currentTimeStr,
          unixtime: nowUnix,
          title: `宏观趋势体检: ${isBullish ? '多头' : '空头'}结构`,
          message: `【无重大异动】日线趋势${isBullish ? '向上' : '向下'}，价格位于 EMA20 ${priceVsEma}。4小时 RSI ${rsiStatus}。市场处于常规波动范围。`,
          type: 'SWING',
          severity: isBullish ? SignalSeverity.BULLISH : SignalSeverity.BEARISH, // Color code based on trend
          score: 1,
          tags: ['趋势监控', '持仓参考'],
          price: currentPrice
     });
  }

  return signals;
};
