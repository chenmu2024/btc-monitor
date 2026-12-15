
import React, { useEffect, useState, useRef } from 'react';
import { binanceService } from './services/binance';
import FlowTable from './components/FlowTable';
import SmartMonitor from './components/SmartMonitor';
import AnalysisGuide from './components/AnalysisGuide';
import KlineChart from './components/KlineChart';
import MacdPanel from './components/MacdPanel';
import { analyzeMarket } from './services/analysis';
import { FlowDataRow, TickerData, KlineData, AnalysisSignal, AdvancedMarketData, OrderBookData, LiquidationEvent } from './types';
import { getValueColor } from './utils';

const BitcoinIcon = () => (
  <svg width="24" height="24" viewBox="0 0 32 32" fill="currentColor">
    <path d="M16 32C7.163 32 0 24.837 0 16S7.163 0 16 0s16 7.163 16 16-7.163 16-16 16zm7.361-19.782c.288-1.923-.846-2.956-2.285-3.64l.467-1.873-1.815-.452-.455 1.823c-.477-.119-.968-.225-1.46-.328l.458-1.83-1.815-.453-.469 1.876c-.397-.09-.788-.179-1.171-.27l-2.528.632-.544 2.18s1.516.347 1.484.368c.828.207.978.756.953 1.191l-1.353 5.426c.081.021.186.05.302.096-.096-.024-.199-.05-.308-.077l-.968 3.882c-.073.491-.522 1.229-1.362 1.02l-1.49-.372-.98 2.257 2.37.592c.655.163 1.294.336 1.928.494l-.474 1.903 1.815.452.472-1.894c.499.136.985.258 1.465.378l-.47 1.884 1.814.453.477-1.913c3.097.587 5.429.35 6.41-2.454.789-2.256-.039-3.557-1.666-4.406 1.184-.273 2.076-1.052 2.315-2.66zm-4.14 5.795c-.564 2.264-4.381 1.04-5.619.731l1.002-4.017c1.238.309 5.216.92 4.617 3.286zm.56-5.817c-.516 2.067-3.704.954-4.739.696l.908-3.641c1.035.258 4.359.74 3.831 2.945z" />
  </svg>
);

const ROW_CONFIGS = [
  { label: '5分钟', interval: '5m' },
  { label: '15分钟', interval: '15m' },
  { label: '30分钟', interval: '30m' },
  { label: '1小时', interval: '1h' },
  { label: '4小时', interval: '4h' },
  { label: '24小时', interval: '1d' },
  { label: '3天', interval: '1d', isMultiDay: true, days: 3 },
  { label: '7天', interval: '1d', isMultiDay: true, days: 7 },
  { label: '10天', interval: '1d', isMultiDay: true, days: 10 },
  { label: '30天', interval: '1d', isMultiDay: true, days: 30 },
  { label: '90天', interval: '1d', isMultiDay: true, days: 90 },
  { label: '1年', interval: '1d', isMultiDay: true, days: 365 },
  { label: '3年', interval: '1d', isMultiDay: true, days: 1095 },
];

const BTC_CIRCULATING_SUPPLY = 19750000;

