import type {Preset,Signal} from './macd';
export type Side='long'|'short';
export type Position={id:string;side:Side;entry:number;qty:number;stop:number;equity:number;opened:number;preset:Preset;riskLimit:number};
export type ClosedTrade=Position&{exit:number;closed:number;fees:number;funding:number;net:number;reason:string};
export type Journal={version:1;position:Position|null;trades:ClosedTrade[]};
export type Mark={price:number;time:number};
export const EMPTY:Journal={version:1,position:null,trades:[]};
const positive=(n:unknown):n is number=>typeof n==='number'&&Number.isFinite(n)&&n>0;
const finite=(n:unknown):n is number=>typeof n==='number'&&Number.isFinite(n);
export const MAX_BACKUP_BYTES=4*1024*1024;
const validTime=(n:unknown):n is number=>positive(n)&&Number.isSafeInteger(n)&&n<=8640000000000000;
export function validatePosition(p:Position){
 if(!p||typeof p.id!=='string'||!p.id||!['long','short'].includes(p.side)||!['A','B','C'].includes(p.preset)||![p.entry,p.qty,p.stop,p.equity,p.opened,p.riskLimit].every(positive)||!validTime(p.opened)||p.riskLimit>1||!(p.side==='long'?p.stop<p.entry:p.stop>p.entry))throw Error('请输入有效的本金、数量、价格及风险上限；初始止损须在开仓价不利一侧');
 if(!Number.isFinite(p.entry*p.qty)||!Number.isFinite(p.stop*p.qty)||!Number.isFinite((p.entry+p.stop)*p.qty/p.equity))throw Error('持仓数值过大');
 return p;
}
export function parseJournal(raw:string|null):Journal{
 if(raw===null)return {version:1,position:null,trades:[]};
 if(new TextEncoder().encode(raw).length>MAX_BACKUP_BYTES)throw Error('记录文件超过4 MiB限制');
 const j=JSON.parse(raw) as Journal;
 if(!j||j.version!==1||!Array.isArray(j.trades)||j.trades.length>10000||!(j.position===null||typeof j.position==='object'))throw Error('本地记录格式无效');
 if(j.position)validatePosition(j.position);
 const ids=new Set<string>(j.position?[j.position.id]:[]);
 for(const t of j.trades){
  validatePosition(t);
  if(ids.has(t.id)||!positive(t.exit)||!validTime(t.closed)||t.closed<t.opened||!finite(t.fees)||t.fees<0||!finite(t.funding)||!finite(t.net)||typeof t.reason!=='string'||!t.reason.trim()||t.reason.length>200||!Number.isFinite(netPnl(t,t.exit,t.fees,t.funding))||Math.abs(netPnl(t,t.exit,t.fees,t.funding)-t.net)>1e-6*Math.max(1,Math.abs(t.net)))throw Error('历史记录无效');
  ids.add(t.id);
 }
 return j;
}
export function netPnl(p:Position,price:number,fees=0,funding=0){
 return (p.side==='long'?1:-1)*(price-p.entry)*p.qty-fees+funding;
}
export function positionRisk(p:Position,mark:Mark|null,costRate=.0007){
 validatePosition(p);
 const plannedLoss=Math.abs(p.entry-p.stop)*p.qty+(p.entry+p.stop)*p.qty*costRate;
 const base={plannedLoss,riskPercent:plannedLoss/p.equity*100,margin:p.entry*p.qty/5,notional:p.entry*p.qty,overBudget:plannedLoss/p.equity*100>p.riskLimit};
 if(!mark)return {...base,pnl:null,distance:null,breached:null,remainingLoss:null};
 const distance=(p.side==='long'?mark.price-p.stop:p.stop-mark.price)/mark.price*100;
 return {...base,pnl:netPnl(p,mark.price),distance,breached:distance<=0,remainingLoss:Math.max(0,distance/100*mark.price*p.qty)};
}
export function parseMark(x:unknown,now:number):Mark{
 if(!x||typeof x!=='object')throw Error('标记价格无效');
 const r=x as Record<string,unknown>,price=Number(r.markPrice),time=r.time;
 if(r.symbol!=='BTCUSDT'||!positive(price)||!positive(time)||time>now+5000||now-time>120000)throw Error('标记价格缺失或过期');
 return {price,time};
}
export function closePosition(p:Position,exit:number,fees:number,funding:number,reason:string,now:number):ClosedTrade{
 validatePosition(p);
 if(!positive(exit)||!finite(fees)||fees<0||!finite(funding)||!validTime(now)||now<p.opened||!reason.trim())throw Error('请填写有效平仓价、费用、资金费及原因');
 const net=netPnl(p,exit,fees,funding);
 if(!finite(net))throw Error('盈亏数值过大');
 return {...p,exit,fees,funding,reason:reason.trim().slice(0,200),closed:now,net};
}
export function journalStats(trades:ClosedTrade[]){
 const sorted=[...trades].sort((a,b)=>a.closed-b.closed);
 const wins=sorted.filter(t=>t.net>0),losses=sorted.filter(t=>t.net<0);
 const grossWin=wins.reduce((s,t)=>s+t.net,0),grossLoss=-losses.reduce((s,t)=>s+t.net,0);
 const avgWin=wins.length?grossWin/wins.length:null,avgLoss=losses.length?grossLoss/losses.length:null;
 let streak=0,maxStreak=0,curve=0,peak=0,drawdown=0;
 for(const t of sorted){streak=t.net<0?streak+1:0;maxStreak=Math.max(maxStreak,streak);curve+=t.net;peak=Math.max(peak,curve);drawdown=Math.max(drawdown,peak-curve);}
 return {count:sorted.length,net:grossWin-grossLoss,wins:wins.length,losses:losses.length,flat:sorted.length-wins.length-losses.length,winRate:sorted.length?wins.length/sorted.length*100:null,avgWin,avgLoss,profitFactor:grossLoss?grossWin/grossLoss:null,payoff:avgWin!==null&&avgLoss!==null?avgWin/avgLoss:null,breakEven:avgWin!==null&&avgLoss!==null?avgLoss/(avgWin+avgLoss)*100:null,worst:losses.length?Math.min(...losses.map(t=>t.net)):null,maxStreak,drawdown,largestLossVsWins:grossWin>0&&losses.length?-Math.min(...losses.map(t=>t.net))/grossWin:null};
}
export function reverseStatus(p:Position,preset:Preset,daily:Signal|null){
 if(p.preset!==preset||!daily)return 'unknown';
 const direction=p.side==='long'?1:-1;
 if(daily.lastCross&&daily.lastCross.side===-direction&&daily.lastCross.time>=p.opened&&daily.state===-direction)return 'new_reverse';
 return daily.state===-direction?'opposite':'aligned_or_neutral';
}

// Backups are parsed locally; only an explicit, subsequent confirmation may replace storage.
export function prepareRestore(raw:string,currentRaw:string|null){
 const journal=parseJournal(raw);
 const normalized=JSON.stringify(journal);
 return {journal,normalized,expectedRaw:currentRaw};
}
export function assertRestoreUnchanged(expected:string|null,current:string|null){
 if(expected!==current)throw Error('其他页面已更新记录，请重新选择备份文件');
}
