
import React, { useState, useMemo } from 'react';
import { AnalysisSignal, SignalSeverity } from '../types';

interface SmartMonitorProps {
  signals: AnalysisSignal[];
  historySignals: AnalysisSignal[];
  onSignalClick: (timestamp: number) => void;
}

const StarRating = ({ score }: { score: number }) => (
    <div className="flex gap-0.5">
        {[...Array(5)].map((_, i) => (
            <svg key={i} width="10" height="10" viewBox="0 0 24 24" fill={i < score ? "#f0b90b" : "#4b5563"} className="transition-colors">
                <path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z" />
            </svg>
        ))}
    </div>
);

// Sentiment Dashboard Component
const SentimentGauge = ({ signals }: { signals: AnalysisSignal[] }) => {
    // Calculate Weighted Sentiment
    const sentimentScore = useMemo(() => {
        if (signals.length === 0) return 50; // Neutral
        
        let totalScore = 0;
        let maxPossible = 0;

        signals.forEach(s => {
            const weight = s.score;
            maxPossible += weight;
            if (s.severity === SignalSeverity.BULLISH) totalScore += weight;
            else if (s.severity === SignalSeverity.BEARISH) totalScore -= weight;
        });

        // Normalize to 0-100 range (50 is neutral)
        // If totalScore is positive, we lean right (50-100). If negative, lean left (0-50).
        // Cap impact to avoid extreme swings from single signals
        const normalized = Math.min(Math.max((totalScore / 15) * 50 + 50, 0), 100); 
        return normalized;
    }, [signals]);

    const getSentimentLabel = (score: number) => {
        if (score >= 75) return { text: "极度贪婪", color: "text-[#0ecb81]" };
        if (score >= 60) return { text: "看多", color: "text-[#0ecb81]" };
        if (score <= 25) return { text: "极度恐慌", color: "text-[#f6465d]" };
        if (score <= 40) return { text: "看空", color: "text-[#f6465d]" };
        return { text: "中性震荡", color: "text-gray-400" };
    };

    const label = getSentimentLabel(sentimentScore);

    return (
        <div className="bg-[#161a1e] p-3 rounded mb-4 border border-[#2b3139]">
            <div className="flex justify-between items-center mb-2">
                <span className="text-xs text-gray-400 font-bold">宏观情绪仪表盘</span>
                <span className={`text-xs font-bold ${label.color}`}>{label.text}</span>
            </div>
            <div className="relative h-2 bg-[#2b3139] rounded-full overflow-hidden">
                <div className="absolute top-0 bottom-0 left-0 bg-gradient-to-r from-[#f6465d] via-gray-500 to-[#0ecb81] w-full opacity-30"></div>
                {/* Pointer */}
                <div 
                    className="absolute top-0 bottom-0 w-1 bg-white shadow-[0_0_8px_rgba(255,255,255,0.8)] transition-all duration-500 ease-out"
                    style={{ left: `${sentimentScore}%` }}
                ></div>
            </div>
            <div className="flex justify-between text-[10px] text-gray-600 mt-1 font-mono">
                <span>Bearish</span>
                <span>Bullish</span>
            </div>
        </div>
    );
};

