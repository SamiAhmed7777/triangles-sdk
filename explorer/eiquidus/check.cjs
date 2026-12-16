'use strict';
const assert = require('node:assert/strict');
const {createRequire} = require('node:module');
const path = require('node:path');
const upstream = createRequire(path.resolve('package.json'));
assert.equal(upstream('./package.json').version, '1.103.0');
const lib = upstream('./lib/explorer');
const Decimal = upstream('decimal.js');
const install = require('./tri7.cjs');
const owner = 'TWrw4PfBWQkanfBfEVrAhLkhjyJaMQLNE6';
const other = 'TBJZfB8YUHdo1iXSa1TRtoycL8rHAmiUPk';
const marker = {n:0, value:0, value_sats:0,
    scriptPubKey:{type:'nulldata', script_hex:'', asm:'', addresses:null}};
const output = (n, units, address = owner) => ({n, value:units / 1e6, value_sats:units,
    scriptPubKey:{type:'pubkey', addresses:[address]}});
const input = (address = owner) => ({addresses:address, amount:new Decimal('1000000000')});
const stake = [marker, output(1, 10000001)];
const parse = (outputs, inputs = [input()]) => new Promise(resolve => {
    lib.prepare_vout(outputs, 'synthetic', inputs, [], (vout, vin) => {
        resolve([lib.calculate_total(vout).toString(), vin[0]?.addresses, vin[0]?.amount.toString()]);
    });
});
const timeout = setTimeout(() => { throw new Error('Explorer callback did not complete'); }, 5000);
(async () => {
    assert.deepEqual(await parse(stake), ['1000000100', owner, '1000000000']);
    install(lib);
    const wrapped = lib.prepare_vout;
    install(lib);
    assert.equal(lib.prepare_vout, wrapped);
    // Resolve two previous outputs to the same owner using real input aggregation.
    const originalLookup = lib.get_rawtransaction;
    lib.get_rawtransaction = (id, cb) => cb({vout:[output(0, id === 'a' ? 6000000 : 4000000)]});
    const vin = await new Promise(resolve => lib.prepare_vin({
        txid:'stake', vin:[{txid:'a', vout:0}, {txid:'b', vout:0}], vout:stake
    }, resolve));
    lib.get_rawtransaction = originalLookup;
    assert.equal(vin[0].amount.toString(), '1000000000');
    assert.deepEqual(await parse(stake, vin), ['100', 'coinbase', '100']);
    assert.equal(vin.length, 1);
    assert.equal(marker.scriptPubKey.type, 'nulldata');
    assert.deepEqual(await parse([marker, output(1, 5000000), output(2, 5123456)]),
        ['12345600', 'coinbase', '12345600']);
    assert.deepEqual(await parse([output(0, 1, other)]), ['100', owner, '1000000000']);
    assert.deepEqual(await parse([output(0, 12345678)]), ['1234567800', owner, '1000000000']);
    const ordinary = ['1000000100', owner, '1000000000'];
    for (const change of [{script_hex:'6a'}, {asm:'OP_RETURN'}, {script_hex:undefined}]) {
        assert.deepEqual(await parse([{...marker, scriptPubKey:{...marker.scriptPubKey, ...change}}, stake[1]]), ordinary);
    }
    assert.deepEqual(await parse([marker, output(1, 10000001, other)]), ordinary);
    assert.deepEqual(await parse(stake, [input(), input(other)]), ordinary);
    assert.deepEqual(await parse([marker, {...stake[1], value_sats:10000000}]), ordinary);
    assert.deepEqual(await parse([marker, output(1, 9000000)]), ['900000000', owner, '1000000000']);
    assert.deepEqual(await parse(stake, [input('coinbase')]), ['1000000100', 'coinbase', '1000000000']);
    console.log('TRI7/eIquidus offline checks passed including one micro-TRI, split stake and transfer controls');
})().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => clearTimeout(timeout));
