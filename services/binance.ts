
import { TickerData, KlineData, AdvancedMarketData, OrderBookData, LiquidationEvent } from '../types';

type TickerCallback = (data: TickerData) => void;
type KlineCallback = (symbol: string, interval: string, data: KlineData, type: string) => void;
type LiquidationCallback = (data: LiquidationEvent) => void;

class BinanceService {
  private wsTicker: WebSocket | null = null;
  private wsSpot: WebSocket | null = null;
  private wsFutures: WebSocket | null = null;
  private wsLiquidation: WebSocket | null = null;
  
  private tickerSubscribers: TickerCallback[] = [];
  private klineSubscribers: KlineCallback[] = [];
  private liquidationSubscribers: LiquidationCallback[] = [];

  // --- Proxy Helper ---
  private async fetchViaProxy(targetUrl: string): Promise<any> {
    // Check if we are in dev mode or prod
    const isDev = window.location.hostname === 'localhost';
    
    // In production (Cloudflare Pages), use the local function proxy
    const proxyUrl = `/api/proxy?url=${encodeURIComponent(targetUrl)}`;
    
    try {
        // 1. Try Proxy first
        const res = await fetch(proxyUrl);
        
        if (res.ok) {
            return await res.json();
        }

        // 2. Fallback: Direct Fetch (Only works if CORS allows or in certain environments)
        // Usually fails in browser for Binance, but good for local debugging if proxy is down
        console.warn(`Proxy failed (${res.status}), trying direct fetch...`);
        const directRes = await fetch(targetUrl);
        if (!directRes.ok) throw new Error(`Direct fetch failed: ${directRes.status}`);
        return await directRes.json();

    } catch (error) {
        console.error('Data fetch error:', error);
        return []; // Return empty array on error to prevent crashes
    }
  }

  // --- REST API: Get Ticker ---
  async fetchTicker(symbol: string): Promise<TickerData | null> {
    const url = `https://api.binance.com/api/v3/ticker/24hr?symbol=${symbol.toUpperCase()}`;
    const data = await this.fetchViaProxy(url);
    
    // Validate data structure
    if (data && data.lastPrice) {
      return {
        symbol: data.symbol,
        price: parseFloat(data.lastPrice),
        percentChange: parseFloat(data.priceChangePercent)
      };
    }
    return null;
  }

  // --- REST API: Get Klines (Ascending Order) ---
  
  async fetchSpotKlines(symbol: string, interval: string, limit: number = 500): Promise<KlineData[]> {
    const url = `https://api.binance.com/api/v3/klines?symbol=${symbol.toUpperCase()}&interval=${interval}&limit=${limit}`;
    const data = await this.fetchViaProxy(url);
    return Array.isArray(data) ? data : [];
  }

  async fetchFuturesKlines(symbol: string, interval: string, limit: number = 500): Promise<KlineData[]> {
    const url = `https://fapi.binance.com/fapi/v1/klines?symbol=${symbol.toUpperCase()}&interval=${interval}&limit=${limit}`;
    const data = await this.fetchViaProxy(url);
    return Array.isArray(data) ? data : [];
  }

  // --- REST API: Get Order Book (Depth) ---
  async fetchOrderBook(symbol: string, limit: number = 20): Promise<OrderBookData | null> {
    const url = `https://fapi.binance.com/fapi/v1/depth?symbol=${symbol.toUpperCase()}&limit=${limit}`;
    const data = await this.fetchViaProxy(url);

    if (data && data.bids && data.asks) {
        return {
            bids: data.bids.map((item: string[]) => ({ price: parseFloat(item[0]), qty: parseFloat(item[1]) })),
            asks: data.asks.map((item: string[]) => ({ price: parseFloat(item[0]), qty: parseFloat(item[1]) }))
        };
    }
    return null;
  }

  // --- Advanced Data (OI & LS Ratio) ---
  async fetchAdvancedData(symbol: string = 'BTCUSDT'): Promise<AdvancedMarketData | null> {
    const oiUrl = `https://fapi.binance.com/fapi/v1/openInterest?symbol=${symbol.toUpperCase()}`;
    const lsUrl = `https://fapi.binance.com/futures/data/globalLongShortAccountRatio?symbol=${symbol.toUpperCase()}&period=5m&limit=1`;

    const [oiJson, lsJson] = await Promise.all([
      this.fetchViaProxy(oiUrl),
      this.fetchViaProxy(lsUrl)
    ]);

    // Validate responses
    if (oiJson && oiJson.openInterest && lsJson && Array.isArray(lsJson) && lsJson.length > 0) {
      return {
        openInterest: parseFloat(oiJson.openInterest), 
        longShortRatio: parseFloat(lsJson[0].longShortRatio),
      };
    }
    return null;
  }

