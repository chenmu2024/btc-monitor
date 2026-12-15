import React,{useEffect,useRef,useState} from 'react';
import PositionJournal from './PositionJournal';
import {PERIODS,PRESETS,DUR,snapshot,candidate,recoveredCrosses,calculateRisk} from '../services/macd';
import type {Period,Preset,Signal,Params} from '../services/macd';
const labels:Record<Period,string>={'4h':'4小时','1d':'日线','1w':'周线'};
const stateLabel=(s:number)=>s>0?'金叉状态':s<0?'死叉状态':'中性';
const col=(s:number)=>s>0?'text-[#0ecb81]':s<0?'text-[#f6465d]':'text-gray-400';
const fmt=(n:number,d=2)=>n.toLocaleString('en-US',{maximumFractionDigits:d});
const utc=(t:number)=>new Date(t).toISOString().slice(0,16).replace('T',' ')+' UTC';
const local=(t:number)=>new Date(t).toLocaleString('zh-CN',{hour12:false});
async function fetchBars(period:Period):Promise<unknown>{
 const url='/api/macd-klines?interval='+period;
 const direct='https://fapi.binance.com/fapi/v1/klines?symbol=BTCUSDT&interval='+period+'&limit=500';
 for(const path of [url,direct]){
  const controller=new AbortController(), timer=setTimeout(()=>controller.abort(),12000);
  try{const res=await fetch(path,{signal:controller.signal,cache:'no-store'});if(!res.ok)continue;const data=await res.json();if(Array.isArray(data))return data;}catch{}finally{clearTimeout(timer);}
 }
 throw Error('永续合约行情暂不可用');
}
export default function MacdPanel(){
 const [preset,setPreset]=useState<Preset>('A');
 const [data,setData]=useState<Partial<Record<Period,Signal>>>({});
 const [errors,setErrors]=useState<Partial<Record<Period,string>>>({});
 const [updated,setUpdated]=useState(0),[now,setNow]=useState(Date.now()),[loading,setLoading]=useState(true);
 const [notices,setNotices]=useState<string[]>([]);
 const [notify,setNotify]=useState(false);
 const [equity,setEquity]=useState(''),[entry,setEntry]=useState(''),[risk,setRisk]=useState('0.4'),[stop,setStop]=useState('4'),[side,setSide]=useState<'long'|'short'>('long');
 const seen=useRef<Partial<Record<Period,number>>>({}),notifyRef=useRef(false);
 useEffect(()=>{notifyRef.current=notify;},[notify]);
 useEffect(()=>{const t=setInterval(()=>setNow(Date.now()),1000*15);return()=>clearInterval(t)},[]);
 useEffect(()=>{
  let active=true,busy=false;seen.current={};setData({});setErrors({});setNotices([]);setUpdated(0);setLoading(true);
  async function refresh(){
   if(busy||!active)return;busy=true;
   const p=PRESETS[preset];
   const results=await Promise.all(PERIODS.map(async period=>{
    const params:Params=period==='1w'?p.weekly:period==='1d'?p.daily:[12,26,9];
    try{return {period,signal:snapshot(await fetchBars(period),period,params,Date.now()),error:undefined}}
    catch(e){return {period,signal:undefined,error:e instanceof Error?e.message:'读取失败'}}
   }));
   if(!active)return;
   const next:Partial<Record<Period,Signal>>={},err:Partial<Record<Period,string>>={},messages:string[]=[];
   for(const item of results){
    const {period,signal,error}=item;
    if(!signal){err[period]=error;continue}
    next[period]=signal;
    const prior=seen.current[period];
    if(prior!==undefined&&signal.closeTime<prior){delete next[period];err[period]='数据时间倒退';continue}
    if(prior!==undefined&&prior<signal.firstClose)messages.push(labels[period]+' 历史检查窗口不足，可能存在未恢复信号');
    for(const cross of recoveredCrosses(prior,signal))messages.push(labels[period]+' MACD '+(cross.side>0?'金叉':'死叉')+' · '+local(cross.time)+(cross.time<signal.closeTime?'（补报）':''));
    seen.current[period]=signal.closeTime;
   }
   if(messages.length){
    const context=' · 当前日线 '+(next['1d']?stateLabel(next['1d'].state):'未知')+' / 周线 '+(next['1w']?stateLabel(next['1w'].state):'未知');
    const full=messages.map(x=>x+context);
    setNotices(prev=>[...full,...prev].slice(0,20));
    if(notifyRef.current&&typeof Notification!=='undefined'&&Notification.permission==='granted')for(const message of full){try{new Notification('BTCUSDT 永续 MACD',{body:message})}catch{}}
   }
   setData(next);setErrors(err);setUpdated(Date.now());setNow(Date.now());setLoading(false);busy=false;
  }
  void refresh();const timer=setInterval(()=>void refresh(),60000);
  return()=>{active=false;clearInterval(timer)};
 },[preset]);
 const fresh=(p:Period)=>updated&&now-updated<150000&&data[p]&&now-data[p]!.closeTime<DUR[p]?data[p]!:null;
 const w=fresh('1w'),d=fresh('1d'),plan=candidate(w,d);
 let calc:ReturnType<typeof calculateRisk>|null=null;
 try{calc=calculateRisk(Number(equity),Number(entry),Number(stop),Number(risk),side)}catch{}
 const inputClass='w-full min-w-0 rounded border border-[#3b424a] bg-[#0b0e11] px-3 py-2 text-gray-100';
 return <><section aria-label="MACD策略研究" className="max-w-7xl mx-auto w-full mb-6 bg-[#1e2329] rounded-lg border border-[#2b3139] p-4 md:p-6 text-gray-100">
  <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
   <div><h2 className="text-xl font-bold">BTCUSDT 永续 · MACD 趋势监控</h2><p className="text-sm text-gray-400 mt-1">仅使用已收盘K线 · 研究信号，非自动下单 · 4H 辅助观察</p></div>
   <div className="flex flex-wrap items-center gap-2"><label className="text-sm text-gray-300">候选策略 <select className="bg-[#0b0e11] rounded border border-[#3b424a] p-2 ml-1" value={preset} onChange={e=>{const v=e.target.value as Preset;setPreset(v);setStop(String(PRESETS[v].stop))}}><option value="A">A · 传统 4%</option><option value="B">B · 抗震荡 5%</option><option value="C">C · 低亏损 3%</option></select></label>
   <button className="rounded border border-[#3b424a] px-3 py-2 text-sm" onClick={async()=>{if(notify){setNotify(false);return}if(typeof Notification==='undefined'){setNotices(n=>['当前浏览器不支持桌面提醒',...n]);return}try{const p=await Notification.requestPermission();setNotify(p==='granted');if(p!=='granted')setNotices(n=>['桌面提醒未授权，仍显示页面内提醒',...n])}catch{setNotices(n=>['桌面提醒不可用',...n])}}}>{notify?'关闭桌面提醒':'启用桌面提醒'}</button></div>
  </div>
  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
  {PERIODS.map(period=>{const s=fresh(period),p=period==='1w'?PRESETS[preset].weekly:period==='1d'?PRESETS[preset].daily:[12,26,9];return <div key={period} className="rounded-lg bg-[#161a1e] border border-[#2b3139] p-4 min-w-0"><div className="flex justify-between text-sm text-gray-400"><span>{labels[period]}</span><span>{p.join('/')}</span></div><div className={'text-xl font-bold mt-2 '+col(s?.state??0)}>{s?stateLabel(s.state):loading?'读取中':'未知 / 数据异常'}</div>{s?<><div className="text-xs mt-2 text-gray-300 tabular-nums">DIF {fmt(s.dif)} · DEA {fmt(s.dea)}</div><div className="text-xs text-gray-400 mt-1">收盘 {utc(s.closeTime)}</div><div className="text-xs text-gray-400 mt-1">最近交叉：{s.lastCross?(s.lastCross.side>0?'金叉 ':'死叉 ')+local(s.lastCross.time):'未识别'}</div></>:<p className="text-xs text-gray-400 mt-2">{errors[period]||'等待最新有效行情'}</p>}</div>})}
  </div>
  <div className="mt-3 rounded-lg border border-[#3b424a] p-3 flex flex-wrap gap-3 justify-between items-center"><div><span className="text-gray-400 text-sm">日线收盘候选： </span><strong className={col(plan==='LONG'?1:plan==='SHORT'?-1:0)}>{plan==='LONG'?'同向多头研究信号':plan==='SHORT'?'同向空头研究信号':'WAIT · 无确认候选'}</strong><p className="text-xs text-gray-400 mt-1">仅当日线新交叉与周线状态同向；未追踪实际仓位，反向日线交叉需自行核对退出条件。</p></div><span className="text-xs text-gray-400">{updated?'最近检查 '+local(updated):'尚未检查'}</span></div>
  <div className="mt-5 grid grid-cols-1 lg:grid-cols-2 gap-5">
  <div className="min-w-0"><h3 className="font-semibold mb-2">新交叉提醒</h3><p className="text-xs text-gray-400 mb-2">每分钟检查；首次打开只建立基线，不重发旧信号。同一页面恢复连接后补报窗口内交叉；日线/周线为本次检查状态，并非历史交叉时状态。页面关闭或浏览器休眠时不保证提醒。</p><div className="max-h-48 overflow-auto text-sm space-y-2" aria-live="polite">{notices.length?notices.map((n,i)=><p key={i} className="p-2 rounded bg-[#161a1e] break-words">{n}</p>):<p className="text-gray-400 p-3 bg-[#161a1e] rounded">暂无新确认交叉</p>}</div></div>
  <div className="min-w-0"><h3 className="font-semibold mb-2">全仓 5× · 风险与止损计算</h3><div className="grid grid-cols-2 gap-3 text-sm">
  <label>账户权益 (USDT)<input className={inputClass} type="number" min="0" value={equity} onChange={e=>setEquity(e.target.value)} placeholder="本地输入"/></label>
  <label>计划开仓价<input className={inputClass} type="number" min="0" value={entry} onChange={e=>setEntry(e.target.value)} placeholder="输入合约价格"/></label>
  <label>单笔风险 (%)<input className={inputClass} type="number" min=".1" max="1" step=".1" value={risk} onChange={e=>setRisk(e.target.value)}/></label>
  <label>价格止损 (%)<input className={inputClass} type="number" min=".1" max="99" step=".1" value={stop} onChange={e=>setStop(e.target.value)}/></label>
  <label>方向<select className={inputClass} value={side} onChange={e=>setSide(e.target.value as 'long'|'short')}><option value="long">做多</option><option value="short">做空</option></select></label>
  <button className="self-end rounded border border-[#3b424a] p-2" disabled={!fresh('4h')} onClick={()=>{const s=fresh('4h');if(s)setEntry(String(s.price))}}>使用最近4H收盘价</button>
  </div>
  {calc?<div className="mt-3 grid grid-cols-2 gap-2 text-sm bg-[#161a1e] rounded p-3 tabular-nums break-words"><div>止损参考价<br/><strong className="text-[#f6465d]">{fmt(calc.stop)}</strong></div><div>风险预算<br/><strong>{fmt(calc.budget)} U</strong></div><div>理论数量<br/><strong>{fmt(calc.qty,8)} BTC</strong></div><div>初始保证金<br/><strong>{fmt(calc.margin)} U</strong></div><div>名义价值<br/><strong>{fmt(calc.notional)} U</strong></div><div>预估双边成本<br/><strong>{fmt(calc.cost)} U</strong></div>{calc.marginPercent>10&&<p className="col-span-2 text-[#f0b90b]">保证金超过权益10%，请重新评估仓位。</p>}</div>:<p className="text-xs text-gray-400 mt-3">输入有效权益、价格及不超过1%的风险预算。</p>}
  <p className="text-xs text-gray-400 mt-2">预留每边0.07%模拟成本；不含资金费率、极端滑点及强平机制。数量需按交易所规则向下取整。数据仅在本页面内存，不上传。</p></div>
  </div>
 </section><PositionJournal preset={preset} daily={d}/></>
}
