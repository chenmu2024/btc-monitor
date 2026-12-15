import {test} from 'node:test';
import assert from 'node:assert/strict';
import {validateTarget,publicMarketFetch} from '../lib/public-market-proxy.js';
test('existing market requests permitted',()=>{
 for(const url of ['https://api.binance.com/api/v3/ticker/24hr?symbol=BTCUSDT','https://api.binance.com/api/v3/klines?symbol=BTCUSDT&interval=1d&limit=365','https://fapi.binance.com/fapi/v1/klines?symbol=BTCUSDT&interval=4h&limit=500','https://fapi.binance.com/fapi/v1/depth?symbol=BTCUSDT&limit=50','https://fapi.binance.com/fapi/v1/openInterest?symbol=BTCUSDT','https://fapi.binance.com/fapi/v1/premiumIndex?symbol=BTCUSDT','https://fapi.binance.com/futures/data/globalLongShortAccountRatio?symbol=BTCUSDT&period=5m&limit=1'])assert.equal(validateTarget(url),url);
});
test('reject internal destinations, fake domains, credentials, forbidden paths and query abuse',()=>{
 for(const url of ['http://127.0.0.1/','https://169.254.169.254/','https://api.binance.com.evil.test/api/v3/klines?symbol=BTCUSDT','https://user:password@api.binance.com/api/v3/ticker/24hr?symbol=BTCUSDT','https://fapi.binance.com/fapi/v1/order?symbol=BTCUSDT','https://api.binance.com/api/v3/klines?symbol=BTCUSDT&symbol=ETHUSDT&interval=1d','https://api.binance.com/api/v3/klines?symbol=BTCUSDT&interval=1d&limit=99999','https://api.binance.com/api/v3/ticker/24hr?symbol=BTCUSDT&url=http://127.0.0.1'])assert.throws(()=>validateTarget(url));
});
test('redirects disabled and invalid target never fetched',async()=>{
 let calls=0;const mock=async(url,opts)=>{calls++;assert.equal(opts.redirect,'error');assert.equal(opts.method,'GET');return {ok:true}};
 await publicMarketFetch('https://fapi.binance.com/fapi/v1/premiumIndex?symbol=BTCUSDT',mock);
 await assert.rejects(publicMarketFetch('https://localhost/',mock));assert.equal(calls,1);
});
