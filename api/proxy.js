import {validateTarget,publicMarketFetch} from '../lib/public-market-proxy.js';
export default async function handler(req,res){
 if(req.method!=='GET')return res.status(405).json({error:'Method not allowed'});
 const raw=req.query.url;
 try{validateTarget(raw)}catch{return res.status(400).json({error:'Target not allowed'})}
 try{const upstream=await publicMarketFetch(raw);if(!upstream.ok)return res.status(502).json({error:'Market data unavailable'});const data=await upstream.json();res.setHeader('Cache-Control','s-maxage=3');return res.status(200).json(data)}catch{return res.status(502).json({error:'Market data unavailable'})}
}
