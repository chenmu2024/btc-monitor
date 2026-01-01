
import React, { useState, useMemo, useEffect, useRef } from 'react';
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

const SentimentGauge = ({ signals }: { signals: AnalysisSignal[] }) => {
    const sentimentScore = useMemo(() => {
        if (signals.length === 0) return 50;
        let totalScore = 0;
        let totalMax = 0;
        
        // Take top 5 signals to gauge sentiment
        const relevantSignals = signals.slice(0, 5);
        
        relevantSignals.forEach(s => {
            const weight = s.score;
            totalMax += weight;
            if (s.severity === SignalSeverity.BULLISH) totalScore += weight;
            else if (s.severity === SignalSeverity.BEARISH) totalScore -= weight;
        });
        
        if (totalMax === 0) return 50;
        
        // Normalize to 0-100 scale (0 = Super Bear, 50 = Neutral, 100 = Super Bull)
        // Adjust the logic: If all are Bullish(5), result should be 100.
        // Current score range: -25 to +25 (approx)
        const normalized = ((totalScore + totalMax) / (2 * totalMax)) * 100;
        return Math.min(Math.max(normalized, 0), 100);
    }, [signals]);

    const getSentimentLabel = (score: number) => {
        if (score >= 70) return { text: "主力做多 (Strong Buy)", color: "text-[#0ecb81]" };
        if (score >= 55) return { text: "偏多震荡 (Buy)", color: "text-[#0ecb81]" };
        if (score <= 30) return { text: "主力做空 (Strong Sell)", color: "text-[#f6465d]" };
        if (score <= 45) return { text: "偏空震荡 (Sell)", color: "text-[#f6465d]" };
        return { text: "资金观望 (Neutral)", color: "text-gray-400" };
    };

    const label = getSentimentLabel(sentimentScore);

    return (
        <div className="bg-[#161a1e] p-3 rounded mb-4 border border-[#2b3139]">
            <div className="flex justify-between items-center mb-2">
                <span className="text-xs text-gray-400 font-bold">资金综合情绪 (Sentiment)</span>
                <span className={`text-xs font-bold ${label.color}`}>{label.text}</span>
            </div>
            <div className="relative h-2 bg-[#2b3139] rounded-full overflow-hidden">
                <div className="absolute top-0 bottom-0 left-0 bg-gradient-to-r from-[#f6465d] via-gray-500 to-[#0ecb81] w-full opacity-30"></div>
                <div 
                    className="absolute top-0 bottom-0 w-1 bg-white shadow-[0_0_8px_rgba(255,255,255,0.8)] transition-all duration-500 ease-out"
                    style={{ left: `${sentimentScore}%` }}
                ></div>
            </div>
        </div>
    );
};

