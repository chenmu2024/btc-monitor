import React from 'react';
import { FlowDataRow } from '../types';
import { formatLargeNumber, formatPercent, formatRatio, getValueColor } from '../utils';

interface FlowTableProps {
  title: string;
  icon?: React.ReactNode;
  data: FlowDataRow[];
}

const FlowTable: React.FC<FlowTableProps> = ({ title, icon, data }) => {
  return (
    <div className="bg-[#1e2329] rounded-lg overflow-hidden border border-[#2b3139] shadow-lg">
      <div className="flex items-center gap-2 p-4 border-b border-[#2b3139]">
        {icon && <span className="text-[#f0b90b]">{icon}</span>}
        <h2 className="text-lg font-bold text-gray-100">{title}</h2>
      </div>
      
      <div className="overflow-x-auto">
        <table className="w-full text-right text-sm">
          <thead>
            <tr className="text-gray-400 bg-[#161a1e]">
              <th className="p-4 text-left font-medium">时间</th>
              <th className="p-4 font-medium">流入($)</th>
              <th className="p-4 font-medium">流出($)</th>
              <th className="p-4 font-medium">净流入($)</th>
              <th className="p-4 font-medium">净流入变化</th>
              <th className="p-4 font-medium">资金市值比</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#2b3139]">
            {data.map((row, index) => (
              <tr key={index} className="hover:bg-[#2b3139] transition-colors duration-150">
                <td className="p-4 text-left text-gray-300 font-medium">{row.timeLabel}</td>
                <td className="p-4 text-gray-300">{formatLargeNumber(row.inflow)}</td>
                <td className="p-4 text-gray-300">{formatLargeNumber(row.outflow)}</td>
                <td className={`p-4 font-semibold ${getValueColor(row.netInflow)}`}>
                  {formatLargeNumber(row.netInflow)}
                </td>
                <td className={`p-4 ${getValueColor(row.netInflowChangePercent)}`}>
                  {formatPercent(row.netInflowChangePercent)}
                </td>
                <td className={`p-4 ${getValueColor(row.netInflowChangePercent)}`}>
                  {formatRatio(row.marketCapRatio)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};

export default FlowTable;