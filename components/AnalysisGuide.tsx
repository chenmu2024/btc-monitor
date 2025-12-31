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
        资金战法：如何识别主力吸筹？
      </h3>
      
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* Scenario 1: Accumulation */}
        <div className="bg-[#161a1e] p-3 rounded border-l-4 border-[#0ecb81]">
          <div className="flex justify-between items-start mb-1">
            <span className="text-[#0ecb81] font-bold text-sm">🟢 隐蔽吸筹 (重点关注)</span>
          </div>
          <div className="text-xs text-gray-400 mb-2">
            价格 <span className="text-gray-300">横盘或微跌</span> + 资金 <span className="text-[#0ecb81]">持续净流入</span>
          </div>
          <p className="text-xs text-gray-500 leading-relaxed">
            主力刻意压低币价进行买入。如果你看到价格没涨，但大单一直在买，说明主力正在吸筹，后续大概率暴涨。
          </p>
        </div>

        {/* Scenario 2: Distribution */}
        <div className="bg-[#161a1e] p-3 rounded border-l-4 border-[#f6465d]">
          <div className="flex justify-between items-start mb-1">
            <span className="text-[#f6465d] font-bold text-sm">🔴 高位出逃 (危险信号)</span>
          </div>
          <div className="text-xs text-gray-400 mb-2">
            价格 <span className="text-[#0ecb81]">上涨或新高</span> + 资金 <span className="text-[#f6465d]">大幅净流出</span>
          </div>
          <p className="text-xs text-gray-500 leading-relaxed">
            价格还在涨，但主力资金在撤退（背离）。这通常是诱多行为，利用散户情绪接盘，随后可能大幅回调。
          </p>
        </div>

        {/* Scenario 3: Pump */}
        <div className="bg-[#161a1e] p-3 rounded border-l-4 border-blue-500">
          <div className="flex justify-between items-start mb-1">
            <span className="text-blue-400 font-bold text-sm">🔵 合力拉升 (趋势跟随)</span>
          </div>
          <div className="text-xs text-gray-400 mb-2">
             价格 <span className="text-[#0ecb81]">上涨</span> + 资金 <span className="text-[#0ecb81]">净流入</span>
          </div>
          <p className="text-xs text-gray-500 leading-relaxed">
            量价齐升，主力做多意愿坚决，趋势健康，可跟随持有。
          </p>
        </div>

        {/* Scenario 4: Dump */}
        <div className="bg-[#161a1e] p-3 rounded border-l-4 border-gray-500">
          <div className="flex justify-between items-start mb-1">
            <span className="text-gray-400 font-bold text-sm">⚪ 恐慌砸盘 (观望)</span>
          </div>
          <div className="text-xs text-gray-400 mb-2">
             价格 <span className="text-[#f6465d]">下跌</span> + 资金 <span className="text-[#f6465d]">净流出</span>
          </div>
          <p className="text-xs text-gray-500 leading-relaxed">
            市场合力做空，主力散户都在跑，不要轻易抄底（接飞刀）。
          </p>
        </div>
      </div>
    </div>
  );
};

export default AnalysisGuide;