const SmartMonitor: React.FC<SmartMonitorProps> = ({ signals, historySignals, onSignalClick }) => {
  const [viewMode, setViewMode] = useState<'live' | 'history'>('live');
  const [minScore, setMinScore] = useState<number>(1);
  const [soundEnabled, setSoundEnabled] = useState(false);
  
  // Audio Ref
  const audioCtxRef = useRef<AudioContext | null>(null);

  // Play sound function using Web Audio API (No external file needed)
  const playAlertSound = () => {
    if (!soundEnabled) return;
    try {
        if (!audioCtxRef.current) {
            audioCtxRef.current = new (window.AudioContext || (window as any).webkitAudioContext)();
        }
        const ctx = audioCtxRef.current;
        if (ctx.state === 'suspended') ctx.resume();

        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        
        osc.connect(gain);
        gain.connect(ctx.destination);
        
        // "Ding" sound
        osc.type = 'sine';
        osc.frequency.setValueAtTime(1200, ctx.currentTime); 
        osc.frequency.exponentialRampToValueAtTime(600, ctx.currentTime + 0.15); 
        
        gain.gain.setValueAtTime(0.1, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.5);

        osc.start();
        osc.stop(ctx.currentTime + 0.5);
    } catch (e) {
        console.error("Audio play failed", e);
    }
  };

  // Watch for new high-priority signals to trigger sound
  useEffect(() => {
    if (signals.length > 0) {
        const latest = signals[0];
        // Only alert for new signals (within last 10 seconds) that are high score (>=4)
        const isNew = (Date.now() / 1000) - latest.unixtime < 15; 
        if (isNew && latest.score >= 4) {
            playAlertSound();
        }
    }
  }, [signals, soundEnabled]);

  const rawSignals = viewMode === 'live' ? signals : historySignals;
  const displaySignals = useMemo(() => {
    return rawSignals.filter(s => s.score >= minScore);
  }, [rawSignals, minScore]);

  return (
    <div className="bg-[#1e2329] rounded-lg border border-[#2b3139] shadow-lg flex flex-col h-full max-h-[650px]">
      <div className="p-4 border-b border-[#2b3139] bg-[#161a1e]">
        <div className="flex justify-between items-center mb-3">
             <h2 className="text-lg font-bold text-gray-100 flex items-center gap-2">
              <span className="text-[#f0b90b] animate-pulse">⚡</span>
              智能监控
            </h2>
            
            <div className="flex gap-2">
                 <button 
                    onClick={() => setSoundEnabled(!soundEnabled)}
                    className={`p-1.5 rounded transition-colors flex items-center gap-1 text-xs font-medium border ${soundEnabled ? 'text-[#f0b90b] bg-[#f0b90b]/10 border-[#f0b90b]/30' : 'text-gray-500 hover:text-gray-300 border-gray-700'}`}
                    title={soundEnabled ? "声音开启" : "声音关闭"}
                 >
                    {soundEnabled ? (
                        <>
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon><path d="M19.07 4.93a10 10 0 0 1 0 14.14M15.54 8.46a5 5 0 0 1 0 7.07"></path></svg>
                            ON
                        </>
                    ) : (
                        <>
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon><line x1="23" y1="9" x2="17" y2="15"></line><line x1="17" y1="9" x2="23" y2="15"></line></svg>
                            OFF
                        </>
                    )}
                 </button>
                 <div className="flex bg-[#2b3139] rounded p-0.5">
                    <button onClick={() => setViewMode('live')} className={`px-3 py-1 text-xs rounded transition-all ${viewMode === 'live' ? 'bg-[#474d57] text-white' : 'text-gray-400'}`}>实时</button>
                    <button onClick={() => setViewMode('history')} className={`px-3 py-1 text-xs rounded transition-all ${viewMode === 'history' ? 'bg-[#474d57] text-white' : 'text-gray-400'}`}>历史</button>
                </div>
            </div>
        </div>
        
        <SentimentGauge signals={signals.slice(0, 8)} />

        <div className="flex items-center gap-2 text-xs bg-[#2b3139] p-2 rounded border border-[#363c45] justify-between">
            <span className="text-gray-400">过滤噪音:</span>
            <div className="flex gap-2">
                {[1, 3, 4, 5].map(score => (
                    <button 
                        key={score}
                        onClick={() => setMinScore(score)}
                        className={`px-2 py-0.5 rounded border transition-all ${minScore === score ? 'bg-blue-600 text-white border-blue-500' : 'border-transparent text-gray-500 hover:text-gray-300 hover:bg-[#363c45]'}`}
                    >
                        {score}星+
                    </button>
                ))}
            </div>
        </div>
      </div>

      <div className="overflow-y-auto p-4 space-y-3 custom-scrollbar flex-1">
        {displaySignals.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-40 text-gray-500 text-sm gap-2">
                <span className="text-2xl opacity-20">📭</span>
                {viewMode === 'live' ? '暂无高价值信号' : '暂无历史记录'}
            </div>
        ) : (
            displaySignals.map((signal, idx) => (
            <div 
                key={`${signal.id}-${idx}`} 
                onClick={() => onSignalClick(signal.unixtime)}
                className={`relative pl-3 border-l-[3px] rounded-r bg-[#2b3139]/20 hover:bg-[#2b3139]/50 transition-all p-3 cursor-pointer group border shadow-sm
                ${signal.severity === SignalSeverity.BULLISH ? 'border-l-[#0ecb81] border-y-[#2b3139] border-r-[#2b3139]' : 
                signal.severity === SignalSeverity.BEARISH ? 'border-l-[#f6465d] border-y-[#2b3139] border-r-[#2b3139]' : 'border-l-gray-500 border-gray-700'}
            `}>
                <div className="flex flex-col gap-1.5">
                    <div className="flex flex-wrap items-center justify-between">
                        <div className="flex items-center gap-2">
                            <span className={`text-[10px] px-1.5 py-0.5 rounded font-mono font-bold ${
                                signal.type === 'SPOT' ? 'bg-orange-900/30 text-orange-400 border border-orange-800/50' :
                                signal.type === 'TECHNICAL' ? 'bg-blue-900/30 text-blue-400 border border-blue-800/50' :
                                'bg-gray-700/30 text-gray-400 border border-gray-600'
                            }`}>{signal.tags[0]}</span>
                             <span className="text-gray-500 text-[10px] font-mono">{signal.timestamp}</span>
                        </div>
                        <StarRating score={signal.score} />
                    </div>

                    <h3 className={`text-sm font-bold leading-tight flex items-center gap-1 ${signal.score >= 5 ? 'text-[#f0b90b]' : 'text-gray-200'}`}>
                        {signal.title}
                    </h3>

                    <p className="text-gray-400 text-xs leading-relaxed opacity-90">
                        {signal.message}
                    </p>
                </div>
            </div>
            ))
        )}
      </div>
    </div>
  );
};

export default SmartMonitor;