const App: React.FC = () => {
  const [ticker, setTicker] = useState<TickerData | null>(null);
  const [spotData, setSpotData] = useState<FlowDataRow[]>([]);
  const [futuresData, setFuturesData] = useState<FlowDataRow[]>([]);
  const [advancedData, setAdvancedData] = useState<AdvancedMarketData | null>(null);
  const [orderBook, setOrderBook] = useState<OrderBookData | null>(null);
  const [signals, setSignals] = useState<AnalysisSignal[]>([]);
  
  // Initialize with localStorage for immediate rendering, then fetch server history
  const [historySignals, setHistorySignals] = useState<AnalysisSignal[]>(() => {
    try {
      const saved = localStorage.getItem('btc_monitor_history');
      return saved ? JSON.parse(saved) : [];
    } catch { return []; }
  });
  
  const [isLoading, setIsLoading] = useState(true);
  const [isLive, setIsLive] = useState(false);
  
  // Interaction State
  const [focusTimestamp, setFocusTimestamp] = useState<number | null>(null);

  const [chartInterval, setChartInterval] = useState('1h');
  const [chartData, setChartData] = useState<KlineData[]>([]);
  const chartIntervalRef = useRef(chartInterval); 
  
  // REFS
  const spotKlinesRef = useRef<Record<string, KlineData[]>>({});
  const futuresKlinesRef = useRef<Record<string, KlineData[]>>({});
  const liquidationsRef = useRef<LiquidationEvent[]>([]);

  // Persistence: Save only to LocalStorage (Server storage is handled by Bot)
  useEffect(() => {
    localStorage.setItem('btc_monitor_history', JSON.stringify(historySignals));
  }, [historySignals]);

  // Load Server History on Mount
  useEffect(() => {
      const fetchServerHistory = async () => {
          try {
              const res = await fetch('/api/history');
              if (res.ok) {
                  const serverHistory = await res.json();
                  if (Array.isArray(serverHistory) && serverHistory.length > 0) {
                      setHistorySignals(prev => {
                          // Merge Strategy: Combine Server + Local, remove duplicates by ID or Title+Time
                          const combined = [...serverHistory, ...prev];
                          const uniqueMap = new Map();
                          combined.forEach(item => {
                              // Create a unique key
                              const key = item.id || `${item.title}-${item.unixtime}`;
                              if (!uniqueMap.has(key)) {
                                  uniqueMap.set(key, item);
                              }
                          });
                          return Array.from(uniqueMap.values()).sort((a, b) => b.unixtime - a.unixtime).slice(0, 100);
                      });
                  }
              }
          } catch (e) {
              console.log("Could not fetch server history, using local only.");
          }
      };
      fetchServerHistory();
  }, []);

  // 1. Periodic Advanced Data
  useEffect(() => {
     const fetchAdvanced = async () => {
         const [adv, depth] = await Promise.all([
             binanceService.fetchAdvancedData(),
             binanceService.fetchOrderBook('BTCUSDT', 50)
         ]);
         if (adv) setAdvancedData(adv);
         if (depth) setOrderBook(depth);
     };
     fetchAdvanced();
     const interval = setInterval(fetchAdvanced, 10000); 
     return () => clearInterval(interval);
  }, []);

  // 2. Logic: Process Rows
  const processRowData = (config: typeof ROW_CONFIGS[0], klinesMap: Record<string, KlineData[]>, currentPrice: number): FlowDataRow => {
    const { label, interval, isMultiDay, days } = config;
    const klines = klinesMap[interval] || [];
    
    const emptyRow: FlowDataRow = {
      timeLabel: label, inflow: 0, outflow: 0, netInflow: 0, 
      netInflowChangePercent: 0, marketCapRatio: 0, priceChangePercent: 0, 
      interval, isMultiDay, days
    };

    if (klines.length === 0) return emptyRow;

    const calculateStats = (sliceData: KlineData[]) => {
      let inflow = 0;
      let totalVolume = 0;
      let openP = 0;
      sliceData.forEach((kline, index) => {
        if (index === 0) openP = parseFloat(kline[1]);
        const vol = parseFloat(kline[7]);     
        const buyVol = parseFloat(kline[10]); 
        totalVolume += vol;
        inflow += buyVol;
      });
      return { inflow, totalVolume, openP };
    };

    const countToProcess = (isMultiDay && days) ? days : 1;
    const currentSlice = klines.slice(-countToProcess);
    const currentStats = calculateStats(currentSlice);
    const currentNetInflow = currentStats.inflow - (currentStats.totalVolume - currentStats.inflow);

    let netInflowChangePercent = 0;
    if (klines.length >= countToProcess * 2) {
       const startPrev = -(countToProcess * 2);
       const endPrev = -countToProcess;
       const prevSlice = klines.slice(startPrev, endPrev);
       const prevStats = calculateStats(prevSlice);
       const prevNetInflow = prevStats.inflow - (prevStats.totalVolume - prevStats.inflow);
       if (prevNetInflow !== 0) {
           netInflowChangePercent = ((currentNetInflow - prevNetInflow) / Math.abs(prevNetInflow)) * 100;
       }
    } 

    let effectivePrice = currentPrice;
    if (!effectivePrice) effectivePrice = parseFloat(klines[klines.length - 1][4]);

    let priceChangePercent = 0;
    if (currentStats.openP > 0 && effectivePrice > 0) {
        priceChangePercent = ((effectivePrice - currentStats.openP) / currentStats.openP) * 100;
    }

    const marketCapRatio = (effectivePrice * BTC_CIRCULATING_SUPPLY) > 0 
        ? currentNetInflow / (effectivePrice * BTC_CIRCULATING_SUPPLY) 
        : 0;

    return {
      timeLabel: label,
      inflow: currentStats.inflow,
      outflow: currentStats.totalVolume - currentStats.inflow,
      netInflow: currentNetInflow,
      netInflowChangePercent,
      marketCapRatio,
      priceChangePercent,
      interval,
      isMultiDay,
      days
    };
  };

  const updateTableData = () => {
    const currentPrice = ticker ? ticker.price : 0;
    
    const sRows = ROW_CONFIGS.map(cfg => processRowData(cfg, spotKlinesRef.current, currentPrice));
    const fRows = ROW_CONFIGS.map(cfg => processRowData(cfg, futuresKlinesRef.current, currentPrice));
    
    setSpotData(sRows);
    setFuturesData(fRows);

    if (ticker) {
        const newSignals = analyzeMarket(
            sRows, 
            fRows, 
            ticker, 
            advancedData, 
            orderBook,
            futuresKlinesRef.current,
            spotKlinesRef.current, // Pass the whole ref object which contains '1d', '4h' etc.
            liquidationsRef.current
        );
        
        setSignals(newSignals);

        if (newSignals.length > 0) {
            setHistorySignals(prev => {
                const next = [...prev];
                let changed = false;
                newSignals.forEach(sig => {
                    // Check duplicate by ID
                    if (next.some(h => h.id === sig.id)) return;
                    // Check duplicate by Content + Time (within 30 mins)
                    const isDuplicate = next.some(h => 
                        h.title === sig.title && 
                        Math.abs(sig.unixtime - h.unixtime) < 1800 
                    );
                    if (!isDuplicate) {
                        next.unshift(sig);
                        changed = true;
                    }
                });
                if (changed) return next.slice(0, 100); 
                return prev;
            });
        }
    }
  };

  // 3. Chart History
  useEffect(() => {
    chartIntervalRef.current = chartInterval;
    const fetchChartHistory = async () => {
      const data = await binanceService.fetchSpotKlines('btcusdt', chartInterval, 500);
      if (data && data.length > 0) {
        setChartData(data); 
        spotKlinesRef.current[chartInterval] = data; 
        updateTableData();
      }
    };
    fetchChartHistory();
  }, [chartInterval]);

  // 4. Initial Load
  useEffect(() => {
    binanceService.connectTicker();
    const subTicker = binanceService.subscribeTicker((newTicker) => {
        setTicker(newTicker);
        setIsLive(true);
    });

    const initTableData = async () => {
        const t = await binanceService.fetchTicker('btcusdt');
        if(t) setTicker(t);

        const intervals = ['5m', '15m', '30m', '1h', '4h', '1d'];
        
        // Fetch Spot History
        await Promise.all(intervals.map(async (int) => {
             const limit = int === '1d' ? 365 : 100; // Need more history for Daily (SMA200 etc)
             const data = await binanceService.fetchSpotKlines('btcusdt', int, limit);
             if (data.length > 0) spotKlinesRef.current[int] = data;
        }));

        // Fetch Futures History
        await Promise.all(intervals.map(async (int) => {
             const limit = int === '1d' ? 365 : 100;
             const data = await binanceService.fetchFuturesKlines('btcusdt', int, limit);
             if (data.length > 0) futuresKlinesRef.current[int] = data;
        }));
        
        setIsLoading(false);
        updateTableData();
    };

    initTableData();
    return () => subTicker();
  }, []);

  useEffect(() => {
     if(!isLoading) updateTableData();
  }, [ticker, isLoading, advancedData, orderBook]);

  // 5. WebSocket (Klines + Liquidation)
  useEffect(() => {
    if (isLoading) return;
    const intervals = ['5m', '15m', '30m', '1h', '4h', '1d'];
    
    binanceService.connectSpotStream(intervals.map(i => `btcusdt@kline_${i}`));
    binanceService.connectFuturesStream(intervals.map(i => `btcusdt@kline_${i}`));
    binanceService.connectLiquidationStream('btcusdt');
    
    // Kline Handler
    const handleKlineUpdate = (symbol: string, interval: string, data: KlineData, type: string) => {
       const targetRef = type === 'FUTURES' ? futuresKlinesRef : spotKlinesRef;
       
       if (!targetRef.current[interval]) {
           targetRef.current[interval] = [data];
       } else {
           const list = targetRef.current[interval];
           const lastIdx = list.length - 1;
           const lastKline = list[lastIdx];
           
           if (data[0] === lastKline[0]) {
               list[lastIdx] = data; 
           } else if (data[0] > lastKline[0]) {
               list.push(data); 
               // Keep buffer size manageable but enough for indicators
               if (list.length > 500) list.shift();
           }
       }
       
       if (type === 'SPOT' && interval === chartIntervalRef.current) {
         setChartData(prev => {
            if (prev.length === 0) return [data];
            const next = [...prev];
            const lastIdx = next.length - 1;
            if (next[lastIdx][0] === data[0]) next[lastIdx] = data;
            else if (data[0] > next[lastIdx][0]) next.push(data);
            return next;
         });
       }
    };

    // Liquidation Handler
    const handleLiquidation = (liq: LiquidationEvent) => {
        liquidationsRef.current.push(liq);
        // Keep only last 5 minutes of liquidations in memory to avoid overflow
        const cutoff = Date.now() - 300000;
        if (liquidationsRef.current.length > 200 || liquidationsRef.current[0].time < cutoff) {
             liquidationsRef.current = liquidationsRef.current.filter(l => l.time > cutoff);
        }
    };
    
    const unsubKline = binanceService.subscribeKline(handleKlineUpdate);
    const unsubLiq = binanceService.subscribeLiquidation(handleLiquidation);

    return () => {
        unsubKline();
        unsubLiq();
    };
  }, [isLoading]);

  return (
    <div className="min-h-screen bg-[#0b0e11] p-4 md:p-8 flex flex-col">
      <div className="max-w-7xl mx-auto w-full mb-6">
        <div className="flex flex-col md:flex-row justify-between items-center bg-[#1e2329] p-4 rounded-lg border border-[#2b3139]">
          <div className="flex items-center gap-4">
            <div className="text-[#f0b90b] bg-[#2b3139] p-2 rounded-full"><BitcoinIcon /></div>
            <div>
              <h1 className="text-xl font-bold text-gray-100 flex items-center gap-2">
                BTC / USDT 资金智能监控
                {isLive && <span className="flex h-2 w-2 relative">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-green-400 opacity-75"></span>
                  <span className="relative inline-flex rounded-full h-2 w-2 bg-green-500"></span>
                </span>}
              </h1>
              <div className="flex gap-4 mt-1 text-xs text-gray-400">
                <span>持仓量(OI): {advancedData ? formatLargeNumber(advancedData.openInterest) : '--'}</span>
                <span>多空比: {advancedData ? advancedData.longShortRatio.toFixed(2) : '--'}</span>
                {advancedData && (
                    <span className={advancedData.fundingRate > 0.01 ? 'text-[#f6465d]' : advancedData.fundingRate < 0 ? 'text-[#0ecb81]' : 'text-gray-400'}>
                        费率: {(advancedData.fundingRate * 100).toFixed(4)}%
                    </span>
                )}
              </div>
            </div>
          </div>
          <div className="text-right">
            <div className={`text-2xl font-mono font-bold ${getValueColor(ticker?.percentChange || 0)}`}>
              {ticker ? `$${ticker.price.toLocaleString()}` : 'Loading...'}
            </div>
            <div className={`text-sm font-medium ${getValueColor(ticker?.percentChange || 0)}`}>
              {ticker ? `${ticker.percentChange > 0 ? '+' : ''}${ticker.percentChange.toFixed(2)}%` : '--'}
            </div>
          </div>
        </div>
      </div>

      <MacdPanel />

      <div className="max-w-7xl mx-auto w-full grid grid-cols-1 lg:grid-cols-3 gap-6 flex-1">
        <div className="lg:col-span-1 flex flex-col gap-6">
          <SmartMonitor 
            signals={signals} 
            historySignals={historySignals} 
            onSignalClick={(ts) => setFocusTimestamp(ts)} 
          />
          <AnalysisGuide />
        </div>
        <div className="lg:col-span-2 flex flex-col gap-6">
           <KlineChart 
             data={chartData} 
             interval={chartInterval} 
             onIntervalChange={setChartInterval} 
             signals={signals}
             focusTimestamp={focusTimestamp}
           />
           <div className="grid grid-cols-1 gap-6">
            <FlowTable title="合约资金 (Futures - Realtime)" icon={<BitcoinIcon />} data={futuresData} />
            <FlowTable title="现货资金 (Spot - Realtime)" icon={<BitcoinIcon />} data={spotData} />
           </div>
        </div>
      </div>

      <div className="max-w-7xl mx-auto w-full mt-8 text-center border-t border-[#2b3139] pt-4">
        <p className="text-xs text-gray-500 font-mono">
            Data Source: Binance Official API (Stream & REST) | Status: {isLive ? 'Live Connected' : 'Connecting...'} | Cloudflare Bot: Active
        </p>
      </div>
    </div>
  );
};

export default App;

function formatLargeNumber(num: number) {
  return (num / 10000).toFixed(2) + '万'; 
}
