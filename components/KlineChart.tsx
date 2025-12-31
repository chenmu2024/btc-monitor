
import React, { useEffect, useRef } from 'react';
import { createChart, ColorType, IChartApi, ISeriesApi, SeriesMarker, Time } from 'lightweight-charts';
import { KlineData, AnalysisSignal, SignalSeverity } from '../types';
import { calculateVWAP } from '../services/analysis';

interface KlineChartProps {
  data: KlineData[];
  interval: string;
  onIntervalChange: (interval: string) => void;
  signals: AnalysisSignal[];
  focusTimestamp: number | null; // New prop for interaction
}

const INTERVALS = ['5m', '15m', '1h', '4h', '1d', '1w', '1M'];

const calculateSMA = (data: KlineData[], period: number) => {
  const result = [];
  for (let i = 0; i < data.length; i++) {
    if (i < period - 1) continue;
    let sum = 0;
    for (let j = 0; j < period; j++) {
      sum += parseFloat(data[i - j][4]);
    }
    result.push({
      time: data[i][0] / 1000 as Time,
      value: sum / period,
    });
  }
  return result;
};

// Calculate Rolling Session VWAP for the chart series
const calculateVWAPSeries = (data: KlineData[]) => {
    let cumVol = 0;
    let cumVolPrice = 0;
    return data.map(k => {
        const high = parseFloat(k[2]);
        const low = parseFloat(k[3]);
        const close = parseFloat(k[4]);
        const vol = parseFloat(k[7]);
        const typicalPrice = (high + low + close) / 3;

        cumVol += vol;
        cumVolPrice += (typicalPrice * vol);
        
        return {
            time: k[0] / 1000 as Time,
            value: cumVol > 0 ? cumVolPrice / cumVol : 0
        };
    });
};

const KlineChart: React.FC<KlineChartProps> = ({ data, interval, onIntervalChange, signals, focusTimestamp }) => {
  const chartContainerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const candlestickSeriesRef = useRef<ISeriesApi<"Candlestick"> | null>(null);
  const ma50SeriesRef = useRef<ISeriesApi<"Line"> | null>(null);
  const vwapSeriesRef = useRef<ISeriesApi<"Line"> | null>(null);

  useEffect(() => {
    if (!chartContainerRef.current) return;

    const chart = createChart(chartContainerRef.current, {
      layout: {
        background: { type: ColorType.Solid, color: '#1e2329' },
        textColor: '#9ca3af',
        fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif',
      },
      grid: {
        vertLines: { color: '#2b3139', visible: true },
        horzLines: { color: '#2b3139', visible: true },
      },
      width: chartContainerRef.current.clientWidth,
      height: 500,
      timeScale: {
        timeVisible: true,
        secondsVisible: false,
        borderColor: '#2b3139',
      },
    });

    chart.priceScale('right').applyOptions({ borderColor: '#2b3139', visible: true });

    const candlestickSeries = chart.addCandlestickSeries({
      upColor: '#0ecb81',
      downColor: '#f6465d',
      borderVisible: false,
      wickUpColor: '#0ecb81',
      wickDownColor: '#f6465d',
    });

    const ma50Series = chart.addLineSeries({ color: '#22d3ee', lineWidth: 1, title: 'MA50' });
    const vwapSeries = chart.addLineSeries({ color: '#f0b90b', lineWidth: 2, lineStyle: 2, title: 'VWAP (Session)' });

    chartRef.current = chart;
    candlestickSeriesRef.current = candlestickSeries;
    ma50SeriesRef.current = ma50Series;
    vwapSeriesRef.current = vwapSeries;

    const handleResize = () => {
      if (chartContainerRef.current) {
        chart.applyOptions({ width: chartContainerRef.current.clientWidth });
      }
    };
    window.addEventListener('resize', handleResize);
    return () => {
      window.removeEventListener('resize', handleResize);
      chart.remove();
    };
  }, []);

  // Update Data
  useEffect(() => {
    if (!data || data.length === 0) return;
    
    const formattedData = data.map(k => ({
      time: k[0] / 1000 as Time,
      open: parseFloat(k[1]),
      high: parseFloat(k[2]),
      low: parseFloat(k[3]),
      close: parseFloat(k[4]),
    }));

    candlestickSeriesRef.current?.setData(formattedData);
    ma50SeriesRef.current?.setData(calculateSMA(data, 50));
    vwapSeriesRef.current?.setData(calculateVWAPSeries(data));

    // Render Signals as Markers
    if (candlestickSeriesRef.current && signals.length > 0) {
        // Only show markers that are within the loaded data range
        const startTime = formattedData[0].time as number;
        const endTime = formattedData[formattedData.length - 1].time as number;

        const markers: SeriesMarker<Time>[] = signals
            .filter(sig => sig.unixtime >= startTime && sig.unixtime <= endTime)
            .map(sig => {
            const isBullish = sig.severity === SignalSeverity.BULLISH;
            return {
                time: sig.unixtime as Time, 
                position: isBullish ? 'belowBar' : 'aboveBar',
                color: isBullish ? '#0ecb81' : '#f6465d',
                shape: isBullish ? 'arrowUp' : 'arrowDown',
                text: sig.score >= 4 ? '★' + sig.tags[0] : undefined, 
                size: sig.score >= 4 ? 2 : 1
            };
        });
        candlestickSeriesRef.current.setMarkers(markers);
    }

  }, [data, signals]);

  // Handle Jump to Timestamp
  useEffect(() => {
    if (focusTimestamp && chartRef.current && data.length > 0) {
        // Find the index of the candle close to the timestamp
        // We use a small range because kline open time might slightly differ from signal time if signal is intra-candle
        const timeScale = chartRef.current.timeScale();
        
        // Logical range logic: 
        // We want to center the specific candle.
        // We can't directly use scrollToTime efficiently in all versions, 
        // so we set the visible range to [timestamp - buffer, timestamp + buffer]
        
        // Approximate visible range (e.g. 50 candles)
        const range = 50 * (interval === '1h' ? 3600 : interval === '15m' ? 900 : 300);
        
        timeScale.setVisibleRange({
            from: (focusTimestamp - range) as Time,
            to: (focusTimestamp + range) as Time
        });
    }
  }, [focusTimestamp, data]);

  return (
    <div className="bg-[#1e2329] rounded-lg border border-[#2b3139] shadow-lg p-4 mb-6 relative">
      <div className="flex flex-wrap justify-between items-center mb-4 border-b border-[#2b3139] pb-2 gap-2">
        <h2 className="text-gray-100 font-bold flex items-center gap-2">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-[#f0b90b]"><path d="M3 3v18h18"/><path d="M18.7 8l-5.1 5.2-2.8-2.7L7 14.3"/></svg>
            资金K线信号图 (含VWAP)
        </h2>
        <div className="flex gap-1 bg-[#161a1e] p-1 rounded-lg">
          {INTERVALS.map(int => (
            <button
              key={int}
              onClick={() => onIntervalChange(int)}
              className={`px-3 py-1 rounded text-xs font-medium transition-all ${
                interval === int 
                  ? 'bg-[#2b3139] text-[#f0b90b]' 
                  : 'text-gray-400 hover:text-gray-200'
              }`}
            >
              {int}
            </button>
          ))}
        </div>
      </div>
      <div ref={chartContainerRef} className="w-full h-[500px]" />
    </div>
  );
};

export default KlineChart;
