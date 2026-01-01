
import React from 'react';

const AnalysisGuide: React.FC = () => {
  return (
    <div className="bg-[#1e2329] rounded-lg border border-[#2b3139] shadow-lg p-5">
      <h3 className="text-gray-100 font-bold mb-4 flex items-center gap-2">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-blue-400">
          <circle cx="12" cy="12" r="10"></circle>
          <path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"></path>
          <line x1="12" y1="17" x2="12.01" y2="17"></line>
        </svg>
        波段交易：如何捕捉大行情？
      </h3>
      
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* Scenario 1: Swing Accumulation */}
        <div className="bg-[#161a1e] p-3 rounded border-l-4 border-[#0ecb81]">
          <div className="flex justify-between items-start mb-1">
            <span className="text-[#0ecb81] font-bold text-sm">🟢 日线隐蔽吸筹</span>
          </div>
          <div className="text-xs text-gray-400 mb-2">
            日线价格 <span className="text-gray-300">横盘震荡</span> + 7日资金 <span className="text-[#0ecb81]">大幅净流入</span>
          </div>
          <p className="text-xs text-gray-500 leading-relaxed">
            最稳健的波段买点。主力花了一周时间在某个价位囤货，且不让价格上涨，一旦突破，往往是周线级别的行情。
          </p>
        </div>

        {/* Scenario 2: Monthly VWAP Reclaim */}
        <div className="bg-[#161a1e] p-3 rounded border-l-4 border-purple-500">
          <div className="flex justify-between items-start mb-1">
            <span className="text-purple-400 font-bold text-sm">🟣 突破机构成本线 (MVWAP)</span>
          </div>
          <div className="text-xs text-gray-400 mb-2">
            价格 <span className="text-[#0ecb81]">站上</span> 月度VWAP + 日线 <span className="text-[#0ecb81]">金叉</span>
          </div>
          <p className="text-xs text-gray-500 leading-relaxed">
            月度VWAP是机构本月的持仓平均成本。站上此线意味着机构整体浮盈，做多意愿强烈，是中长线持有的信心来源。
          </p>
        </div>

        {/* Scenario 3: Structural Breakout */}
        <div className="bg-[#161a1e] p-3 rounded border-l-4 border-blue-500">
          <div className="flex justify-between items-start mb-1">
            <span className="text-blue-400 font-bold text-sm">🔵 月线结构突破</span>
          </div>
          <div className="text-xs text-gray-400 mb-2">
             价格 <span className="text-[#0ecb81]">突破</span> 近30天最高点
          </div>
          <p className="text-xs text-gray-500 leading-relaxed">
            打破了长达一个月的震荡区间，上方抛压已被消化殆尽，市场进入新的上升通道，适合顺势加仓。
          </p>
        </div>

        {/* Scenario 4: Funding Rate Risk */}
        <div className="bg-[#161a1e] p-3 rounded border-l-4 border-orange-500">
          <div className="flex justify-between items-start mb-1">
            <span className="text-orange-400 font-bold text-sm">🟠 费率过热警示</span>
          </div>
          <div className="text-xs text-gray-400 mb-2">
             资金费率 <span className="text-[#f6465d]">&gt; 0.05%</span>
          </div>
          <p className="text-xs text-gray-500 leading-relaxed">
            全市场都在做多，持仓成本极高。此时即便趋势向上，也很容易发生“多头踩踏”式的急速回调，不宜追高。
          </p>
        </div>
      </div>
    </div>
  );
};

export default AnalysisGuide;
