import {test} from 'node:test';
import assert from 'node:assert/strict';
import {snapshot,calculateRisk,candidate,newCross,recoveredCrosses,DUR,PRESETS} from '../services/macd.ts';
const h=DUR['4h'],start=1704067200000;
const bars=Array.from({length:150},(_,i)=>[start+i*h,'100','100','100',String(100+Math.sin(i/8)*10),'0',start+(i+1)*h-1]);
test('unclosed bar ignored, no future leakage',()=>{const now=start+149*h+100;const a=snapshot(bars,'4h',[12,26,9],now);const changed=bars.map((r,i)=>i===149?[...r.slice(0,4),'999999',...r.slice(5)]:r);assert.deepEqual(snapshot(changed,'4h',[12,26,9],now),a);assert.equal(a.closeTime,start+149*h)});
test('reject missing duplicate stale and invalid bars',()=>{const now=start+150*h;assert.throws(()=>snapshot(bars.filter((_,i)=>i!==30),'4h',[12,26,9],now));assert.throws(()=>snapshot([...bars.slice(0,149),bars[148]],'4h',[12,26,9],now));assert.throws(()=>snapshot(bars,'4h',[12,26,9],now+2*h));assert.throws(()=>snapshot(bars.slice(0,30),'4h',[12,26,9],now))});
test('first load and duplicate crossings do not notify',()=>{const s={...snapshot(bars,'4h',[12,26,9],start+150*h),cross:1};assert.equal(newCross(undefined,s),false);assert.equal(newCross(s.closeTime,s),false);assert.equal(newCross(s.closeTime-h,s),true)});
test('candidate only when daily cross and weekly agree',()=>{const s=snapshot(bars,'4h',[12,26,9],start+150*h);assert.equal(candidate({...s,state:1},{...s,cross:1}),'LONG');assert.equal(candidate({...s,state:-1},{...s,cross:1}),'WAIT');assert.equal(candidate({...s,state:1,closeTime:s.closeTime+h},{...s,cross:1}),'WAIT');assert.equal(candidate(null,s),'WAIT');assert.equal(candidate(s,{...s,cross:0}),'WAIT')});
test('risk includes entry and exit cost, both sides',()=>{for(const side of ['long','short']){const r=calculateRisk(10000,50000,5,.5,side);assert.equal(r.stop,side==='long'?47500:52500);assert.ok(Math.abs(r.priceLoss+r.cost-50)<1e-8);assert.equal(r.margin,r.notional/5)}assert.throws(()=>calculateRisk(10000,50000,5,2,'long'));assert.throws(()=>calculateRisk(0,50000,5,.5,'long'))});
test('frozen presets',()=>{assert.deepEqual(PRESETS.B,{weekly:[8,21,5],daily:[9,22,6],stop:5})});

test('recover crossings after poll gap without duplicates',()=>{const s=snapshot(bars,'4h',[12,26,9],start+150*h);const prior=start+110*h;const found=recoveredCrosses(prior,s);assert.ok(found.length>0);assert.ok(found.every(x=>x.time>prior));assert.deepEqual(recoveredCrosses(s.closeTime,s),[]);assert.deepEqual(recoveredCrosses(undefined,s),[])});
test('refuse previous candle immediately after next close',()=>{assert.throws(()=>snapshot(bars,'4h',[12,26,9],start+151*h))});
