import React, { useState } from 'react';
import { AnalysisSignal, SignalSeverity } from '../types';

interface SmartMonitorProps {
  signals: AnalysisSignal[];
  historySignals: AnalysisSignal[];
}

const SmartMonitor: React.FC<SmartMonitorProps> = ({ signals, historySignals }) => {
  const [viewMode, setViewMode] = useState<'live' | 'history'>('live');

  const displaySignals = viewMode === 'live' ? signals : historySignals;

  const renderContent = () => {
     if (displaySignals.length === 0) {
        return (
            <div className="flex flex-col items-center justify-center h-40 text-gray-500 text-sm">
                {viewMode === 'live' 
                    ? '当前市场平稳，暂无重大资金异动' 
                    : '暂无历史记录'
                }
            </div>
        );
     }

     return displaySignals.map((signal, idx) => (
          <div key={`${signal.id}-${idx}`} className="relative pl-6 border-l-2 border-[#2b3139] last:border-l-0 pb-6 last:pb-0">
            {/* Timeline Dot */}
            <div className={`absolute -left-[9px] top-0 w-4 h-4 rounded-full border-2 border-[#1e2329] ${
              signal.severity === SignalSeverity.BULLISH ? 'bg-[#0ecb81]' : 
              signal.severity === SignalSeverity.BEARISH ? 'bg-[#f6465d]' : 'bg-gray-500'
            }`}></div>

            <div className="flex flex-col gap-1">
              {/* Header */}
              <div className="flex flex-wrap items-center gap-2 mb-1">
                <span className="bg-[#2b3139] text-gray-300 text-xs px-1.5 py-0.5 rounded font-mono">
                  {signal.timestamp}
                </span>
                {signal.price && (
                    <span className="text-gray-400 text-xs font-mono">
                       @ ${signal.price.toLocaleString()}
                    </span>
                )}
                 <span className={`text-xs font-bold px-1.5 py-0.5 rounded ${
                   signal.type === 'FUTURES' ? 'bg-blue-900 text-blue-200' : 'bg-orange-900 text-orange-200'
                 }`}>
                  {signal.type === 'FUTURES' ? '合约' : '现货'}
                </span>
              </div>

              {/* Title */}
              <h3 className="text-gray-100 font-bold text-base leading-tight">
                {signal.title}
              </h3>

              {/* Message */}
              <p className="text-gray-400 text-sm leading-relaxed mt-1">
                {signal.message}
              </p>

              {/* Tags */}
              <div className="flex flex-wrap gap-2 mt-2">
                {signal.tags.map(tag => (
                  <span key={tag} className={`text-xs px-2 py-1 rounded border ${
                    signal.severity === SignalSeverity.BULLISH 
                      ? 'border-[#0ecb81]/30 text-[#0ecb81] bg-[#0ecb81]/10' 
                      : 'border-[#f6465d]/30 text-[#f6465d] bg-[#f6465d]/10'
                  }`}>
                    {tag}
                  </span>
                ))}
              </div>
            </div>
          </div>
        ));
  };

  return (
    <div className="bg-[#1e2329] rounded-lg border border-[#2b3139] shadow-lg flex flex-col h-full max-h-[600px]">
      {/* Header */}
      <div className="p-4 border-b border-[#2b3139] flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 bg-[#161a1e]">
        <div className="flex items-center gap-4">
             <h2 className="text-lg font-bold text-gray-100 flex items-center gap-2">
              {viewMode === 'live' && (
                <span className="relative flex h-3 w-3">
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-red-400 opacity-75"></span>
                    <span className="relative inline-flex rounded-full h-3 w-3 bg-red-500"></span>
                </span>
              )}
              {viewMode === 'live' ? '智能监控' : '历史记录'}
            </h2>
            
            {/* Toggle */}
            <div className="flex bg-[#2b3139] rounded p-1">
                <button 
                  onClick={() => setViewMode('live')}
                  className={`px-3 py-1 text-xs rounded transition-all ${
                    viewMode === 'live' ? 'bg-[#474d57] text-white shadow-sm' : 'text-gray-400 hover:text-gray-200'
                  }`}
                >
                  实时
                </button>
                <button 
                  onClick={() => setViewMode('history')}
                  className={`px-3 py-1 text-xs rounded transition-all ${
                    viewMode === 'history' ? 'bg-[#474d57] text-white shadow-sm' : 'text-gray-400 hover:text-gray-200'
                  }`}
                >
                  历史
                </button>
            </div>
        </div>
        
        <span className="text-xs text-gray-500">
           {viewMode === 'live' ? '实时扫描中...' : `已存档 ${historySignals.length} 条`}
        </span>
      </div>

      <div className="overflow-y-auto p-4 space-y-6 custom-scrollbar flex-1">
        {renderContent()}
        
        {viewMode === 'history' && displaySignals.length > 0 && (
            <div className="text-center text-xs text-gray-600 pt-4 border-t border-[#2b3139] border-dashed">
                系统仅保留最近 100 条高价值预警
            </div>
        )}
      </div>
    </div>
  );
};

export default SmartMonitor;