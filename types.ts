export interface FlowDataRow {
  timeLabel: string;
  inflow: number;
  outflow: number;
  netInflow: number;
  netInflowChangePercent: number;
  marketCapRatio: number;
  priceChangePercent: number;
  // Metadata for updates
  interval: string;
  isMultiDay?: boolean;
  days?: number;
}

export interface TickerData {
  symbol: string;
  price: number;
  percentChange: number;
}

export interface AdvancedMarketData {
  openInterest: number; // 持仓量 (Contracts or Coins)
  longShortRatio: number; // 多空人数比
}

export type KlineData = [
  number, // Open time
  string, // Open
  string, // High
  string, // Low
  string, // Close
  string, // Volume
  number, // Close time
  string, // Quote asset volume
  number, // Number of trades
  string, // Taker buy base asset volume
  string, // Taker buy quote asset volume
  string  // Ignore
];

export enum FlowType {
  SPOT = 'SPOT',
  FUTURES = 'FUTURES'
}

export enum SignalSeverity {
  NEUTRAL = 'neutral',
  BULLISH = 'bullish', // 看涨
  BEARISH = 'bearish', // 看跌
}

export interface AnalysisSignal {
  id: string;
  timestamp: string;
  unixtime: number; // For chart positioning
  title: string;
  message: string;
  type: 'SPOT' | 'FUTURES' | 'GENERAL';
  severity: SignalSeverity;
  tags: string[];
  price?: number;
}