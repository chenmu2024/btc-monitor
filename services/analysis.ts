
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

// Helper: Standard Deviation for Volatility
const calculateVolatility = (closes: number[], period: number = 20): number => {
    if (closes.length < period) return 0;
    const slice = closes.slice(-period);
    const mean = slice.reduce((a, b) => a + b, 0) / period;
    const variance = slice.reduce((a, b) => a + Math.pow(b - mean, 2), 0) / period;
    return Math.sqrt(variance);
};

// Helper: Calculate VWAP (Volume Weighted Average Price) from visible data
export const calculateVWAP = (klines: KlineData[]): number => {
    if (!klines || klines.length === 0) return 0;
    let cumVol = 0;
    let cumVolPrice = 0;
    
    // We calculate a session VWAP based on provided kline window
    // For 1h chart, it's roughly a Multi-day VWAP
    klines.forEach(k => {
        const close = parseFloat(k[4]);
        const high = parseFloat(k[2]);
        const low = parseFloat(k[3]);
        const vol = parseFloat(k[7]); // Quote volume
        const typicalPrice = (high + low + close) / 3;
        
        cumVol += vol;
        cumVolPrice += (typicalPrice * vol);
    });

    return cumVol > 0 ? cumVolPrice / cumVol : 0;
}

const generateId = (prefix: string, label: string) => `${prefix}-${label}-${new Date().getMinutes()}`;

