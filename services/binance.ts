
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

  // Polling State
  private isPollingMode = false;
  private pollingInterval: any = null;
  private klinePollingInterval: any = null;
  private lastTickerPrice = 0;

  // Track monitored intervals for fallback polling
  private monitoredIntervals: string[] = ['5m', '15m', '30m', '1h', '4h', '1d'];

  // --- Proxy Helper ---
  private async fetchViaProxy(targetUrl: string): Promise<any> {
    const timestamp = Date.now(); // Prevent caching
    try {
      // 1. Cloudflare Functions Proxy (First Choice)
      // Append timestamp to prevent aggressive CDN caching
      const proxyUrl = `/api/proxy?url=${encodeURIComponent(targetUrl)}&t=${timestamp}`;
      const res = await fetch(proxyUrl);
      const contentType = res.headers.get("content-type");
      if (res.ok && contentType && contentType.includes("application/json")) {
          return await res.json();
      }
    } catch (e) { /* Ignore */ }

    try {
       // 2. Public Proxy Fallback
       const proxyUrl = `https://corsproxy.io/?${encodeURIComponent(targetUrl)}`;
       const res = await fetch(proxyUrl);
       if (res.ok) return await res.json();
    } catch (e) { /* Ignore */ }

    try {
        // 3. Direct Fallback
        const directRes = await fetch(targetUrl);
        if (directRes.ok) return await directRes.json();
    } catch (error) {
        // Silent
    }
    return null; 
  }

  // --- REST API Methods ---
  async fetchTicker(symbol: string): Promise<TickerData | null> {
    const url = `https://api.binance.com/api/v3/ticker/24hr?symbol=${symbol.toUpperCase()}`;
    const data = await this.fetchViaProxy(url);
    if (data && data.lastPrice) {
      return {
        symbol: data.symbol,
        price: parseFloat(data.lastPrice),
        percentChange: parseFloat(data.priceChangePercent)
      };
    }
    return null;
  }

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

  async fetchAdvancedData(symbol: string = 'BTCUSDT'): Promise<AdvancedMarketData | null> {
    const oiUrl = `https://fapi.binance.com/fapi/v1/openInterest?symbol=${symbol.toUpperCase()}`;
    const lsUrl = `https://fapi.binance.com/futures/data/globalLongShortAccountRatio?symbol=${symbol.toUpperCase()}&period=5m&limit=1`;
    const premiumUrl = `https://fapi.binance.com/fapi/v1/premiumIndex?symbol=${symbol.toUpperCase()}`;

    const [oiJson, lsJson, premiumJson] = await Promise.all([
        this.fetchViaProxy(oiUrl), 
        this.fetchViaProxy(lsUrl),
        this.fetchViaProxy(premiumUrl)
    ]);

    if (oiJson && oiJson.openInterest && lsJson && Array.isArray(lsJson) && lsJson.length > 0) {
      return {
        openInterest: parseFloat(oiJson.openInterest), 
        longShortRatio: parseFloat(lsJson[0].longShortRatio),
        fundingRate: premiumJson ? parseFloat(premiumJson.lastFundingRate) : 0
      };
    }
    return null;
  }

  // --- Connection Logic (Auto Fallback) ---
  
  connectTicker(symbol: string = 'btcusdt') {
    if (this.wsTicker || this.isPollingMode) return;
    
    // Try WebSocket
    try {
        this.wsTicker = new WebSocket(`wss://stream.binance.com:443/ws/${symbol}@ticker`);
        
        // Watchdog: If no message received in 5s, switch to polling
        const watchdog = setTimeout(() => {
            if (this.lastTickerPrice === 0) {
                console.log("WebSocket inactive, switching to Polling Mode...");
                this.switchToPolling(symbol);
            }
        }, 5000);

        this.wsTicker.onopen = () => {
            console.log("WebSocket Connected");
        };

        this.wsTicker.onmessage = (event) => {
          clearTimeout(watchdog);
          try {
            const data = JSON.parse(event.data);
            const price = parseFloat(data.c);
            this.lastTickerPrice = price;
            const ticker: TickerData = {
              symbol: data.s,
              price: price,
              percentChange: parseFloat(data.P),
            };
            this.tickerSubscribers.forEach(cb => cb(ticker));
          } catch (e) { }
        };

        this.wsTicker.onerror = () => {
             console.log("WebSocket Error, switching to Polling Mode...");
             this.switchToPolling(symbol);
        };

        this.wsTicker.onclose = () => { 
            this.wsTicker = null;
            if (!this.isPollingMode) setTimeout(() => this.connectTicker(symbol), 3000); 
        };
    } catch (e) {
        this.switchToPolling(symbol);
    }
  }

  // Fallback: Use HTTP Proxy to poll data if WS fails (e.g. blocked by firewall)
  private switchToPolling(symbol: string) {
      if (this.isPollingMode) return;
      this.isPollingMode = true;
      if (this.wsTicker) { this.wsTicker.close(); this.wsTicker = null; }
      if (this.wsSpot) { this.wsSpot.close(); this.wsSpot = null; }
      if (this.wsFutures) { this.wsFutures.close(); this.wsFutures = null; }

      console.log("⚠️ Starting Polling Mode (Proxy Fallback for Ticker & Klines)");

      // 1. Poll Ticker every 3s
      this.pollingInterval = setInterval(async () => {
          const ticker = await this.fetchTicker(symbol);
          if (ticker) {
              this.tickerSubscribers.forEach(cb => cb(ticker));
          }
      }, 3000);

      // 2. Poll Klines for Tables every 6s (Batch Request)
      // This ensures the Flow Table updates even if WS is blocked
      this.klinePollingInterval = setInterval(async () => {
          // Fetch limit 2 to get the latest closed and current open candle
          const limit = 2;
          
          // Execute requests in parallel but throttle slightly to avoid proxy limits if needed
          const fetchAll = async () => {
             const spotPromises = this.monitoredIntervals.map(i => this.fetchSpotKlines(symbol, i, limit));
             const futuresPromises = this.monitoredIntervals.map(i => this.fetchFuturesKlines(symbol, i, limit));

             const [spotResults, futuresResults] = await Promise.all([
                 Promise.all(spotPromises),
                 Promise.all(futuresPromises)
             ]);

             // Process Spot
             spotResults.forEach((data, idx) => {
                 if (data && data.length > 0) {
                     const interval = this.monitoredIntervals[idx];
                     // Notify subscribers for each updated candle
                     data.forEach(k => this.notifyKline(symbol.toUpperCase(), interval, k, 'SPOT'));
                 }
             });

             // Process Futures
             futuresResults.forEach((data, idx) => {
                 if (data && data.length > 0) {
                     const interval = this.monitoredIntervals[idx];
                     data.forEach(k => this.notifyKline(symbol.toUpperCase(), interval, k, 'FUTURES'));
                 }
             });
          };

          fetchAll();
      }, 6000); // 6 seconds interval for klines

      // Trigger initial fetch immediately
      this.fetchTicker(symbol).then(t => t && this.tickerSubscribers.forEach(cb => cb(t)));
  }

  subscribeTicker(callback: TickerCallback) {
    this.tickerSubscribers.push(callback);
    return () => { this.tickerSubscribers = this.tickerSubscribers.filter(cb => cb !== callback); };
  }

  // --- Klines Streaming ---
  
  connectSpotStream(streams: string[]) {
    // Extract intervals from stream names like 'btcusdt@kline_1h'
    this.monitoredIntervals = streams.map(s => s.split('_')[1]);
    
    if (this.isPollingMode) return; 

    if (this.wsSpot) { this.wsSpot.close(); this.wsSpot = null; }
    
    try {
        const streamString = streams.join('/');
        this.wsSpot = new WebSocket(`wss://stream.binance.com:443/stream?streams=${streamString}`);
        this.wsSpot.onmessage = (event) => this.handleKlineMessage(event, 'SPOT');
        this.wsSpot.onerror = () => {}; 
    } catch(e) {}
  }

  connectFuturesStream(streams: string[]) {
    // Futures intervals are same as spot usually
    if (this.isPollingMode) return;
    
    if (this.wsFutures) { this.wsFutures.close(); this.wsFutures = null; }
    try {
        const streamString = streams.join('/');
        this.wsFutures = new WebSocket(`wss://fstream.binance.com/stream?streams=${streamString}`);
        this.wsFutures.onmessage = (event) => this.handleKlineMessage(event, 'FUTURES');
    } catch(e) {}
  }

  private handleKlineMessage(event: MessageEvent, type: string) {
      try {
        const msg = JSON.parse(event.data);
        if (msg.data && msg.data.k) {
          const k = msg.data.k;
          const klineArray: KlineData = [
            k.t, k.o, k.h, k.l, k.c, k.v, k.T, k.q, k.n, k.V, k.Q, k.B
          ];
          this.notifyKline(msg.data.s, k.i, klineArray, type);
        }
      } catch (e) { }
  }

  subscribeKline(callback: KlineCallback) {
    this.klineSubscribers.push(callback);
    return () => { this.klineSubscribers = this.klineSubscribers.filter(cb => cb !== callback); };
  }

  private notifyKline(symbol: string, interval: string, data: KlineData, type: string) {
    this.klineSubscribers.forEach(cb => cb(symbol, interval, data, type));
  }

  // --- Liquidation Stream ---
  connectLiquidationStream(symbol: string = 'btcusdt') {
     if (this.isPollingMode) return;
     if (this.wsLiquidation) return;
     try {
         this.wsLiquidation = new WebSocket(`wss://fstream.binance.com/ws/${symbol}@forceOrder`);
         this.wsLiquidation.onmessage = (event) => {
          try {
            const msg = JSON.parse(event.data);
            if (msg.e === 'forceOrder') {
              const o = msg.o;
              const eventData: LiquidationEvent = {
                symbol: o.s, side: o.S, price: parseFloat(o.ap), qty: parseFloat(o.q), time: msg.E
              };
              this.liquidationSubscribers.forEach(cb => cb(eventData));
            }
          } catch (e) { }
        };
     } catch(e) {}
  }

  subscribeLiquidation(callback: LiquidationCallback) {
    this.liquidationSubscribers.push(callback);
    return () => { this.liquidationSubscribers = this.liquidationSubscribers.filter(cb => cb !== callback); };
  }
}

export const binanceService = new BinanceService();
