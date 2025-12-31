import React from 'react';
import { AnalysisSignal, SignalSeverity } from '../types';

interface SmartMonitorProps {
  signals: AnalysisSignal[];
}

const SmartMonitor: React.FC<SmartMonitorProps> = ({ signals }) => {
  if (signals.length === 0) {
    return (
      <div className="bg-[#1e2329] rounded-lg p-6 text-center text-gray-500 border border-[#2b3139]">
        正在分析市场资金动向...
      </div>
    );
  }

  return (
    <div className="bg-[#1e2329] rounded-lg border border-[#2b3139] shadow-lg flex flex-col h-full max-h-[600px]">
      <div className="p-4 border-b border-[#2b3139] flex justify-between items-center bg-[#161a1e]">
        <h2 className="text-lg font-bold text-gray-100 flex items-center gap-2">
          <span className="relative flex h-3 w-3">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-red-400 opacity-75"></span>
            <span className="relative inline-flex rounded-full h-3 w-3 bg-red-500"></span>
          </span>
          主力资金智能监控
        </h2>
        <span className="text-xs text-gray-400">实时扫描中</span>
      </div>

      <div className="overflow-y-auto p-4 space-y-6 custom-scrollbar">
        {signals.map((signal, idx) => (
          <div key={`${signal.id}-${idx}`} className="relative pl-6 border-l-2 border-[#2b3139] last:border-l-0 pb-2">
            {/* Timeline Dot */}
            <div className={`absolute -left-[9px] top-0 w-4 h-4 rounded-full border-2 border-[#1e2329] ${
              signal.severity === SignalSeverity.BULLISH ? 'bg-[#0ecb81]' : 
              signal.severity === SignalSeverity.BEARISH ? 'bg-[#f6465d]' : 'bg-gray-500'
            }`}></div>

            <div className="flex flex-col gap-1">
              {/* Header */}
              <div className="flex items-center gap-2 mb-1">
                <span className="bg-[#2b3139] text-gray-300 text-xs px-1.5 py-0.5 rounded">
                  {signal.timestamp}
                </span>
                 <span className={`text-xs font-bold px-1.5 py-0.5 rounded ${
                   signal.type === 'FUTURES' ? 'bg-blue-900 text-blue-200' : 'bg-orange-900 text-orange-200'
                 }`}>
                  {signal.type === 'FUTURES' ? '合约监控' : '现货监控'}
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
        ))}
        
        <div className="text-center text-xs text-gray-500 pt-4 border-t border-[#2b3139] border-dashed">
            已加载当前所有重要资金异动
        </div>
      </div>
    </div>
  );
};

export default SmartMonitor;