// Read-only endpoints used by the existing BTC monitor. No arbitrary host, credentials, redirects or private account endpoints.
const allowed=new Map([
 ['api.binance.com',new Set(['/api/v3/ticker/24hr','/api/v3/klines'])],
 ['fapi.binance.com',new Set(['/fapi/v1/klines','/fapi/v1/depth','/fapi/v1/openInterest','/futures/data/globalLongShortAccountRatio','/fapi/v1/premiumIndex'])]
]);
const intervals=new Set(['1m','3m','5m','15m','30m','1h','2h','4h','6h','8h','12h','1d','3d','1w','1M']);
export function validateTarget(raw){
 if(typeof raw!=='string'||raw.length>2048)throw Error('Invalid URL');
 const u=new URL(raw);
 if(u.protocol!=='https:'||u.username||u.password||u.port||u.hash||!allowed.get(u.hostname)?.has(u.pathname))throw Error('Target not allowed');
 const keys=[...u.searchParams.keys()];
 if(new Set(keys).size!==keys.length||u.searchParams.get('symbol')!=='BTCUSDT')throw Error('Invalid symbol or duplicate parameters');
 let permitted=['symbol'];
 if(u.pathname.endsWith('/klines')){
  permitted.push('interval','limit');
  if(!intervals.has(u.searchParams.get('interval')))throw Error('Invalid interval');
  const n=u.searchParams.get('limit');if(n!==null&&(!/^\d+$/.test(n)||Number(n)<1||Number(n)>1500))throw Error('Invalid limit');
 }else if(u.pathname.endsWith('/depth')){
  permitted.push('limit');const n=u.searchParams.get('limit');if(n!==null&&(!/^\d+$/.test(n)||Number(n)<1||Number(n)>1000))throw Error('Invalid limit');
 }else if(u.pathname.endsWith('/globalLongShortAccountRatio')){
  permitted.push('period','limit');if(u.searchParams.get('period')!=='5m'||u.searchParams.get('limit')!=='1')throw Error('Invalid ratio query');
 }
 if(keys.some(k=>!permitted.includes(k)))throw Error('Invalid query parameter');
 return u.toString();
}
export async function publicMarketFetch(raw,fetcher=fetch){
 const target=validateTarget(raw);
 return fetcher(target,{method:'GET',redirect:'error',headers:{Accept:'application/json'}});
}
