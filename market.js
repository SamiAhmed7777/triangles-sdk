// TRI-MARKET/1: offline, read-only market data; no trust or settlement implied.
export const PAIRS = Object.freeze(['BTC', 'ETH', 'USDT']);
const SCALE = 10n ** 18n;
const TRI_SCALE = 10n ** 6n;
const MAX_TRI = 2222222n * TRI_SCALE;
const HOUR = 3600;
const MAX_RECORDS = 10000;
const MAX_COUNT = 1000000;
const networks = ['mainnet', 'testnet'];

function check(ok, reason) {
    if (!ok) throw new TypeError(reason);
}
function record(value) {
    return value !== null && typeof value === 'object' &&
        (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
}
function epoch(value) {
    return Number.isSafeInteger(value) && value > 0;
}
function units(value, decimals) {
    check(typeof value === 'string' && value.length <= 38 &&
        /^(0|[1-9][0-9]{0,17})(\.[0-9]+)?$/.test(value), 'invalid decimal');
    const [whole, fraction = ''] = value.split('.');
    check(fraction.length <= decimals, 'too many decimal places');
    const result = BigInt(whole) * 10n ** BigInt(decimals) +
        BigInt(fraction.padEnd(decimals, '0') || '0');
    check(result > 0n, 'amount must be positive');
    return result;
}
function decimal(value) {
    const whole = value / SCALE;
    const fraction = (value % SCALE).toString().padStart(18, '0').replace(/0+$/, '');
    return whole.toString() + (fraction ? '.' + fraction : '');
}
function quote(source) {
    check(record(source) && Object.keys(source).length === 3 &&
        ['price', 'source', 'tradeCount'].every(key => Object.hasOwn(source, key)), 'invalid quote');
    const { price, source: kind, tradeCount } = source;
    units(price, 18);
    check(kind === 'reference' || kind === 'reported-settlement', 'invalid source');
    check(Number.isSafeInteger(tradeCount) && tradeCount >= 0 && tradeCount <= MAX_COUNT &&
        (kind === 'reference' ? tradeCount === 0 : tradeCount > 0), 'invalid trade count');
    return { price, source: kind, tradeCount };
}
export function validateMarketSnapshot(snapshot, { network, now } = {}) {
    check(networks.includes(network) && epoch(now), 'explicit network and time required');
    check(record(snapshot) && Object.keys(snapshot).length === 4 &&
        ['version', 'network', 'asOf', 'quotes'].every(key => Object.hasOwn(snapshot, key)) &&
        snapshot.version === 'TRI-MARKET/1', 'invalid snapshot version or fields');
    check(snapshot.network === network, 'wrong network');
    check(epoch(snapshot.asOf) && snapshot.asOf <= now + 60, 'invalid snapshot timestamp');
    check(record(snapshot.quotes), 'invalid quotes');
    check(Object.keys(snapshot.quotes).every(pair => PAIRS.includes(pair)), 'unsupported quote');
    const quotes = {};
    for (const pair of PAIRS) {
        if (Object.hasOwn(snapshot.quotes, pair)) quotes[pair] = quote(snapshot.quotes[pair]);
    }
    return { version: 'TRI-MARKET/1', network, asOf: snapshot.asOf, quotes };
}
export function marketRows(snapshot, options) {
    const clean = validateMarketSnapshot(snapshot, options);
    const stale = options.now - clean.asOf > HOUR;
    return PAIRS.map(pair => {
        const q = clean.quotes[pair];
        if (!q) return { pair: 'TRI/' + pair, status: 'unavailable', price: null };
        return {
            pair: 'TRI/' + pair, status: stale ? 'stale' : 'reported',
            price: q.price, asOf: clean.asOf, tradeCount: q.tradeCount,
            source: q.source === 'reference' ? 'reference (unverified)' : 'reported settlement (unverified)'
        };
    });
}
// Caller supplies reported records; this never authenticates or verifies chain settlement.
// All amounts are actual reported totals, not offer prices.
// Reject duplicate IDs within an import, including across different pairs.
// Aggregate only the preceding hour. Floor once at 18 places; omit sub-resolution values.
export function summarizeReportedTrades(trades, { network, now } = {}) {
    check(networks.includes(network) && epoch(now), 'explicit network and time required');
    check(Array.isArray(trades) && trades.length <= MAX_RECORDS, 'invalid trade list');
    const seen = new Set();
    const sums = Object.fromEntries(PAIRS.map(pair => [pair, { tri: 0n, quote: 0n, count: 0 }]));
    for (const trade of trades) {
        check(record(trade) && trade.network === network && PAIRS.includes(trade.pair), 'invalid trade');
        check(typeof trade.id === 'string' && /^[a-f0-9]{64}$/.test(trade.id) &&
            !seen.has(trade.id), 'duplicate or invalid reported trade ID');
        seen.add(trade.id);
        check(epoch(trade.at) && trade.at <= now, 'invalid trade timestamp');
        const tri = units(trade.triAmount, 6);
        check(tri <= MAX_TRI, 'TRI amount exceeds cap');
        const other = units(trade.quoteAmount, 18);
        if (now - trade.at > HOUR) continue;
        const sum = sums[trade.pair];
        sum.tri += tri;
        sum.quote += other;
        sum.count++;
    }
    const quotes = {};
    for (const pair of PAIRS) {
        const { tri, quote: total, count } = sums[pair];
        if (!count) continue;
        const rate = total * TRI_SCALE / tri;
        if (!rate) continue;
        const price = decimal(rate);
        // Omit values outside the common representable price range.
        if (price.split('.')[0].length > 18) continue;
        quotes[pair] = { price, source: 'reported-settlement', tradeCount: count };
    }
    return validateMarketSnapshot({ version: 'TRI-MARKET/1', network, asOf: now, quotes }, { network, now });
}

// Deterministic UTC daily OHLCV preview from caller-reported records.
// No synthetic candles, no network access, no assertion of settlement.
export function dailyReportedCandles(trades, { network, now } = {}) {
    check(networks.includes(network) && epoch(now), 'explicit network and time required');
    check(Array.isArray(trades) && trades.length <= MAX_RECORDS, 'invalid trade list');
    const seen = new Set();
    const groups = new Map();
    const cmp = (a,b) => a.quote*b.tri < b.quote*a.tri ? -1 :
        a.quote*b.tri > b.quote*a.tri ? 1 : 0;
    for (const trade of trades) {
        check(record(trade) && trade.network === network && PAIRS.includes(trade.pair), 'invalid trade');
        check(typeof trade.id === 'string' && /^[a-f0-9]{64}$/.test(trade.id) &&
            !seen.has(trade.id), 'duplicate or invalid reported trade ID');
        seen.add(trade.id);
        check(epoch(trade.at) && trade.at <= now, 'invalid trade timestamp');
        const tri = units(trade.triAmount, 6);
        check(tri <= MAX_TRI, 'TRI amount exceeds cap');
        const other = units(trade.quoteAmount, 18);
        const start = Math.floor(trade.at / 86400) * 86400;
        const key = start + ':' + trade.pair;
        const group = groups.get(key) || {start,pair:trade.pair,items:[]};
        group.items.push({id:trade.id,at:trade.at,tri,quote:other});
        groups.set(key,group);
    }
    return [...groups.values()].sort((a,b)=>a.start-b.start || PAIRS.indexOf(a.pair)-PAIRS.indexOf(b.pair)).map(group=>{
        const items=group.items.sort((a,b)=>a.at-b.at || (a.id < b.id ? -1 : 1));
        let high=items[0], low=items[0], triVolume=0n, quoteVolume=0n;
        for(const item of items){
            if(cmp(item,high)>0) high=item;
            if(cmp(item,low)<0) low=item;
            triVolume+=item.tri;
            quoteVolume+=item.quote;
        }
        const price = item => {
            const rate = item.quote * TRI_SCALE / item.tri;
            return rate === 0n ? null : decimal(rate);
        };
        return {
            version:'TRI-CANDLE-PREVIEW/1',network,pair:group.pair,start:group.start,
            intervalSeconds:86400,source:'reported-settlement (unverified)',
            open:price(items[0]),high:price(high),low:price(low),close:price(items.at(-1)),
            triVolume:decimal(triVolume * (SCALE/TRI_SCALE)),quoteVolume:decimal(quoteVolume),
            tradeCount:items.length,partial:now-group.start<86400
        };
    });
}
