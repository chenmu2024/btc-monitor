import React,{useEffect,useState} from 'react';
import type {Preset,Signal} from '../services/macd';
import {parseJournal,validatePosition,positionRisk,parseMark,closePosition,journalStats,reverseStatus,MAX_BACKUP_BYTES,prepareRestore,assertRestoreUnchanged} from '../services/journal';
import type {Journal,Position,Side,Mark} from '../services/journal';
const KEY='btc-monitor-journal-v1';
const input='w-full min-w-0 rounded border border-[#3b424a] bg-[#0b0e11] px-3 py-2 text-gray-100';
const btn='rounded border border-[#3b424a] px-3 py-2 text-sm disabled:opacity-50';
const fmt=(n:number|null,d=2)=>n===null?'—':n.toLocaleString('en-US',{maximumFractionDigits:d});
const color=(n:number|null)=>n===null?'text-gray-400':n<0?'text-[#f6465d]':n>0?'text-[#0ecb81]':'text-gray-200';
function read(){let raw:string|null=null;try{raw=localStorage.getItem(KEY);return {journal:parseJournal(raw),raw,error:''}}catch{return {journal:null,raw,error:'本地记录不可读取；未覆盖原数据。可先导出原始记录，再使用有效备份恢复。'}}}
async function fetchMark(){
 for(const path of ['/api/position-mark','https://fapi.binance.com/fapi/v1/premiumIndex?symbol=BTCUSDT']){
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),10000);
  try{const res=await fetch(path,{signal:controller.signal,cache:'no-store'});if(res.ok)return parseMark(await res.json(),Date.now())}catch{}finally{clearTimeout(timer)}
 }
 throw Error('标记价格不可用');
}
export default function PositionJournal({preset,daily}:{preset:Preset;daily:Signal|null}){
 const [stored,setStored]=useState(read),[error,setError]=useState('');
 const [restore,setRestore]=useState<ReturnType<typeof prepareRestore>|null>(null),[restoreChecked,setRestoreChecked]=useState(false);
 const [side,setSide]=useState<Side>('long'),[entry,setEntry]=useState(''),[qty,setQty]=useState(''),[stop,setStop]=useState(''),[equity,setEquity]=useState(''),[risk,setRisk]=useState('0.5');
 const [mark,setMark]=useState<Mark|null>(null),[now,setNow]=useState(Date.now()),[markError,setMarkError]=useState('');
 const [exit,setExit]=useState(''),[fees,setFees]=useState(''),[funding,setFunding]=useState(''),[reason,setReason]=useState('手动平仓');
 const j=stored.journal,p=j?.position;
 useEffect(()=>{const sync=(event:StorageEvent)=>{if(event.key===KEY||event.key===null)setStored(read())};window.addEventListener('storage',sync);return()=>window.removeEventListener('storage',sync)},[]);
 useEffect(()=>{let alive=true,busy=false;
  setMark(null);setMarkError('');
  if(!p)return;
  async function poll(){if(!alive||busy)return;busy=true;try{const m=await fetchMark();if(alive){setMark(m);setMarkError('')}}catch{if(alive){setMark(null);setMarkError('行情不可用，无法判断当前风险')}}finally{busy=false;if(alive)setNow(Date.now())}}
  void poll();const timer=setInterval(()=>void poll(),30000),clock=setInterval(()=>setNow(Date.now()),5000);
  return()=>{alive=false;clearInterval(timer);clearInterval(clock)};
 },[p?.id]);
 const fresh=mark&&now-mark.time<=120000&&mark.time<=now+5000?mark:null;
 function save(next:Journal){
  try{if(localStorage.getItem(KEY)!==stored.raw){setStored(read());throw Error('其他页面已更新记录，请重新确认')}
   const raw=JSON.stringify(next);parseJournal(raw);localStorage.setItem(KEY,raw);setStored({journal:next,raw,error:''});setError('');return true;
  }catch(e){setError(e instanceof Error?e.message:'保存失败');return false}
 }
 function add(){
  if(!j||p)return;
  try{const position=validatePosition({id:crypto.randomUUID(),side,entry:Number(entry),qty:Number(qty),stop:Number(stop),equity:Number(equity),opened:Date.now(),preset,riskLimit:Number(risk)});
   if(save({...j,position})){setExit('');setFees('');setFunding('');setReason('手动平仓')}
  }catch(e){setError(e instanceof Error?e.message:'输入无效')}
 }
 function close(){
  if(!j||!p)return;
  try{if(fees.trim()===''||funding.trim()==='')throw Error('请填写实际总手续费与净资金费，无费用请填0');
   const trade=closePosition(p,Number(exit),Number(fees),Number(funding),reason,Date.now());
   save({...j,position:null,trades:[...j.trades,trade]});
  }catch(e){setError(e instanceof Error?e.message:'输入无效')}
 }
 function backup(){
  if(!j&&stored.raw===null)return;
  const url=URL.createObjectURL(new Blob([j?JSON.stringify(j,null,2):stored.raw!],{type:'application/json'}));
  const a=document.createElement('a');a.href=url;a.download='btc-journal-backup.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
 }
 async function selectBackup(file:File|undefined){
  setRestore(null);setRestoreChecked(false);setError('');
  if(!file)return;
  try{if(file.size>MAX_BACKUP_BYTES)throw Error('备份文件超过4 MiB限制');
   const expected=localStorage.getItem(KEY);
   const draft=prepareRestore(await file.text(),expected);
   setRestore(draft);
  }catch(e){setError(e instanceof Error?e.message:'备份文件无效')}
 }
 function applyRestore(){
  if(!restore||!restoreChecked)return;
  try{assertRestoreUnchanged(restore.expectedRaw,localStorage.getItem(KEY));
   localStorage.setItem(KEY,restore.normalized);
   setStored({journal:restore.journal,raw:restore.normalized,error:''});
   setRestore(null);setRestoreChecked(false);setError('');
  }catch(e){setError(e instanceof Error?e.message:'恢复失败');setRestore(null);setRestoreChecked(false)}
 }
 const metrics=p?positionRisk(p,fresh):null;
 const signal=p?reverseStatus(p,preset,daily):'unknown';
 const stats=journalStats(j?.trades??[]);
 return <section aria-label="本地持仓与复盘" className="max-w-7xl mx-auto w-full mb-6 bg-[#1e2329] rounded-lg border border-[#2b3139] p-4 md:p-6 text-gray-100">
  <div className="flex flex-wrap gap-3 justify-between items-start mb-4"><div><h2 className="text-xl font-bold">持仓风险与交易复盘</h2><p className="text-sm text-gray-400 mt-1">BTCUSDT 永续 · 单笔手动记录 · 数据仅存本浏览器，不连接交易账户</p></div><div className="flex flex-wrap gap-2 items-center"><button className={btn} disabled={!j&&stored.raw===null} onClick={backup}>导出本地记录</button><label className="text-sm">导入备份<input aria-label="导入备份" className="block text-xs max-w-full mt-1" type="file" accept=".json,application/json" onChange={e=>{void selectBackup(e.target.files?.[0]);e.target.value=''}}/></label></div></div>
  {restore&&<div className="border border-[#f0b90b] rounded p-3 mb-4 text-sm space-y-2"><p className="font-semibold">备份预览：{restore.journal.trades.length}笔已平仓记录 · {restore.journal.position?'含未平仓记录':'无未平仓记录'}</p><p className="text-[#f0b90b]">恢复将完整替换当前本地记录，不自动合并。请先导出原记录。</p><label className="flex gap-2 items-center"><input type="checkbox" checked={restoreChecked} onChange={e=>setRestoreChecked(e.target.checked)}/>我确认替换当前记录</label><div className="flex gap-2"><button className={btn} disabled={!restoreChecked} onClick={applyRestore}>确认恢复</button><button className={btn} onClick={()=>{setRestore(null);setRestoreChecked(false)}}>取消恢复</button></div></div>}
  {(stored.error||error)&&<p role="alert" className="text-[#f6465d] mb-3 break-words">{stored.error||error}</p>}
  {!j?<p>无法安全读取记录，已停止写入。</p>:<div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
  <div className="min-w-0">
  <h3 className="font-semibold mb-3">{p?'当前记录持仓':'录入持仓'}</h3>
  {!p?<form onSubmit={e=>{e.preventDefault();add()}} className="grid grid-cols-2 gap-3 text-sm">
  <label>持仓方向<select className={input} value={side} onChange={e=>setSide(e.target.value as Side)}><option value="long">做多</option><option value="short">做空</option></select></label>
  <label>开仓时权益 (USDT)<input className={input} type="number" step="any" value={equity} onChange={e=>setEquity(e.target.value)} required/></label>
  <label>持仓开仓价<input className={input} type="number" step="any" value={entry} onChange={e=>setEntry(e.target.value)} required/></label>
  <label>持仓数量 (BTC)<input className={input} type="number" step="any" value={qty} onChange={e=>setQty(e.target.value)} required/></label>
  <label>计划止损价<input className={input} type="number" step="any" value={stop} onChange={e=>setStop(e.target.value)} required/></label>
  <label>账户风险上限 (%)<input className={input} type="number" min=".01" max="1" step=".01" value={risk} onChange={e=>setRisk(e.target.value)} required/></label>
  <p className="col-span-2 text-xs text-gray-400">记录时间取当前时间，策略取上方 {preset}。仅记录完整单仓，不支持加减仓或自动交易。</p>
  <button type="submit" className="col-span-2 rounded bg-[#f0b90b] text-[#0b0e11] font-semibold p-2">保存持仓记录</button>
  </form>:metrics&&<>
  <p className="text-sm mb-3">{p.side==='long'?'做多':'做空'} · {fmt(p.qty,8)} BTC · 开仓 {fmt(p.entry)} · 策略 {p.preset}</p>
  <div className="grid grid-cols-2 gap-3 bg-[#161a1e] rounded p-3 text-sm break-words">
   <div>标记价格<br/><strong>{fmt(fresh?.price??null)}</strong></div><div>浮动价格盈亏<br/><strong className={color(metrics.pnl)}>{fmt(metrics.pnl)} U</strong></div>
   <div>计划止损价<br/><strong>{fmt(p.stop)}</strong></div><div>距止损<br/><strong>{fmt(metrics.distance)}%</strong></div>
   <div>计划亏损含模拟成本<br/><strong>{fmt(metrics.plannedLoss)} U</strong></div><div>开仓权益风险<br/><strong>{fmt(metrics.riskPercent)}%</strong></div>
   <div>当前名义价值（标记价）<br/><strong>{fmt(fresh?fresh.price*p.qty:null)} U</strong></div><div>开仓5倍初始保证金估算<br/><strong>{fmt(metrics.margin)} U</strong></div>
  </div>
  <div aria-live="polite" className="text-sm mt-3 space-y-2">
   {metrics.overBudget&&<p className="text-[#f6465d]">计划风险超过录入的账户上限 {p.riskLimit}%</p>}
   {metrics.breached&&<p role="alert" className="text-[#f6465d] font-bold">标记价格已触及或越过计划止损，记录不代表订单已成交。</p>}
   {metrics.distance!==null&&metrics.distance>0&&metrics.distance<=1&&<p className="text-[#f0b90b]">距离计划止损不足或等于1%</p>}
   {signal==='new_reverse'?<p className="text-[#f0b90b]">录入后出现日线反向交叉，请核对策略退出条件。</p>:signal==='opposite'?<p className="text-[#f0b90b]">当前日线状态与持仓方向相反。</p>:signal==='unknown'?<p className="text-gray-400">日线退出状态未知（行情无效或策略不一致）。</p>:<p className="text-gray-400">当前未识别反向日线状态。</p>}
   <p className="text-xs text-gray-400">{fresh?'标记价格时间 '+new Date(fresh.time).toLocaleString('zh-CN',{hour12:false}):markError||'等待有效标记价格'} · 仅网页打开时每30秒检查。止损未提交交易所。</p>
  </div>
  <form onSubmit={e=>{e.preventDefault();close()}} className="grid grid-cols-2 gap-3 mt-4 text-sm">
   <label>实际或模拟平仓价<input className={input} type="number" step="any" required value={exit} onChange={e=>setExit(e.target.value)}/></label>
   <label>总手续费 (USDT)<input className={input} type="number" step="any" min="0" required value={fees} onChange={e=>setFees(e.target.value)}/></label>
   <label>净资金费 (收入正/支出负)<input className={input} type="number" step="any" required value={funding} onChange={e=>setFunding(e.target.value)}/></label>
   <label>平仓原因<input className={input} required value={reason} onChange={e=>setReason(e.target.value)}/></label>
   <button className="col-span-2 rounded border border-[#f0b90b] text-[#f0b90b] p-2" type="submit">记录平仓（不下单）</button>
  </form></>}
  </div>
  <div className="min-w-0"><h3 className="font-semibold mb-3">交易复盘统计</h3>
  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-sm">
  {([['已平仓笔数',String(stats.count)],['累计净盈亏',fmt(stats.net)+' U'],['胜率',fmt(stats.winRate)+'%'],['平均盈利',fmt(stats.avgWin)+' U'],['平均亏损',fmt(stats.avgLoss)+' U'],['盈利因子',fmt(stats.profitFactor)],['平均盈亏比',fmt(stats.payoff)],['盈亏平衡胜率',fmt(stats.breakEven)+'%'],['最大单笔亏损',fmt(stats.worst)+' U'],['最大连续亏损',String(stats.maxStreak)],['已实现盈亏回撤',fmt(stats.drawdown)+' U']] as const).map(([label,value])=><div key={label} className="bg-[#161a1e] rounded p-3 min-w-0 break-words"><span className="text-xs text-gray-400">{label}</span><strong className="block mt-1">{value}</strong></div>)}
  </div>
  {stats.largestLossVsWins!==null&&stats.largestLossVsWins>=1&&<p role="alert" className="text-[#f6465d] mt-3">单笔最大亏损已抵消全部盈利交易的利润。</p>}
  <p className="text-xs text-gray-400 mt-3">无盈利或亏损样本时相关比率显示不可计算。回撤仅基于已平仓净盈亏，不是账户真实最大回撤。</p>
  <div className="mt-3 max-h-72 overflow-y-auto space-y-2">{j.trades.length?[...j.trades].reverse().map(t=><article key={t.id} className="bg-[#161a1e] rounded p-3 text-sm break-words"><div className="flex flex-wrap justify-between gap-2"><strong>{t.side==='long'?'做多':'做空'} · {t.preset}</strong><strong className={color(t.net)}>{fmt(t.net)} U</strong></div><p className="text-gray-400 text-xs mt-1">{fmt(t.entry)} → {fmt(t.exit)} · {t.reason} · {new Date(t.closed).toLocaleString('zh-CN',{hour12:false})}</p></article>):<p className="text-sm text-gray-400">暂无平仓记录</p>}</div>
  </div></div>}
  <p className="text-xs text-gray-400 mt-4">计划风险包含每边0.07%模拟成本；不含极端滑点、资金费率与强平。浮盈亏不扣成本。手动记录并非交易所仓位，浏览器数据可能被清除，请定期导出备份。</p>
 </section>
}