const SmartMonitor: React.FC<SmartMonitorProps> = ({ signals, historySignals, onSignalClick }) => {
  const [viewMode, setViewMode] = useState<'live' | 'history'>('live');
  const [minScore, setMinScore] = useState<number>(1);
  const [filterType, setFilterType] = useState<string>('ALL'); // ALL, BULLISH, BEARISH

  const rawSignals = viewMode === 'live' ? signals : historySignals;

  const displaySignals = useMemo(() => {
    return rawSignals.filter(s => {
        if (s.score < minScore) return false;
        if (filterType === 'BULLISH' && s.severity !== SignalSeverity.BULLISH) return false;
        if (filterType === 'BEARISH' && s.severity !== SignalSeverity.BEARISH) return false;
        return true;
    });
  }, [rawSignals, minScore, filterType]);

  const renderContent = () => {
     if (displaySignals.length === 0) {
        return (
            <div className="flex flex-col items-center justify-center h-40 text-gray-500 text-sm gap-2">
                <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1" className="text-gray-600">
                    <circle cx="12" cy="12" r="10"></circle>
                    <line x1="12" y1="8" x2="12" y2="12"></line>
                    <line x1="12" y1="16" x2="12.01" y2="16"></line>
                </svg>
                {viewMode === 'live' ? '暂无实时信号' : '暂无历史记录'}
            </div>
        );
     }

     return displaySignals.map((signal, idx) => (
          <div 
            key={`${signal.id}-${idx}`} 
            onClick={() => onSignalClick(signal.unixtime)}
            className={`relative pl-6 border-l-2 last:pb-0 pb-6 cursor-pointer group hover:bg-[#2b3139]/30 transition-colors p-2 rounded-r
            ${signal.severity === SignalSeverity.BULLISH ? 'border-[#0ecb81]/20' : 
              signal.severity === SignalSeverity.BEARISH ? 'border-[#f6465d]/20' : 'border-gray-700'}
          `}>
            {/* Timeline Dot */}
            <div className={`absolute -left-[9px] top-2 w-4 h-4 rounded-full border-2 border-[#1e2329] shadow-sm z-10 transition-transform group-hover:scale-110
              ${signal.severity === SignalSeverity.BULLISH ? 'bg-[#0ecb81]' : 
                signal.severity === SignalSeverity.BEARISH ? 'bg-[#f6465d]' : 'bg-gray-500'}
            `}></div>

            <div className="flex flex-col gap-1">
              <div className="flex flex-wrap items-center gap-2 mb-1">
                <span className="text-gray-400 text-xs font-mono">{signal.timestamp}</span>
                <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded border ${
                   signal.type === 'FUTURES' ? 'bg-blue-900/30 text-blue-200 border-blue-800' : 
                   signal.type === 'SPOT' ? 'bg-orange-900/30 text-orange-200 border-orange-800' :
                   signal.type === 'DEPTH' ? 'bg-purple-900/30 text-purple-200 border-purple-800' :
                   signal.type === 'LIQUIDATION' ? 'bg-red-900/30 text-red-200 border-red-800' :
                   'bg-gray-700 text-gray-300 border-gray-600'
                 }`}>
                  {signal.type === 'FUTURES' ? '合约' : signal.type === 'SPOT' ? '现货' : signal.type === 'DEPTH' ? '深度' : signal.type === 'LIQUIDATION' ? '爆仓' : '技术'}
                </span>
                <StarRating score={signal.score} />
              </div>

              <div className="flex justify-between items-start">
                  <h3 className={`text-sm font-bold leading-tight group-hover:underline ${
                      signal.score >= 4 ? 'text-[#f0b90b]' : 'text-gray-200'
                  }`}>
                    {signal.title}
                  </h3>
                  {signal.price && (
                    <span className="text-xs text-gray-500 font-mono">
                       ${signal.price.toLocaleString()}
                    </span>
                  )}
              </div>

              <p className="text-gray-400 text-xs leading-relaxed mt-1">
                {signal.message}
              </p>

              <div className="flex flex-wrap gap-2 mt-2">
                {signal.tags.map(tag => (
                  <span key={tag} className="text-[10px] px-1.5 py-0.5 rounded border border-gray-700 text-gray-500 bg-[#2b3139]">
                    #{tag}
                  </span>
                ))}
              </div>
            </div>
          </div>
        ));
  };

  return (
    <div className="bg-[#1e2329] rounded-lg border border-[#2b3139] shadow-lg flex flex-col h-full max-h-[650px]">
      <div className="p-4 border-b border-[#2b3139] bg-[#161a1e]">
        <div className="flex justify-between items-center mb-3">
             <h2 className="text-lg font-bold text-gray-100 flex items-center gap-2">
              <span className="text-[#f0b90b]">⚡</span>
              智能监控
            </h2>
            
            <div className="flex bg-[#2b3139] rounded p-0.5">
                <button onClick={() => setViewMode('live')} className={`px-3 py-1 text-xs rounded transition-all ${viewMode === 'live' ? 'bg-[#474d57] text-white' : 'text-gray-400'}`}>实时</button>
                <button onClick={() => setViewMode('history')} className={`px-3 py-1 text-xs rounded transition-all ${viewMode === 'history' ? 'bg-[#474d57] text-white' : 'text-gray-400'}`}>历史</button>
            </div>
        </div>
        
        {/* New Gauge Component */}
        <SentimentGauge signals={rawSignals.slice(0, 10)} />

        <div className="flex flex-wrap gap-2 items-center text-xs">
            <div className="flex items-center gap-1 bg-[#2b3139] px-2 py-1 rounded border border-[#363c45]">
                <span className="text-gray-400">最低评级:</span>
                <select 
                    value={minScore} 
                    onChange={(e) => setMinScore(Number(e.target.value))}
                    className="bg-transparent text-white outline-none font-bold cursor-pointer"
                >
                    <option value={1}>1星+</option>
                    <option value={3}>3星+ (重要)</option>
                    <option value={4}>4星+ (核心)</option>
                </select>
            </div>

            <div className="flex gap-1">
                <button 
                    onClick={() => setFilterType('ALL')}
                    className={`px-2 py-1 rounded border ${filterType === 'ALL' ? 'bg-gray-600 text-white border-gray-500' : 'border-[#363c45] text-gray-400'}`}
                >全部</button>
                <button 
                    onClick={() => setFilterType('BULLISH')}
                    className={`px-2 py-1 rounded border ${filterType === 'BULLISH' ? 'bg-[#0ecb81]/20 text-[#0ecb81] border-[#0ecb81]/50' : 'border-[#363c45] text-gray-400'}`}
                >看多</button>
                <button 
                    onClick={() => setFilterType('BEARISH')}
                    className={`px-2 py-1 rounded border ${filterType === 'BEARISH' ? 'bg-[#f6465d]/20 text-[#f6465d] border-[#f6465d]/50' : 'border-[#363c45] text-gray-400'}`}
                >看空</button>
            </div>
        </div>
      </div>

      <div className="overflow-y-auto p-4 space-y-6 custom-scrollbar flex-1">
        {renderContent()}
      </div>
    </div>
  );
};

export default SmartMonitor;
