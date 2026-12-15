import {validateTarget,publicMarketFetch} from '../../lib/public-market-proxy.js';
const headers={'Content-Type':'application/json','Access-Control-Allow-Origin':'*','Cache-Control':'no-store'};
export async function onRequest({request}){
 if(request.method==='OPTIONS')return new Response(null,{headers:{...headers,'Access-Control-Allow-Methods':'GET, OPTIONS'}});
 if(request.method!=='GET')return Response.json({error:'Method not allowed'},{status:405,headers});
 const raw=new URL(request.url).searchParams.get('url');
 try{validateTarget(raw)}catch{return Response.json({error:'Target not allowed'},{status:400,headers})}
 try{const res=await publicMarketFetch(raw);if(!res.ok)return Response.json({error:'Market data unavailable'},{status:502,headers});return Response.json(await res.json(),{headers:{...headers,'Cache-Control':'public, max-age=3'}})}catch{return Response.json({error:'Market data unavailable'},{status:502,headers})}
}
