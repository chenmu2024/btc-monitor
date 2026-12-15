export const PERIODS = ['4h','1d','1w'] as const;
export type Period = typeof PERIODS[number];
export type Params = readonly [number,number,number];
export const PRESETS = {
 A:{weekly:[12,26,9],daily:[12,26,9],stop:4},
 B:{weekly:[8,21,5],daily:[9,22,6],stop:5},
 C:{weekly:[8,21,5],daily:[9,22,6],stop:3},
} as const;
export type Preset = keyof typeof PRESETS;
export const DUR:Record<Period,number>={'4h':14400000,'1d':86400000,'1w':604800000};
export type Signal={period:Period;closeTime:number;dif:number;dea:number;hist:number;state:number;cross:number;price:number;lastCross:{time:number;side:number}|null;crossings:{time:number;side:number}[];firstClose:number};
export function snapshot(raw:unknown, period:Period, p:Params, now:number):Signal {
 if(!Array.isArray(raw)||!Number.isFinite(now))throw Error('行情格式错误');
 const duration=DUR[period];
 const rows=raw.filter(r=>Array.isArray(r)&&typeof r[0]==='number'&&typeof r[6]==='number'&&r[6]<now);
 if(rows.length<Math.max(100,p[1]*4))throw Error('已收盘K线不足');
 let f=0,s=0,dea=0,state=0,dif=0,cross=0,lastCross:Signal['lastCross']=null; const crossings:Signal['crossings']=[];
 for(let i=0;i<rows.length;i++){
  const r=rows[i],c=Number(r[4]);
  if(!Number.isFinite(c)||c<=0||r[6]!==r[0]+duration-1||(i>0&&r[0]-rows[i-1][0]!==duration))throw Error('K线缺失、重复或价格异常');
  f=i?f+(c-f)*2/(p[0]+1):c;
  s=i?s+(c-s)*2/(p[1]+1):c;
  dif=f-s;dea=i?dea+(dif-dea)*2/(p[2]+1):dif;
  const next=Math.sign(dif-dea);
  cross=next!==state?next:0;state=next;
  if(cross){lastCross={time:r[6]+1,side:cross};crossings.push(lastCross);}
 }
 const r=rows[rows.length-1];
 if(now-(r[6]+1)>=duration)throw Error('等待最新已收盘K线');
 return {period,closeTime:r[6]+1,dif,dea,hist:dif-dea,state,cross,price:Number(r[4]),lastCross,crossings,firstClose:rows[0][6]+1};
}
export function candidate(w:Signal|null,d:Signal|null):'LONG'|'SHORT'|'WAIT'{
 return w&&d&&w.closeTime<=d.closeTime&&d.closeTime-w.closeTime<DUR['1w']&&d.cross!==0&&w.state===d.cross?(d.cross===1?'LONG':'SHORT'):'WAIT';
}
export function newCross(prev:number|undefined,s:Signal):boolean{
 return prev!==undefined&&s.closeTime>prev&&s.cross!==0;
}
export function calculateRisk(equity:number,entry:number,stopPercent:number,riskPercent:number,side:'long'|'short',costPercent=.07){
 if(![equity,entry,stopPercent,riskPercent,costPercent].every(Number.isFinite)||equity<=0||entry<=0||stopPercent<=0||stopPercent>=100||riskPercent<=0||riskPercent>1||costPercent<0||costPercent>5)throw Error('输入无效：风险须在0–1%之间');
 const stop=entry*(1+(side==='long'?-1:1)*stopPercent/100);
 const lossPerBTC=Math.abs(stop-entry)+(entry+stop)*costPercent/100;
 const budget=equity*riskPercent/100;
 const qty=budget/lossPerBTC,notional=qty*entry,margin=notional/5;
 return {stop,budget,qty,notional,margin,marginPercent:margin/equity*100,priceLoss:qty*Math.abs(stop-entry),cost:qty*(entry+stop)*costPercent/100};
}

// Recover confirmed crossings missed between successful polls. Do not invent past higher-timeframe states.
export function recoveredCrosses(prev:number|undefined,s:Signal){
 if(prev===undefined||s.closeTime<=prev)return [];
 return s.crossings.filter(x=>x.time>prev);
}
