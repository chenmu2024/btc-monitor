
import { FlowDataRow, AnalysisSignal, SignalSeverity, TickerData, AdvancedMarketData, OrderBookData, KlineData } from '../types';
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
  recentKlines: Record<string, KlineData[]>
): AnalysisSignal[] => {
  const signals: AnalysisSignal[] = [];

  if (!ticker || spotData.length === 0 || futuresData.length === 0) return [];

  const currentTimeStr = new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
  const nowUnix = Math.floor(Date.now() / 1000);
  const currentPrice = ticker.price;

  // --- Technical Indicators Preparation (Using 1h data as baseline) ---
  let rsi = 50;
  let isRsiOversold = false;
  let isRsiOverbought = false;
  let volatility = 0;

  if (recentKlines['1h'] && recentKlines['1h'].length > 20) {
      const closes = recentKlines['1h'].map(k => parseFloat(k[4]));
      rsi = calculateRSI(closes);
      volatility = calculateVolatility(closes);
      
      isRsiOversold = rsi < 30;
      isRsiOverbought = rsi > 70;
  }

  // --- 1. Order Book Analysis (Depth Walls) ---
  if (orderBook) {
    const { bids, asks } = orderBook;
    // Calculate average volume in top 20 levels
    const avgBidVol = bids.reduce((acc, curr) => acc + curr.qty, 0) / bids.length;
    const avgAskVol = asks.reduce((acc, curr) => acc + curr.qty, 0) / asks.length;
    
    const WALL_MULTIPLIER = 4; // A wall must be 4x larger than average

    // Check Buy Wall
    const buyWall = bids.find(b => b.qty > avgBidVol * WALL_MULTIPLIER);
    if (buyWall && (currentPrice - buyWall.price) / currentPrice < 0.02) {
        // Wall is within 2% range
        const wallVal = buyWall.qty * buyWall.price;
        if (wallVal > 5000000) { // > 5M USD Wall
             signals.push({
                id: generateId('DEPTH', 'BUY'),
                timestamp: currentTimeStr,
                unixtime: nowUnix,
                title: '发现主力买单墙护盘',
                message: `在 $${buyWall.price.toLocaleString()} 处发现巨额挂单 ${formatLargeNumber(wallVal)}。这通常是强力支撑位。`,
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
                message: `在 $${sellWall.price.toLocaleString()} 处发现巨额抛压 ${formatLargeNumber(wallVal)}。突破难度较大。`,
                type: 'DEPTH',
                severity: SignalSeverity.BEARISH,
                score: 3,
                tags: ['挂单墙', '压力'],
                price: currentPrice
             });
        }
    }
  }

  // --- 2. Flow Analysis with Dynamic Factors ---
  const analyzeRow = (row: FlowDataRow, type: '现货' | '合约'): AnalysisSignal | null => {
    const absNet = Math.abs(row.netInflow);
    const isInflow = row.netInflow > 0;
    const priceChange = row.priceChangePercent;
    
    // Dynamic Threshold: Base threshold depends on volatility? 
    // Simplified: Use tiered fixed thresholds but add score multipliers based on Technicals.
    const BASE_THRESHOLD = type === '合约' ? 50000000 : 20000000; // 50M Futures, 20M Spot

    if (absNet < BASE_THRESHOLD) return null;

    let score = 2; // Start with base score
    let title = '';
    let description = '';
    let sentiment = SignalSeverity.NEUTRAL;

    // --- Logic: Accumulation (Divergence) ---
    // Price Stable/Down + Money IN
    if (isInflow && priceChange < 0.5 && priceChange > -2.0) {
        title = `${row.timeLabel}出现主力隐蔽吸筹`;
        description = `监测到${type}资金净流入 ${formatLargeNumber(absNet)}，但价格滞涨。`;
        sentiment = SignalSeverity.BULLISH;
        
        // Resonance Check
        if (isRsiOversold) {
            score += 2; // Huge Signal: Buying at RSI bottom
            description += ` 同时 RSI(${rsi.toFixed(0)}) 处于超卖区间，强烈反弹共振！`;
        } else if (rsi < 45) {
            score += 1;
        }
    } 
    // --- Logic: Distribution (Divergence) ---
    // Price UP + Money OUT
    else if (!isInflow && priceChange > 0.5) {
        title = `${row.timeLabel}主力疑似高位出逃`;
        description = `监测到${type}资金净流出 ${formatLargeNumber(absNet)}，价格却在上涨，典型诱多。`;
        sentiment = SignalSeverity.BEARISH;
        
        // Resonance Check
        if (isRsiOverbought) {
            score += 2; // Huge Signal: Selling at RSI top
            description += ` 同时 RSI(${rsi.toFixed(0)}) 处于超买区间，见顶风险极高！`;
        } else if (rsi > 55) {
            score += 1;
        }
    }
    // --- Logic: Strong Trend (Convergence) ---
    else if ((isInflow && priceChange > 1.0) || (!isInflow && priceChange < -1.0)) {
        title = isInflow ? `${row.timeLabel}多头放量进攻` : `${row.timeLabel}空头放量砸盘`;
        description = `资金与价格方向一致，趋势强劲。净${isInflow?'流入':'流出'} ${formatLargeNumber(absNet)}。`;
        sentiment = isInflow ? SignalSeverity.BULLISH : SignalSeverity.BEARISH;
        score += 1;

        if (type === '合约' && advancedData) {
            // OI Resonance
            if (isInflow && advancedData.openInterest > 80000) { // High OI context
                 score += 1;
                 description += ' 持仓量维持高位，波动将加剧。';
            }
        }
    }

    // Adjust score based on sheer magnitude
    if (absNet > BASE_THRESHOLD * 2.5) score += 1;

    // Cap score at 5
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

  const labels = ['1小时', '4小时']; // Focus on medium term for high quality signals
  
  [...labels].forEach(label => {
    const fRow = futuresData.find(r => r.timeLabel === label);
    if (fRow) { const s = analyzeRow(fRow, '合约'); if(s) signals.push(s); }
    
    const sRow = spotData.find(r => r.timeLabel === label);
    if (sRow) { const s = analyzeRow(sRow, '现货'); if(s) signals.push(s); }
  });

  // LS Ratio Check
  if (advancedData && advancedData.longShortRatio > 2.6) {
      signals.push({
         id: generateId('Sentiment', 'LSRatio'),
         timestamp: currentTimeStr,
         unixtime: nowUnix,
         title: '极度贪婪预警',
         message: `多空人数比达到 ${advancedData.longShortRatio.toFixed(2)}，散户极度看涨。根据反身性理论，这往往是短期顶部的特征。`,
         type: 'TECHNICAL',
         severity: SignalSeverity.BEARISH,
         score: 4,
         tags: ['反向指标', '多空比'],
         price: currentPrice
      });
  }

  // Unique Filter
  const uniqueSignals: AnalysisSignal[] = [];
  const seen = new Set();
  signals.sort((a,b) => b.score - a.score); // Prioritize high score
  
  signals.forEach(s => {
      const key = `${s.type}-${s.title}`; 
      if (!seen.has(key)) {
          seen.add(key);
          uniqueSignals.push(s);
      }
  });

  return uniqueSignals;
};
