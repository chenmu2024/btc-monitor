import { FlowDataRow, AnalysisSignal, SignalSeverity, TickerData, AdvancedMarketData } from '../types';
import { formatLargeNumber } from '../utils';

// Thresholds in USD
const THRESHOLDS = {
  HUGE_INFLOW: 100000000, // 1亿
  LARGE_INFLOW: 30000000, // 3000万
  MEDIUM_INFLOW: 10000000, // 1000万
};

const generateId = (prefix: string, label: string) => `${prefix}-${label}-${new Date().getMinutes()}`;

/**
 * Analyzes flow data to generate smart signals about Main Force activity.
 */
export const analyzeMarket = (
  spotData: FlowDataRow[],
  futuresData: FlowDataRow[],
  ticker: TickerData | null,
  advancedData: AdvancedMarketData | null
): AnalysisSignal[] => {
  const signals: AnalysisSignal[] = [];

  if (!ticker || spotData.length === 0 || futuresData.length === 0) return [];

  const currentTimeStr = new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
  const nowUnix = Math.floor(Date.now() / 1000);

  const analyzeRow = (row: FlowDataRow, type: '现货' | '合约'): AnalysisSignal | null => {
    const absNet = Math.abs(row.netInflow);
    const isInflow = row.netInflow > 0;
    const priceChange = row.priceChangePercent;
    
    let action = '';
    let description = '';
    let title = '';
    let sentiment = SignalSeverity.NEUTRAL;

    // --- 1. 隐蔽吸筹 (Spot Accumulation) ---
    // Price Stable/Down + Money IN
    if (type === '现货' && isInflow && absNet > THRESHOLDS.LARGE_INFLOW && priceChange < 0.5 && priceChange > -2.0) {
        action = '隐蔽吸筹';
        sentiment = SignalSeverity.BULLISH;
        title = `${row.timeLabel}出现主力隐蔽吸筹`;
        description = `监测到现货资金净流入 ${formatLargeNumber(absNet)}，但价格仅波动 ${priceChange.toFixed(2)}%。量价背离，主力疑似压盘吸货。`;
    } 
    // --- 2. 高位出逃 (Spot Distribution) ---
    // Price UP + Money OUT
    else if (type === '现货' && !isInflow && absNet > THRESHOLDS.LARGE_INFLOW && priceChange > 0.5) {
        action = '高位出逃';
        sentiment = SignalSeverity.BEARISH;
        title = `${row.timeLabel}主力疑似高位出逃`;
        description = `监测到现货资金净流出 ${formatLargeNumber(absNet)}，但价格上涨 ${priceChange.toFixed(2)}%。这是危险的诱多信号。`;
    }
    // --- 3. 强力进攻 (Futures + OI) ---
    // Futures Money IN + Price UP + (Ideally OI UP)
    else if (type === '合约' && isInflow && absNet > THRESHOLDS.LARGE_INFLOW && priceChange > 1.0) {
        action = '放量进攻';
        sentiment = SignalSeverity.BULLISH;
        title = `${row.timeLabel}多头放量进攻`;
        description = `合约资金大幅净流入 ${formatLargeNumber(absNet)}，价格上涨 ${priceChange.toFixed(2)}%。趋势强劲。`;
        if (advancedData) {
            description += ` 当前持仓量 ${advancedData.openInterest.toFixed(0)} BTC。`;
        }
    }
    // --- 4. 散户拥挤警告 (LS Ratio) ---
    else if (type === '合约' && advancedData && advancedData.longShortRatio > 2.4 && row.timeLabel === '1小时') {
         action = '多头拥挤';
         sentiment = SignalSeverity.BEARISH;
         title = `散户多头过度拥挤`;
         description = `当前多空人数比高达 ${advancedData.longShortRatio.toFixed(2)}，散户一边倒做多，警惕主力反向画门爆仓。`;
    }
    // --- 5. 巨幅异动 Fallback ---
    else if (absNet > THRESHOLDS.HUGE_INFLOW) {
        action = isInflow ? '巨量流入' : '巨量流出';
        sentiment = isInflow ? SignalSeverity.BULLISH : SignalSeverity.BEARISH;
        title = `${row.timeLabel}资金巨幅异动`;
        description = `${row.timeLabel}内${type}出现巨量资金${isInflow?'流入':'流出'} ${formatLargeNumber(absNet)}。`;
    } else {
        return null;
    }

    return {
      id: generateId(type, row.timeLabel),
      timestamp: currentTimeStr,
      unixtime: nowUnix,
      title: title,
      message: description,
      type: type === '现货' ? 'SPOT' : 'FUTURES',
      severity: sentiment,
      tags: ['BTC', row.timeLabel, action],
      price: ticker.price
    };
  };

  const labels = ['1小时', '4小时', '1天'];
  
  [...labels].forEach(label => {
    const fRow = futuresData.find(r => r.timeLabel === label);
    if (fRow) { const s = analyzeRow(fRow, '合约'); if(s) signals.push(s); }
    
    const sRow = spotData.find(r => r.timeLabel === label);
    if (sRow) { const s = analyzeRow(sRow, '现货'); if(s) signals.push(s); }
  });

  // Unique signals
  const uniqueSignals: AnalysisSignal[] = [];
  const seen = new Set();
  signals.forEach(s => {
      const key = `${s.type}-${s.tags[2]}`; 
      if (!seen.has(key)) {
          seen.add(key);
          uniqueSignals.push(s);
      }
  });

  return uniqueSignals;
};