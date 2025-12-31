import { TickerData, KlineData, AdvancedMarketData } from '../types';

type TickerCallback = (data: TickerData) => void;
type KlineCallback = (symbol: string, interval: string, data: KlineData, type: string) => void;

class BinanceService {
  private wsTicker: WebSocket | null = null;
  private wsSpot: WebSocket | null = null;
  private wsFutures: WebSocket | null = null;
  
  private tickerSubscribers: TickerCallback[] = [];
  private klineSubscribers: KlineCallback[] = [];

  // --- Proxy Helper ---
  private async fetchViaProxy(targetUrl: string): Promise<any> {
    // Cloudflare Pages maps 'functions/api/proxy.js' to '/api/proxy'
    const proxyUrl = `/api/proxy?url=${encodeURIComponent(targetUrl)}`;
    
    try {
        const res = await fetch(proxyUrl);
        
        // If 404, it means the backend function is not running (e.g., local dev without wrangler)
        if (res.status === 404) {
            console.warn('Proxy endpoint not found (404). If you are running locally, ensure you use "wrangler pages dev" or have the CORS plugin enabled for direct fallback.');
            // Fallback: Try direct fetch (works if CORS plugin is active)
            const directRes = await fetch(targetUrl);
            if (!directRes.ok) throw new Error(`Direct fetch failed: ${directRes.status}`);
            return directRes.json();
        }

        if (!res.ok) {
          throw new Error(`Proxy fetch failed: ${res.statusText}`);
        }
        return res.json();
    } catch (error) {
        console.error('Data fetch error:', error);
        return null; // Return null to prevent app crash
    }
  }

  // --- WebSocket Logic ---
  
  connectTicker(symbol: string = 'btcusdt') {
    if (this.wsTicker) return;
    this.wsTicker = new WebSocket(`wss://stream.binance.com:9443/ws/${symbol}@ticker`);
    this.wsTicker.onmessage = (event) => {
      const data = JSON.parse(event.data);
      const ticker: TickerData = {
        symbol: data.s,
        price: parseFloat(data.c),
        percentChange: parseFloat(data.P),
      };
      this.tickerSubscribers.forEach(cb => cb(ticker));
    };
    this.wsTicker.onclose = () => { 
        this.wsTicker = null;
        setTimeout(() => this.connectTicker(symbol), 5000); 
    };
  }

  subscribeTicker(callback: TickerCallback) {
    this.tickerSubscribers.push(callback);
    return () => { this.tickerSubscribers = this.tickerSubscribers.filter(cb => cb !== callback); };
  }

  // --- REST API via Proxy ---

  async fetchSpotKlines(symbol: string, interval: string, limit: number = 1000, endTime?: number): Promise<KlineData[]> {
    let url = `https://api.binance.com/api/v3/klines?symbol=${symbol.toUpperCase()}&interval=${interval}&limit=${limit}`;
    if (endTime) {
      url += `&endTime=${endTime}`;
    }
    const data = await this.fetchViaProxy(url);
    return data || [];
  }

  async fetchFuturesKlines(symbol: string, interval: string, limit: number = 1000, endTime?: number): Promise<KlineData[]> {
    let url = `https://fapi.binance.com/fapi/v1/klines?symbol=${symbol.toUpperCase()}&interval=${interval}&limit=${limit}`;
    if (endTime) {
      url += `&endTime=${endTime}`;
    }
    const data = await this.fetchViaProxy(url);
    return data || [];
  }

  // --- Advanced Data (OI & LS Ratio) ---
  async fetchAdvancedData(symbol: string = 'BTCUSDT'): Promise<AdvancedMarketData | null> {
    const oiUrl = `https://fapi.binance.com/fapi/v1/openInterest?symbol=${symbol.toUpperCase()}`;
    const lsUrl = `https://fapi.binance.com/futures/data/globalLongShortAccountRatio?symbol=${symbol.toUpperCase()}&period=5m&limit=1`;

    const [oiJson, lsJson] = await Promise.all([
      this.fetchViaProxy(oiUrl),
      this.fetchViaProxy(lsUrl)
    ]);

    if (oiJson && lsJson && lsJson.length > 0) {
      return {
        openInterest: parseFloat(oiJson.openInterest), 
        longShortRatio: parseFloat(lsJson[0].longShortRatio),
      };
    }
    return null;
  }

  // --- WebSocket Streaming ---
  
  connectSpotStream(streams: string[]) {
    if (this.wsSpot) this.wsSpot.close();
    const streamString = streams.join('/');
    this.wsSpot = new WebSocket(`wss://stream.binance.com:9443/stream?streams=${streamString}`);
    
    this.wsSpot.onmessage = (event) => {
      const msg = JSON.parse(event.data);
      if (msg.data && msg.data.k) {
        const k = msg.data.k;
        const klineArray: KlineData = [
          k.t, k.o, k.h, k.l, k.c, k.v, k.T, k.q, k.n, k.V, k.Q, k.B
        ];
        this.notifyKline(msg.data.s, k.i, klineArray, 'SPOT');
      }
    };
  }

  connectFuturesStream(streams: string[]) {
    if (this.wsFutures) this.wsFutures.close();
    const streamString = streams.join('/');
    this.wsFutures = new WebSocket(`wss://fstream.binance.com/stream?streams=${streamString}`);
    
    this.wsFutures.onmessage = (event) => {
      const msg = JSON.parse(event.data);
      if (msg.data && msg.data.k) {
        const k = msg.data.k;
        const klineArray: KlineData = [
          k.t, k.o, k.h, k.l, k.c, k.v, k.T, k.q, k.n, k.V, k.Q, k.B
        ];
        this.notifyKline(msg.data.s, k.i, klineArray, 'FUTURES');
      }
    };
  }

  subscribeKline(callback: KlineCallback) {
    this.klineSubscribers.push(callback);
    return () => { this.klineSubscribers = this.klineSubscribers.filter(cb => cb !== callback); };
  }

  private notifyKline(symbol: string, interval: string, data: KlineData, type: string) {
    this.klineSubscribers.forEach(cb => cb(symbol, interval, data, type));
  }
}

export const binanceService = new BinanceService();