/**
 * Advanced Market Analysis with Dynamic Thresholds and Confluence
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

  if (!ticker || spotData.length === 0 || futuresData.length === 0) return [];

  const currentTimeStr = new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
  const nowUnix = Math.floor(Date.now() / 1000);
  const currentPrice = ticker.price;

  // --- Technical Indicators Preparation ---
  let rsi = 50;
  let vwap = 0;
  let isRsiOversold = false;
  let isRsiOverbought = false;

  const klines1h = recentKlines['1h'] || [];
  
  if (klines1h.length > 20) {
      const closes = klines1h.map(k => parseFloat(k[4]));
      rsi = calculateRSI(closes);
      vwap = calculateVWAP(klines1h);
      
      isRsiOversold = rsi < 30;
      isRsiOverbought = rsi > 70;
  }

  // --- 0. Liquidation Analysis (Cascading Events) ---
  if (recentLiquidations.length > 0) {
      // Filter last 1 minute liquidations
      const oneMinAgo = Date.now() - 60000;
      const recentLiqs = recentLiquidations.filter(l => l.time > oneMinAgo);
      
      const longLiqVol = recentLiqs.filter(l => l.side === 'SELL').reduce((acc, l) => acc + (l.qty * l.price), 0);
      const shortLiqVol = recentLiqs.filter(l => l.side === 'BUY').reduce((acc, l) => acc + (l.qty * l.price), 0);

      // Threshold: $1M Liquidation in 1 min is significant
      if (longLiqVol > 1000000) {
          let score = 3;
          let msg = `1分钟内监测到多单爆仓 $${formatLargeNumber(longLiqVol)}。`;
          
          if (isRsiOversold) {
              score = 5;
              msg += ' 此时RSI超卖，可能形成“带血筹码”反转机会！';
          }

          signals.push({
             id: generateId('LIQ', 'LONG'),
             timestamp: currentTimeStr,
             unixtime: nowUnix,
             title: '多头连环爆仓预警',
             message: msg,
             type: 'LIQUIDATION',
             severity: SignalSeverity.BULLISH, // Capitulation is often bullish
             score,
             tags: ['爆仓', '反转'],
             price: currentPrice
          });
      }

      if (shortLiqVol > 1000000) {
          signals.push({
             id: generateId('LIQ', 'SHORT'),
             timestamp: currentTimeStr,
             unixtime: nowUnix,
             title: '空头连环爆仓 (轧空)',
             message: `1分钟内监测到空单爆仓 $${formatLargeNumber(shortLiqVol)}。空头被迫平仓买入，推升价格。`,
             type: 'LIQUIDATION',
             severity: SignalSeverity.BULLISH, // Short squeeze pushes price up
             score: 3,
             tags: ['爆仓', '轧空'],
             price: currentPrice
          });
      }
  }

  // --- 1. Order Book Analysis (Depth Walls) ---
  if (orderBook) {
    const { bids, asks } = orderBook;
    const avgBidVol = bids.reduce((acc, curr) => acc + curr.qty, 0) / bids.length;
    const avgAskVol = asks.reduce((acc, curr) => acc + curr.qty, 0) / asks.length;
    
    const WALL_MULTIPLIER = 4;

    // Check Buy Wall
    const buyWall = bids.find(b => b.qty > avgBidVol * WALL_MULTIPLIER);
    if (buyWall && (currentPrice - buyWall.price) / currentPrice < 0.02) {
        const wallVal = buyWall.qty * buyWall.price;
        if (wallVal > 5000000) { 
             signals.push({
                id: generateId('DEPTH', 'BUY'),
                timestamp: currentTimeStr,
                unixtime: nowUnix,
                title: '发现主力买单墙护盘',
                message: `在 $${buyWall.price.toLocaleString()} 处发现挂单 ${formatLargeNumber(wallVal)}。`,
                type: 'DEPTH',
                severity: SignalSeverity.BULLISH,
                score: 3,
                tags: ['挂单墙', '支撑'],
                price: currentPrice
             });
        }
    }

    // Check Sell Wall
    const sellWall = asks.find(a => a.qty > avgAskVol * WALL_MULTIPLIER);
    if (sellWall && (sellWall.price - currentPrice) / currentPrice < 0.02) {
        const wallVal = sellWall.qty * sellWall.price;
        if (wallVal > 5000000) {
             signals.push({
                id: generateId('DEPTH', 'SELL'),
                timestamp: currentTimeStr,
                unixtime: nowUnix,
                title: '发现主力卖单墙压制',
                message: `在 $${sellWall.price.toLocaleString()} 处发现抛压 ${formatLargeNumber(wallVal)}。`,
                type: 'DEPTH',
                severity: SignalSeverity.BEARISH,
                score: 3,
                tags: ['挂单墙', '压力'],
                price: currentPrice
             });
        }
    }
  }

  // --- 2. Flow Analysis with Dynamic Factors & VWAP ---
  const analyzeRow = (row: FlowDataRow, type: '现货' | '合约'): AnalysisSignal | null => {
    const absNet = Math.abs(row.netInflow);
    const isInflow = row.netInflow > 0;
    const priceChange = row.priceChangePercent;
    
    const BASE_THRESHOLD = type === '合约' ? 50000000 : 20000000; 

    if (absNet < BASE_THRESHOLD) return null;

    let score = 2; 
    let title = '';
    let description = '';
    let sentiment = SignalSeverity.NEUTRAL;

    // --- Logic: Accumulation (Divergence) ---
    if (isInflow && priceChange < 0.5 && priceChange > -2.0) {
        title = `${row.timeLabel}出现主力隐蔽吸筹`;
        description = `监测到${type}资金净流入 ${formatLargeNumber(absNet)}，但价格滞涨。`;
        sentiment = SignalSeverity.BULLISH;
        
        if (isRsiOversold) {
            score += 2;
            description += ` RSI超卖共振！`;
        }
        
        // VWAP Logic: Price below VWAP but money flowing in = Value Buying
        if (currentPrice < vwap) {
            score += 1;
            description += ` 价格低于VWAP均线，主力在成本区下方吸筹。`;
        }

    } 
    // --- Logic: Distribution (Divergence) ---
    else if (!isInflow && priceChange > 0.5) {
        title = `${row.timeLabel}主力疑似高位出逃`;
        description = `监测到${type}资金净流出 ${formatLargeNumber(absNet)}，价格却在上涨。`;
        sentiment = SignalSeverity.BEARISH;
        
        if (isRsiOverbought) {
            score += 2;
            description += ` RSI超买共振！`;
        }
        
        // VWAP Logic: Price above VWAP and money leaving
        if (currentPrice > vwap) {
             score += 1;
             description += ` 价格远高于VWAP，获利盘正在兑现。`;
        }
    }
    // --- Logic: Strong Trend (Convergence) ---
    else if ((isInflow && priceChange > 1.0) || (!isInflow && priceChange < -1.0)) {
        title = isInflow ? `${row.timeLabel}多头放量进攻` : `${row.timeLabel}空头放量砸盘`;
        description = `趋势强劲。净${isInflow?'流入':'流出'} ${formatLargeNumber(absNet)}。`;
        sentiment = isInflow ? SignalSeverity.BULLISH : SignalSeverity.BEARISH;
        score += 1;

        if (type === '合约' && advancedData) {
            if (isInflow && advancedData.openInterest > 80000) { 
                 score += 1;
                 description += ' 持仓量维持高位。';
            }
        }
    }

    if (absNet > BASE_THRESHOLD * 2.5) score += 1;

    score = Math.min(score, 5);

    return {
      id: generateId(type, row.timeLabel),
      timestamp: currentTimeStr,
      unixtime: nowUnix,
      title: title,
      message: description,
      type: type === '现货' ? 'SPOT' : 'FUTURES',
      severity: sentiment,
      score: score,
      tags: ['BTC', row.timeLabel, type],
      price: ticker.price
    };
  };

  const labels = ['1小时', '4小时']; 
  
  [...labels].forEach(label => {
    const fRow = futuresData.find(r => r.timeLabel === label);
    if (fRow) { const s = analyzeRow(fRow, '合约'); if(s) signals.push(s); }
    
    const sRow = spotData.find(r => r.timeLabel === label);
    if (sRow) { const s = analyzeRow(sRow, '现货'); if(s) signals.push(s); }
  });

  // Unique Filter
  const uniqueSignals: AnalysisSignal[] = [];
  const seen = new Set();
  signals.sort((a,b) => b.score - a.score); 
  
  signals.forEach(s => {
      const key = `${s.type}-${s.title}`; 
      if (!seen.has(key)) {
          seen.add(key);
          uniqueSignals.push(s);
      }
  });

  return uniqueSignals;
};