  // --- WebSocket Logic ---
  
  connectTicker(symbol: string = 'btcusdt') {
    if (this.wsTicker) return;
    // Using standard port 443 for better firewall compatibility
    this.wsTicker = new WebSocket(`wss://stream.binance.com:443/ws/${symbol}@ticker`);
    
    this.wsTicker.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data);
        const ticker: TickerData = {
          symbol: data.s,
          price: parseFloat(data.c),
          percentChange: parseFloat(data.P),
        };
        this.tickerSubscribers.forEach(cb => cb(ticker));
      } catch (e) {
        // Silent fail on parse error
      }
    };

    this.wsTicker.onclose = () => { 
        this.wsTicker = null;
        // Reconnect after 5s
        setTimeout(() => this.connectTicker(symbol), 5000); 
    };
  }

  subscribeTicker(callback: TickerCallback) {
    this.tickerSubscribers.push(callback);
    return () => { this.tickerSubscribers = this.tickerSubscribers.filter(cb => cb !== callback); };
  }

  // --- WebSocket Streaming for Klines ---
  
  connectSpotStream(streams: string[]) {
    if (this.wsSpot) {
      this.wsSpot.close();
      this.wsSpot = null;
    }
    const streamString = streams.join('/');
    this.wsSpot = new WebSocket(`wss://stream.binance.com:443/stream?streams=${streamString}`);
    
    this.wsSpot.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data);
        if (msg.data && msg.data.k) {
          const k = msg.data.k;
          // [time, open, high, low, close, volume, closeTime, quoteVol, trades, takerBase, takerQuote, ignore]
          const klineArray: KlineData = [
            k.t, k.o, k.h, k.l, k.c, k.v, k.T, k.q, k.n, k.V, k.Q, k.B
          ];
          this.notifyKline(msg.data.s, k.i, klineArray, 'SPOT');
        }
      } catch (e) { console.error(e) }
    };
  }

  connectFuturesStream(streams: string[]) {
    if (this.wsFutures) {
      this.wsFutures.close();
      this.wsFutures = null;
    }
    const streamString = streams.join('/');
    this.wsFutures = new WebSocket(`wss://fstream.binance.com/stream?streams=${streamString}`);
    
    this.wsFutures.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data);
        if (msg.data && msg.data.k) {
          const k = msg.data.k;
          const klineArray: KlineData = [
            k.t, k.o, k.h, k.l, k.c, k.v, k.T, k.q, k.n, k.V, k.Q, k.B
          ];
          this.notifyKline(msg.data.s, k.i, klineArray, 'FUTURES');
        }
      } catch (e) { console.error(e) }
    };
  }

  subscribeKline(callback: KlineCallback) {
    this.klineSubscribers.push(callback);
    return () => { this.klineSubscribers = this.klineSubscribers.filter(cb => cb !== callback); };
  }

  private notifyKline(symbol: string, interval: string, data: KlineData, type: string) {
    this.klineSubscribers.forEach(cb => cb(symbol, interval, data, type));
  }

  // --- WebSocket Liquidation Stream ---
  connectLiquidationStream(symbol: string = 'btcusdt') {
    if (this.wsLiquidation) return;
    // Liquidation stream is on fstream
    this.wsLiquidation = new WebSocket(`wss://fstream.binance.com/ws/${symbol}@forceOrder`);

    this.wsLiquidation.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data);
        if (msg.e === 'forceOrder') {
          const o = msg.o;
          const eventData: LiquidationEvent = {
            symbol: o.s,
            side: o.S, // SELL = Long Liquidated, BUY = Short Liquidated
            price: parseFloat(o.ap),
            qty: parseFloat(o.q),
            time: msg.E
          };
          this.liquidationSubscribers.forEach(cb => cb(eventData));
        }
      } catch (e) { console.error(e) }
    };

    this.wsLiquidation.onclose = () => {
        this.wsLiquidation = null;
        setTimeout(() => this.connectLiquidationStream(symbol), 5000);
    }
  }

  subscribeLiquidation(callback: LiquidationCallback) {
    this.liquidationSubscribers.push(callback);
    return () => { this.liquidationSubscribers = this.liquidationSubscribers.filter(cb => cb !== callback); };
  }
}

export const binanceService = new BinanceService();
