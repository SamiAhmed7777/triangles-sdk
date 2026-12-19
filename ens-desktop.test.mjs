import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Readable } from 'node:stream';
import { handleDesktopRequest, readDesktopRequest, validateRpcUrl } from './ens-desktop.mjs';

const record = '0x76a914e52ad667f06016fd1e318eb99fed679aacbe300f88ac';
const address = 'TWrw4PfBWQkanfBfEVrAhLkhjyJaMQLNE6';
const block = { number: 123n, hash: '0x' + '12'.repeat(32) };
const fixture = (script = record, ref = block) => async () => ({
    normalize: name => name.toLowerCase(),
    client: { chain: { id: 1 }, ccipRead: false, cacheTime: 0,
        async getChainId() { return 1; },
        async getBlock() { return ref; },
        async getEnsAddress() { return script; },
    }
});

test('lookup returns a canonical JSON-safe candidate; recheck preserves it', async () => {
    const result = await handleDesktopRequest({ action: 'lookup', name: 'Alice.ETH' }, fixture());
    assert.deepEqual(result, { ok: true, candidate: {
        name: 'alice.eth', address, record, coinType: 2223, chainId: 1,
        blockNumber: '123', blockHash: block.hash,
    } });
    const roundTrip = JSON.parse(JSON.stringify(result.candidate));
    const checked = await handleDesktopRequest({ action: 'recheck', candidate: roundTrip }, fixture());
    assert.deepEqual(checked, result);
});

test('desktop rejects P2SH, changed recipients and backwards blocks', async () => {
    const q = { action: 'lookup', name: 'alice.eth' };
    assert.equal((await handleDesktopRequest(q, fixture('0xa914' + '11'.repeat(20) + '87'))).error,
        'unsupported_recipient');
    const { candidate } = await handleDesktopRequest(q, fixture());
    const request = { action: 'recheck', candidate };
    assert.equal((await handleDesktopRequest(request, fixture('0x76a914' + '11'.repeat(20) + '88ac'))).ok, false);
    assert.equal((await handleDesktopRequest(request, fixture(record, { ...block, number: 122n }))).ok, false);
    for (const bad of ['0123', '-1', '1e3', '9'.repeat(78), 123]) {
        assert.equal((await handleDesktopRequest({ ...request, candidate: { ...candidate, blockNumber: bad } }, fixture())).ok, false);
    }
});

test('only read-only operations and exact request fields are accepted', async () => {
    let initializations = 0;
    const never = async () => { initializations++; throw new Error('unexpected client initialization'); };
    for (const request of [null, [], { action: 'send' }, { action: 'lookup', name: 'alice.eth', rpc: 'https://example.invalid' },
        { action: 'lookup', name: 'a'.repeat(254) }, { action: 'recheck', candidate: null }]) {
        assert.equal((await handleDesktopRequest(request, never)).ok, false);
    }
    assert.equal(initializations, 0);
});

test('input bounded and single JSON document; malformed UTF-8 rejected', async () => {
    assert.deepEqual(await readDesktopRequest(Readable.from(['{"action":', '"lookup","name":"alice.eth"}'])),
        { action: 'lookup', name: 'alice.eth' });
    for (const payload of [' '.repeat(4097), '{}{}', Buffer.from([0xff])]) {
        await assert.rejects(readDesktopRequest(Readable.from([payload])));
    }
});

test('no default RPC; HTTPS only; provider errors sanitized', async () => {
    const endpoint = 'https://example.invalid/rpc';
    assert.equal(validateRpcUrl(endpoint), endpoint);
    for (const input of [undefined, '', 'http://example.invalid', 'file:///etc/passwd',
        'https://user:pass@example.invalid', 'https://example.invalid/#token']) {
        assert.throws(() => validateRpcUrl(input));
    }
    const failure = await handleDesktopRequest({ action: 'lookup', name: 'alice.eth' },
        async () => { throw new Error('private provider detail'); });
    assert.deepEqual(failure, { ok: false, error: 'lookup_failed' });
});
