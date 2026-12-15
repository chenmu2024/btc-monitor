export async function onRequestGet(){
 try{
  const r=await fetch('https://fapi.binance.com/fapi/v1/premiumIndex?symbol=BTCUSDT',{redirect:'error',headers:{Accept:'application/json'}});
  if(!r.ok)throw Error('upstream');
  const x=await r.json();if(x.symbol!=='BTCUSDT'||!Number.isFinite(Number(x.markPrice))||Number(x.markPrice)<=0||!Number.isFinite(x.time))throw Error('invalid market');
  return Response.json({symbol:x.symbol,markPrice:x.markPrice,time:x.time},{headers:{'Cache-Control':'no-store'}});
 }catch{return Response.json({error:'Mark price unavailable'},{status:502})}
}
