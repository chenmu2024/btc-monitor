
import { FlowDataRow, AnalysisSignal, SignalSeverity, TickerData, AdvancedMarketData, OrderBookData, KlineData, LiquidationEvent } from '../types';
import { formatLargeNumber } from '../utils';

// Helper: Calculate RSI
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

// Helper: Calculate VWAP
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

// Helper: Calculate Net Flow for a single candle
const getKlineFlow = (k: KlineData): number => {
    const volume = parseFloat(k[7]); // Quote Volume (USDT)
    const buyVolume = parseFloat(k[10]); // Taker Buy Quote Volume
    return buyVolume - (volume - buyVolume); // Net Inflow
}

const generateId = (prefix: string, label: string) => `${prefix}-${label}-${new Date().getMinutes()}`;

/**
 * Smart Money Analysis Engine
 * Focus: Capital Accumulation, Trend Consistency, and Spot-Futures Resonance
 */
export const analyzeMarket = (
  spotData: FlowDataRow[],
  futuresData: FlowDataRow[],
  ticker: TickerData | null,
  advancedData: AdvancedMarketData | null,
  orderBook: OrderBookData | null,
  recentKlines: Record<string, KlineData[]>,
  recentLiquidations: LiquidationEvent[]
): AnalysisSignal[] => {
  const signals: AnalysisSignal[] = [];

  if (!ticker) return [];

  const currentTimeStr = new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
  const nowUnix = Math.floor(Date.now() / 1000);
  const currentPrice = ticker.price;

  // --- 1. Prepare Technical Indicators ---
  const klines1h = recentKlines['1h'] || [];
  let rsi = 50;
  let vwap = 0;
  if (klines1h.length > 20) {
      const closes = klines1h.map(k => parseFloat(k[4]));
      rsi = calculateRSI(closes);
      vwap = calculateVWAP(klines1h);
  }

  // --- 2. Capital Trend Analysis (Accumulation/Distribution) ---
  // We look back 3 hours to see the "Trend" of money flow
  if (klines1h.length >= 3) {
      const last3 = klines1h.slice(-3);
      const flows = last3.map(getKlineFlow);
      const totalFlow3h = flows.reduce((a, b) => a + b, 0);
      
      const isConsistentlyBuying = flows.every(f => f > 0);
      const isConsistentlySelling = flows.every(f => f < 0);
      
      const priceStart = parseFloat(last3[0][1]); // Open of 3 hours ago
      const priceEnd = currentPrice;
      const priceChange3h = (priceEnd - priceStart) / priceStart;

      // 2.1 Sustained Accumulation (Strongest Signal)
      if (isConsistentlyBuying && totalFlow3h > 50000000) {
          let score = 3;
          let msg = `过去3小时现货资金连续净流入，累计 ${formatLargeNumber(totalFlow3h)}。`;
          
          if (priceChange3h < 0.005 && priceChange3h > -0.005) {
              score = 5;
              msg += ' 期间价格横盘震荡，主力"压盘吸筹"迹象明显！';
          } else if (priceChange3h > 0.01) {
              score = 4;
              msg += ' 配合价格稳步推升，趋势健康。';
          }

          signals.push({
              id: generateId('FLOW', 'ACCUMULATION'),
              timestamp: currentTimeStr,
              unixtime: nowUnix,
              title: '资金持续蓄力 (3H)',
              message: msg,
              type: 'SPOT',
              severity: SignalSeverity.BULLISH,
              score,
              tags: ['持续流入', '现货'],
              price: currentPrice
          });
      }

      // 2.2 Sustained Distribution
      if (isConsistentlySelling && totalFlow3h < -50000000) {
          let score = 3;
          let msg = `过去3小时现货资金连续净流出，累计 ${formatLargeNumber(Math.abs(totalFlow3h))}。`;
          
          if (priceChange3h > -0.005 && priceChange3h < 0.005) {
               score = 4; // Price held up but money left -> Someone supports but smart money leaves
               msg += ' 价格未跌但资金在跑，警惕主力"高位派发"。';
          }

          signals.push({
              id: generateId('FLOW', 'DISTRIBUTION'),
              timestamp: currentTimeStr,
              unixtime: nowUnix,
              title: '资金持续流出 (3H)',
              message: msg,
              type: 'SPOT',
              severity: SignalSeverity.BEARISH,
              score,
              tags: ['持续流出', '现货'],
              price: currentPrice
          });
      }
  }

  // --- 3. Spot-Futures Resonance (Agreement) ---
  const spot1h = spotData.find(r => r.timeLabel === '1小时');
  const futures1h = futuresData.find(r => r.timeLabel === '1小时');

  if (spot1h && futures1h) {
      const spotFlow = spot1h.netInflow;
      const futuresFlow = futures1h.netInflow;
      
      const THRESHOLD = 20000000; // 20M

      // Bullish Resonance
      if (spotFlow > THRESHOLD && futuresFlow > THRESHOLD) {
          signals.push({
              id: generateId('RES', 'BULL'),
              timestamp: currentTimeStr,
              unixtime: nowUnix,
              title: '期现双重共振 (看涨)',
              message: `现货流入 ${formatLargeNumber(spotFlow)} + 合约流入 ${formatLargeNumber(futuresFlow)}。真金白银与杠杆资金合力做多。`,
              type: 'TECHNICAL',
              severity: SignalSeverity.BULLISH,
              score: 5, // Top Tier Signal
              tags: ['共振', '大趋势'],
              price: currentPrice
          });
      }
      // Bearish Resonance
      else if (spotFlow < -THRESHOLD && futuresFlow < -THRESHOLD) {
          signals.push({
              id: generateId('RES', 'BEAR'),
              timestamp: currentTimeStr,
              unixtime: nowUnix,
              title: '期现双重共振 (看跌)',
              message: `现货流出 ${formatLargeNumber(Math.abs(spotFlow))} + 合约流出 ${formatLargeNumber(Math.abs(futuresFlow))}。市场合力砸盘。`,
              type: 'TECHNICAL',
              severity: SignalSeverity.BEARISH,
              score: 5,
              tags: ['共振', '大趋势'],
              price: currentPrice
          });
      }
      // Divergence (Conflict)
      else if (spotFlow > THRESHOLD && futuresFlow < -THRESHOLD) {
           signals.push({
              id: generateId('RES', 'DIV'),
              timestamp: currentTimeStr,
              unixtime: nowUnix,
              title: '期现背离 (现货买/合约卖)',
              message: `现货大举买入，但合约在做空。通常现货主导长期走势，短期可能出现轧空(Short Squeeze)。`,
              type: 'TECHNICAL',
              severity: SignalSeverity.BULLISH,
              score: 3,
              tags: ['背离', '潜在轧空'],
              price: currentPrice
          });
      }
  }

  // --- 4. Liquidation Capituations ---
  if (recentLiquidations.length > 0) {
      const oneMinAgo = Date.now() - 60000;
      const recentLiqs = recentLiquidations.filter(l => l.time > oneMinAgo);
      const longLiqVol = recentLiqs.filter(l => l.side === 'SELL').reduce((acc, l) => acc + (l.qty * l.price), 0);
      const shortLiqVol = recentLiqs.filter(l => l.side === 'BUY').reduce((acc, l) => acc + (l.qty * l.price), 0);

      if (longLiqVol > 2000000) {
          let score = 4;
          // Context: If liquidated at bottom (Oversold), it's a buy signal
          if (rsi < 35) score = 5;

          signals.push({
             id: generateId('LIQ', 'LONG'),
             timestamp: currentTimeStr,
             unixtime: nowUnix,
             title: '多头大额爆仓 (清洗)',
             message: `1分钟内爆仓 $${formatLargeNumber(longLiqVol)}。${score === 5 ? '配合RSI超卖，往往是阶段性底部。' : '多头踩踏。'}`,
             type: 'LIQUIDATION',
             severity: SignalSeverity.BULLISH, 
             score,
             tags: ['爆仓', '反转'],
             price: currentPrice
          });
      }

      if (shortLiqVol > 2000000) {
          signals.push({
             id: generateId('LIQ', 'SHORT'),
             timestamp: currentTimeStr,
             unixtime: nowUnix,
             title: '空头大额爆仓 (燃料)',
             message: `1分钟内爆仓 $${formatLargeNumber(shortLiqVol)}。空头不死，涨势不止(Fuel for pump)。`,
             type: 'LIQUIDATION',
             severity: SignalSeverity.BULLISH,
             score: 4,
             tags: ['爆仓', '轧空'],
             price: currentPrice
          });
      }
  }

  // --- 5. Depth Walls (Standard) ---
  if (orderBook) {
    const { bids, asks } = orderBook;
    const avgBidVol = bids.reduce((acc, curr) => acc + curr.qty, 0) / bids.length;
    const buyWall = bids.find(b => b.qty > avgBidVol * 5); // Stricter: 5x average
    
    if (buyWall && (currentPrice - buyWall.price) / currentPrice < 0.015) {
        const wallVal = buyWall.qty * buyWall.price;
        if (wallVal > 8000000) { // Stricter: 8M USD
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

  // Sort by score
  return signals.sort((a, b) => b.score - a.score);
};
