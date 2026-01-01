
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
  fundingRate: number; // 资金费率
}

export interface OrderBookLevel {
  price: number;
  qty: number;
}

export interface OrderBookData {
  bids: OrderBookLevel[];
  asks: OrderBookLevel[];
}

export interface LiquidationEvent {
  symbol: string;
  side: 'SELL' | 'BUY'; // SELL means Long Liquidated, BUY means Short Liquidated
  price: number;
  qty: number;
  time: number;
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
  type: 'SPOT' | 'FUTURES' | 'DEPTH' | 'TECHNICAL' | 'LIQUIDATION' | 'SWING'; // Added SWING type
  severity: SignalSeverity;
  score: number; // 1 to 5 stars
  tags: string[];
  price?: number;
}
