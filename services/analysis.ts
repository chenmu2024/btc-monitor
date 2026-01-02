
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
 * Smart Money Analysis Engine V7 (Active Monitor Edition)
 * Updated: Lowered thresholds and added short-term checks to keep the monitor active.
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
  const klines15m = recentFuturesKlines['15m'] || []; 
  const klines5m = recentFuturesKlines['5m'] || [];
  const spotDaily = recentSpotKlines['1d'] || []; 
  const futuresDaily = recentFuturesKlines['1d'] || [];

  // Basic Techs (RSI)
  let rsi1h = 50;
  if (klines1h.length > 14) {
      const closes = klines1h.map(k => parseFloat(k[4]));
      rsi1h = calculateRSI(closes);
  }
  
  let rsi15m = 50;
  if (klines15m.length > 14) {
      const closes = klines15m.map(k => parseFloat(k[4]));
      rsi15m = calculateRSI(closes);
  }

  // =========================================================
  // 0. SHORT-TERM ACTIVITY (5m/15m) - Keep the feed alive
  // =========================================================
  
  // 5m Momentum
  if (klines5m.length > 2) {
      const last = klines5m[klines5m.length - 1];
      const open = parseFloat(last[1]);
      const close = parseFloat(last[4]);
      const change = (close - open) / open;
      
      if (Math.abs(change) > 0.003) { // 0.3% move in 5 mins (Lowered from 0.5%)
           const dir = change > 0 ? '急涨' : '急跌';
           const type = change > 0 ? SignalSeverity.BULLISH : SignalSeverity.BEARISH;
           signals.push({
               id: generateId('MOM', '5M'),
               timestamp: currentTimeStr,
               unixtime: nowUnix,
               title: `5分钟价格${dir}`,
               message: `短线波动加剧，5分钟内${dir} ${(Math.abs(change)*100).toFixed(2)}%。关注成交量配合情况。`,
               type: 'TECHNICAL',
               severity: type,
               score: 3,
               tags: ['短线', '波动'],
               price: currentPrice
           });
      }
  }

  // 15m RSI Alerts
  if (rsi15m > 75) {
      signals.push({
           id: generateId('RSI', 'OB_15M'),
           timestamp: currentTimeStr,
           unixtime: nowUnix,
           title: '15分钟超买 (RSI > 75)',
           message: `短线情绪过热，RSI达到 ${rsi15m.toFixed(1)}，谨防短线回调。`,
           type: 'TECHNICAL',
           severity: SignalSeverity.BEARISH,
           score: 3,
           tags: ['短线', '超买'],
           price: currentPrice
      });
  } else if (rsi15m < 25) {
      signals.push({
           id: generateId('RSI', 'OS_15M'),
           timestamp: currentTimeStr,
           unixtime: nowUnix,
           title: '15分钟超卖 (RSI < 25)',
           message: `短线情绪冰点，RSI达到 ${rsi15m.toFixed(1)}，可能出现反弹。`,
           type: 'TECHNICAL',
           severity: SignalSeverity.BULLISH,
           score: 3,
           tags: ['短线', '超卖'],
           price: currentPrice
      });
  }

  // 15m Flow Alerts
  const fRow15m = futuresData.find(r => r.interval === '15m');
  if (fRow15m && Math.abs(fRow15m.netInflow) > 3000000) { // > $3M
      const dir = fRow15m.netInflow > 0 ? '流入' : '流出';
      const type = fRow15m.netInflow > 0 ? SignalSeverity.BULLISH : SignalSeverity.BEARISH;
      signals.push({
          id: generateId('FLOW', '15M'),
          timestamp: currentTimeStr,
          unixtime: nowUnix,
          title: `15分钟资金${dir}`,
          message: `合约市场15分钟内净${dir} $${formatLargeNumber(Math.abs(fRow15m.netInflow))}。短线资金开始活跃。`,
          type: 'TECHNICAL',
          severity: type,
          score: 3,
          tags: ['短线', '资金'],
          price: currentPrice
      });
  }

  // =========================================================
  // 1. INSTITUTIONAL COST BASIS (月度 VWAP)
  // =========================================================
  if (spotDaily.length > 0) {
      const now = new Date();
      const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
      const mVWAP = calculateAnchoredVWAP(spotDaily, startOfMonth);

      if (mVWAP) {
          const prevDay = spotDaily[spotDaily.length - 2];
          // Reclaim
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
          // Lost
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
  // =========================================================
  if (spotDaily.length >= 30) {
      const last30 = spotDaily.slice(-30);
      const highestHigh = Math.max(...last30.map(k => parseFloat(k[2])));
      const lowestLow = Math.min(...last30.map(k => parseFloat(k[3])));

      if ((highestHigh - currentPrice) / currentPrice < 0.01 && currentPrice < highestHigh) {
           signals.push({
              id: generateId('SWING', 'TEST_RES'),
              timestamp: currentTimeStr,
              unixtime: nowUnix,
              title: '测试月线阻力位',
              message: `价格逼近近30天最高点 $${highestHigh.toFixed(0)}。关注能否放量突破。`,
              type: 'SWING',
              severity: SignalSeverity.NEUTRAL,
              score: 3,
              tags: ['结构', '阻力'],
              price: currentPrice
           });
      }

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
  // 4. FUNDING RATE CHECK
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
  // 5. Short-term Whale/Defense
  // =========================================================
  
  // MTF Confluence (Lowered threshold)
  const futures4hData = futuresData.find(r => r.interval === '4h');
  const futures1hData = futuresData.find(r => r.interval === '1h');
  if (futures4hData && futures1hData) {
      if (futures4hData.netInflow > 30000000 && futures1hData.netInflow > 10000000) {
           signals.push({
              id: generateId('MTF', 'LONG'),
              timestamp: currentTimeStr,
              unixtime: nowUnix,
              title: '多周期资金共振',
              message: `4小时与1小时资金同步流入 (>$10M)。上涨动能持续增强。`,
              type: 'TECHNICAL',
              severity: SignalSeverity.BULLISH,
              score: 5,
              tags: ['共振', '顺势'],
              price: currentPrice
           });
      }
  }

  // =========================================================
  // 6. HEARTBEAT / MARKET STATUS (If no other signals)
  // =========================================================
  // Sort by score
  signals.sort((a, b) => b.score - a.score);

  // If list is empty, provide a market status update so the UI isn't blank
  if (signals.length === 0) {
     const volatilityState = rsi1h > 60 ? "偏强" : rsi1h < 40 ? "偏弱" : "震荡";
     const severity = rsi1h > 50 ? SignalSeverity.BULLISH : SignalSeverity.NEUTRAL;
     
     signals.push({
          id: generateId('STATUS', 'RANGING'),
          timestamp: currentTimeStr,
          unixtime: nowUnix,
          title: `市场状态: ${volatilityState}整理`,
          message: `当前无显著主力异动。1小时RSI为 ${rsi1h.toFixed(1)}，市场处于${volatilityState}整理阶段。等待方向选择。`,
          type: 'TECHNICAL',
          severity: severity,
          score: 1,
          tags: ['监控中', '整理'],
          price: currentPrice
     });
  }

  return signals;
};
