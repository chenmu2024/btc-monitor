import {chromium} from 'playwright';
import {spawn} from 'node:child_process';
import assert from 'node:assert/strict';
const base='http://127.0.0.1:4173';
const server=spawn('npm',['run','preview','--','--host','127.0.0.1','--port','4173','--strictPort'],{stdio:'inherit'});
const delay=ms=>new Promise(r=>setTimeout(r,ms));
const durations={'5m':300000,'15m':900000,'30m':1800000,'1h':3600000,'4h':14400000,'1d':86400000,'1w':604800000};
const now=Date.UTC(2026,11,15,9,10);
function bars(period,n=500,stale=false){
 const step=durations[period]??3600000,offset=period==='1w'?Date.UTC(1970,0,5):0;
 let last=Math.floor((now-offset)/step)*step+offset;
 if(stale)last-=step*2;
 return Array.from({length:n},(_,i)=>{
  const t=last-(n-1-i)*step;
  const c=50000+i*10+Math.sin(i/9)*1000;
  return [t,String(c-10),String(c+50),String(c-50),String(c),'10',t+step-1,'500000',100,'5','250000','0'];
 });
}
let browser;
try{
 let ready=false;for(let i=0;i<60;i++){try{if((await fetch(base)).ok){ready=true;break}}catch{}await delay(250)}
 assert.ok(ready,'preview server unavailable');
 browser=await chromium.launch({headless:true});
 for(const width of [1280,390]){
  const context=await browser.newContext({viewport:{width,height:900},serviceWorkers:'block'});
  const page=await context.newPage();let stale=false,errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.clock.setFixedTime(new Date(now));
  await page.routeWebSocket('wss://**',ws=>{});
  await page.route('**/*',async route=>{
   const u=new URL(route.request().url());
   if(u.origin!==base)return route.abort();
   if(u.pathname==='/api/macd-klines')return route.fulfill({json:bars(u.searchParams.get('interval'),500,stale)});
   if(u.pathname==='/api/position-mark')return route.fulfill({json:{symbol:'BTCUSDT',markPrice:'49000',time:now}});
   if(u.pathname==='/api/history')return route.fulfill({json:[]});
   if(u.pathname==='/api/proxy'){
    const target=new URL(u.searchParams.get('url'));
    let data={};
    if(target.pathname.endsWith('/klines'))data=bars(target.searchParams.get('interval'),Number(target.searchParams.get('limit')||500));
    else if(target.pathname.endsWith('/ticker/24hr'))data={symbol:'BTCUSDT',lastPrice:'50000',priceChangePercent:'1'};
    else if(target.pathname.endsWith('/depth'))data={bids:[['49999','1']],asks:[['50001','1']]};
    else if(target.pathname.endsWith('/openInterest'))data={openInterest:'1000'};
    else if(target.pathname.endsWith('/globalLongShortAccountRatio'))data=[{longShortRatio:'1'}];
    else if(target.pathname.endsWith('/premiumIndex'))data={lastFundingRate:'0.0001'};
    return route.fulfill({json:data});
   }
   return route.continue();
  });
  await page.goto(base,{waitUntil:'domcontentloaded'});
  const panel=page.getByRole('region',{name:'MACD策略研究'});
  await panel.getByText(/DIF .*DEA/).last().waitFor({timeout:15000});
  assert.equal(await panel.getByText(/DIF .*DEA/).count(),3);
  await panel.getByLabel('账户权益 (USDT)').fill('10000');
  await panel.getByLabel('计划开仓价').fill('50000');
  await panel.getByText('48,000',{exact:true}).waitFor();
  await panel.getByLabel('候选策略').selectOption('B');
  await panel.getByText('47,500',{exact:true}).waitFor();
  await panel.getByLabel('方向').selectOption('short');
  await panel.getByText('52,500',{exact:true}).waitFor();
  await panel.getByText(/DIF .*DEA/).last().waitFor({timeout:15000});
  assert.equal(await panel.getByText(/DIF .*DEA/).count(),3);
  assert.equal(await panel.getByText('暂无新确认交叉').count(),1);
  const bounds=await panel.evaluate(el=>({scroll:el.scrollWidth,client:el.clientWidth,left:el.getBoundingClientRect().left,right:el.getBoundingClientRect().right,viewport:innerWidth}));
  assert.ok(bounds.scroll<=bounds.client+2 && bounds.left>=-1 && bounds.right<=bounds.viewport+1,JSON.stringify(bounds));
  const journal=page.getByRole('region',{name:'本地持仓与复盘'});
  await journal.getByLabel('开仓时权益 (USDT)').fill('10000');
  await journal.getByLabel('持仓开仓价').fill('50000');
  await journal.getByLabel('持仓数量 (BTC)').fill('0.02');
  await journal.getByLabel('计划止损价').fill('47500');
  await journal.getByRole('button',{name:'保存持仓记录'}).click();
  await journal.getByText('-20 U',{exact:true}).waitFor({timeout:15000});
  await page.reload({waitUntil:'domcontentloaded'});
  await journal.getByText('-20 U',{exact:true}).waitFor({timeout:15000});
  await journal.getByLabel('实际或模拟平仓价').fill('51000');
  await journal.getByLabel('总手续费 (USDT)').fill('2');
  await journal.getByLabel('净资金费 (收入正/支出负)').fill('-1');
  await journal.getByRole('button',{name:'记录平仓（不下单）'}).click();
  await journal.getByText('17 U',{exact:true}).first().waitFor();
  await page.reload({waitUntil:'domcontentloaded'});
  await journal.getByText('17 U',{exact:true}).first().waitFor();
  const backup=await page.evaluate(()=>localStorage.getItem('btc-monitor-journal-v1'));
  assert.ok(backup);
  await journal.getByLabel('导入备份',{exact:true}).setInputFiles({name:'bad.json',mimeType:'application/json',buffer:Buffer.from('{bad')});
  await journal.getByRole('alert').first().waitFor();
  assert.equal(await page.evaluate(()=>localStorage.getItem('btc-monitor-journal-v1')),backup);
  await journal.getByLabel('导入备份',{exact:true}).setInputFiles({name:'empty.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({version:1,position:null,trades:[]}))});
  await journal.getByText(/备份预览：0笔/).waitFor();
  assert.equal(await journal.getByRole('button',{name:'确认恢复'}).isDisabled(),true);
  await journal.getByLabel('我确认替换当前记录').check();
  await journal.getByRole('button',{name:'确认恢复'}).click();
  await journal.getByText('暂无平仓记录').waitFor();
  await journal.getByLabel('导入备份',{exact:true}).setInputFiles({name:'restore.json',mimeType:'application/json',buffer:Buffer.from(backup)});
  await journal.getByText(/备份预览：1笔/).waitFor();
  await journal.getByLabel('我确认替换当前记录').check();
  await journal.getByRole('button',{name:'确认恢复'}).click();
  await journal.getByText('17 U',{exact:true}).first().waitFor();
  console.log('BACKUP PASS',width,'malformed rejection, preview, explicit replace, restore');
  const jb=await journal.evaluate(el=>({scroll:el.scrollWidth,client:el.clientWidth}));
  assert.ok(jb.scroll<=jb.client+2,JSON.stringify(jb));
  console.log('JOURNAL PASS',width,'manual position, mark PnL, close, local persistence');
  stale=true;await panel.getByLabel('候选策略').selectOption('C');
  await panel.getByText('等待最新已收盘K线').first().waitFor({timeout:15000});
  assert.equal(await panel.getByText('等待最新已收盘K线').count(),3);
  assert.equal(await panel.getByText(/WAIT · 无确认候选/).count(),1);
  assert.deepEqual(errors,[]);
  console.log('BROWSER PASS',width,'closed candles, A/B/C switch, long/short, stale data, panel overflow');
  await context.close();
 }
}finally{if(browser)await browser.close();server.kill('SIGTERM')}
