import test from 'node:test';
import assert from 'node:assert/strict';
import { validateMarketSnapshot, marketRows, summarizeReportedTrades } from './market.js';
const now = 1800000000;
const network = 'testnet';
const options = {now, network};
const sample = () => ({version:'TRI-MARKET/1',network,asOf:now,quotes:{
  BTC:{price:'0.00000125',source:'reference',tradeCount:0},
  USDT:{price:'0.125',source:'reported-settlement',tradeCount:2}
}});
const trade = (n, fields = {}) => ({id:n.toString(16).padStart(64,'0'),network,pair:'USDT',at:now,triAmount:'2',quoteAmount:'1',...fields});
test('explicit provenance and missing quote', () => {
  const [btc, eth, usdt] = marketRows(sample(),options);
  assert.equal(btc.source,'reference (unverified)');
  assert.deepEqual(eth,{pair:'TRI/ETH',status:'unavailable',price:null});
  assert.equal(usdt.source,'reported settlement (unverified)');
});
test('stale and future boundaries', () => {
  const s=sample(); s.asOf=now-3600;
  assert.equal(marketRows(s,options)[0].status,'reported');
  s.asOf--; assert.equal(marketRows(s,options)[0].status,'stale');
  s.asOf=now+60; assert.doesNotThrow(()=>marketRows(s,options));
  s.asOf++; assert.throws(()=>marketRows(s,options));
});
test('wrong network, version and missing context fail closed', () => {
  assert.throws(()=>validateMarketSnapshot(sample(),{network:'mainnet',now}));
  assert.throws(()=>validateMarketSnapshot(sample()));
  assert.throws(()=>validateMarketSnapshot({...sample(),version:'other'},options));
});
test('invalid prices rejected', () => {
  for (const price of [0.125,'0','-1','1e-8','01','1.','0.0000000000000000001','1234567890123456789','NaN']) {
    const s=sample(); s.quotes.BTC.price=price;
    assert.throws(()=>validateMarketSnapshot(s,options));
  }
});
test('invalid source, count and unsupported market rejected',()=>{
  for(const changes of [{source:'verified'},{tradeCount:1},{source:'reported-settlement',tradeCount:0},{tradeCount:1000001}]){
    const s=sample(); Object.assign(s.quotes.BTC,changes);
    assert.throws(()=>validateMarketSnapshot(s,options));
  }
  const s=sample(); s.quotes.USD=s.quotes.USDT;
  assert.throws(()=>validateMarketSnapshot(s,options));
});
test('weighted by TRI amount, not average of prices; all markets',()=>{
  const s=summarizeReportedTrades([trade(1),trade(2,{triAmount:'8',quoteAmount:'6'}),
    trade(3,{pair:'BTC',triAmount:'3',quoteAmount:'0.00000001'}),
    trade(4,{pair:'ETH',triAmount:'1',quoteAmount:'0.00003'})],options);
  assert.equal(s.quotes.USDT.price,'0.7');
  assert.equal(s.quotes.USDT.tradeCount,2);
  assert.equal(s.quotes.BTC.price,'0.000000003333333333');
  assert.equal(s.quotes.ETH.price,'0.00003');
});
test('old trades excluded; no fake zero price',()=>{
  const s=summarizeReportedTrades([trade(1,{at:now-3601})],options);
  assert.deepEqual(s.quotes,{});
  assert.deepEqual(summarizeReportedTrades([trade(2,{triAmount:'2',quoteAmount:'0.000000000000000001'})],options).quotes,{});
});
test('invalid trade, duplicate, future and cap',()=>{
  assert.throws(()=>summarizeReportedTrades([trade(1),trade(1,{pair:'ETH'})],options));
  for(const fields of [{at:now+1},{network:'mainnet'},{triAmount:'1.0000001'},{triAmount:'2222222.000001'},{quoteAmount:'0'},{id:'not-a-hash'}])
    assert.throws(()=>summarizeReportedTrades([trade(1,fields)],options));
});
import { dailyReportedCandles } from './market.js';
test('daily OHLCV deterministic, sorted by UTC and no synthetic days',()=>{
  const start=Math.floor(now/86400)*86400-86400*3;
  const records=[
    trade(5,{at:start+86400*2,triAmount:'9',quoteAmount:'9'}),
    trade(3,{at:start+3,triAmount:'4',quoteAmount:'1'}),
    trade(1,{at:start+1,triAmount:'2',quoteAmount:'1'}),
    trade(2,{at:start+2,triAmount:'2',quoteAmount:'3'})
  ];
  const candles=dailyReportedCandles(records,options);
  assert.equal(candles.length,2);
  const c=candles[0];
  assert.deepEqual([c.open,c.high,c.low,c.close,c.triVolume,c.quoteVolume,c.tradeCount],
    ['0.5','1.5','0.25','0.25','8','5',3]);
  assert.equal(c.source,'reported-settlement (unverified)');
  assert.deepEqual(candles,dailyReportedCandles(records.reverse(),options));
  assert.equal(candles[1].start,start+86400*2);
});
test('current candle is partial, duplicate record is rejected',()=>{
  assert.equal(dailyReportedCandles([trade(1)],options)[0].partial,true);
  assert.throws(()=>dailyReportedCandles([trade(1),trade(1)],options));
});
test('below-resolution candle price is unavailable rather than zero',()=>{
  const [c]=dailyReportedCandles([trade(1,{triAmount:'2',quoteAmount:'0.000000000000000001'})],options);
  assert.equal(c.open,null);
});

test('canonical interop fixture shared with both wallet parsers', () => {
    const json = '{"version":"TRI-MARKET/1","network":"mainnet","asOf":1800000000,"quotes":{"BTC":{"price":"0.00000001","source":"reference","tradeCount":0},"ETH":{"price":"0.000035710000000001","source":"reported-settlement","tradeCount":2}}}';
    const value = JSON.parse(json);
    const ctx = {network:'mainnet',now:1800000000};
    assert.deepEqual(validateMarketSnapshot(value, ctx), value);
    assert.equal(JSON.stringify(validateMarketSnapshot(value, ctx)), json);
    assert.equal(marketRows(value, ctx)[1].price,'0.000035710000000001');
    assert.equal(marketRows(value, ctx)[2].status,'unavailable');
    assert.throws(()=>validateMarketSnapshot({...value,extra:true},ctx));
    assert.throws(()=>validateMarketSnapshot({...value,asOf:0},ctx));
    assert.throws(()=>validateMarketSnapshot(value,{...ctx,now:0}));
    assert.throws(()=>validateMarketSnapshot({...value,asOf:Number.MAX_SAFE_INTEGER+1},ctx));
    assert.throws(()=>validateMarketSnapshot({...value,quotes:{...value.quotes,BTC:{...value.quotes.BTC,extra:true}}},ctx));
});
