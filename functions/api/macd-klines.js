// Dedicated read-only Binance public futures endpoint; no arbitrary target URL.
export async function onRequestGet({request}) {
 const period=new URL(request.url).searchParams.get('interval');
 if(!['4h','1d','1w'].includes(period))return Response.json({error:'Invalid interval'},{status:400});
 const url='https://fapi.binance.com/fapi/v1/klines?symbol=BTCUSDT&interval='+period+'&limit=500';
 try {
  const res=await fetch(url,{redirect:'error',headers:{Accept:'application/json'}});
  if(!res.ok)return Response.json({error:'Upstream unavailable'},{status:502});
  const rows=await res.json();
  if(!Array.isArray(rows))return Response.json({error:'Invalid upstream data'},{status:502});
  return Response.json(rows,{headers:{'Cache-Control':'no-store'}});
 }catch{return Response.json({error:'Upstream unavailable'},{status:502});}
}
