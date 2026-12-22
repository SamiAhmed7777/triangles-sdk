import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, chmodSync, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const cli = fileURLToPath(new URL('./ens-cli.mjs', import.meta.url));
const dir = mkdtempSync(path.join(os.tmpdir(), 'tri-ens-cli-'));
const candidate = {
    name: 'example.eth', address: 'TWrw4PfBWQkanfBfEVrAhLkhjyJaMQLNE6',
    record: '0x76a914e52ad667f06016fd1e318eb99fed679aacbe300f88ac',
    coinType: 2223, chainId: 1, blockNumber: '123',
    blockHash: '0x' + '12'.repeat(32),
};

function fakeBridge(name, body) {
    const file = path.join(dir, name);
    writeFileSync(file, `#!/usr/bin/env node\n${body}\n`);
    chmodSync(file, 0o755);
    return file;
}

function runCli(args, env = {}, bridge = null) {
    return spawnSync(process.execPath, [cli, ...args], {
        encoding: 'utf8', timeout: 10000,
        env: { TRI_ENS_RPC_URL: 'https://rpc.example/', ...(bridge ? { TRI_ENS_BRIDGE: bridge } : {}), ...env },
    });
}

test('lookup passes request and prints bridge result', () => {
    const bridge = fakeBridge('ok.mjs', `
        let s=''; process.stdin.on('data', c => s += c);
        process.stdin.on('end', () => {
            const req = JSON.parse(s);
            if (req.action !== 'lookup' || req.name !== 'example.eth') process.exit(3);
            process.stdout.write(JSON.stringify({ok:true,candidate:${JSON.stringify(candidate)}}));
        });`);
    const r = runCli(['example.eth'], {}, bridge);
    assert.equal(r.status, 0);
    assert.equal(JSON.parse(r.stdout).candidate.address, candidate.address);
});

test('recheck reads candidate file', () => {
    const file = path.join(dir, 'candidate.json');
    writeFileSync(file, JSON.stringify(candidate));
    const bridge = fakeBridge('recheck.mjs', `
        let s=''; process.stdin.on('data', c => s += c);
        process.stdin.on('end', () => {
            const req = JSON.parse(s);
            if (req.action !== 'recheck' || req.candidate.address !== '${candidate.address}') process.exit(3);
            process.stdout.write(JSON.stringify({ok:true,candidate:req.candidate}));
        });`);
    const r = runCli(['--recheck', file], {}, bridge);
    assert.equal(r.status, 0);
    assert.equal(JSON.parse(r.stdout).candidate.name, 'example.eth');
});

test('clears inherited child environment except TRI_ENS_RPC_URL', () => {
    const envFile = path.join(dir, 'envkeys.json');
    const bridge = fakeBridge('env.mjs', `
        const fs = await import('node:fs');
        let s=''; process.stdin.on('data', c => s += c);
        process.stdin.on('end', () => {
            fs.writeFileSync(${JSON.stringify(envFile)}, JSON.stringify(Object.keys(process.env).sort()));
            process.stdout.write(JSON.stringify({ok:true,candidate:${JSON.stringify(candidate)}}));
        });`);
    const r = runCli(['example.eth'], { SECRET_WALLET: 'x', HOME: '/root' }, bridge);
    assert.equal(r.status, 0);
    const keys = JSON.parse(readFileSync(envFile, 'utf8'));
    // CoreFoundation may add this system-owned locale variable at process
    // startup on macOS, even when spawn receives an explicit allowlist.
    // Permit only that exact name on Darwin; all inherited keys are rejected.
    const allowedKeys = process.platform === 'darwin'
        ? keys.filter(key => key !== '__CF_USER_TEXT_ENCODING')
        : keys;
    assert.deepEqual(allowedKeys, ['TRI_ENS_RPC_URL']);
});

test('kills a hung bridge at the deadline', () => {
    const bridge = fakeBridge('hang.mjs', `setTimeout(() => {}, 5000);`);
    const start = Date.now();
    const r = runCli(['example.eth', '--timeout-ms', '150'], {}, bridge);
    assert.equal(r.status, 1);
    assert.equal(JSON.parse(r.stdout).error, 'timeout');
    assert.ok(Date.now() - start < 3000);
});

test('kills a bridge that exceeds the 4096-byte output cap', () => {
    const bridge = fakeBridge('big.mjs', `process.stdout.write(' '.repeat(5000));`);
    const r = runCli(['example.eth'], {}, bridge);
    assert.equal(r.status, 1);
    assert.equal(JSON.parse(r.stdout).error, 'output_too_large');
});

test('rejects missing or non-https RPC URL', () => {
    const bridge = fakeBridge('never.mjs', `process.exit(0);`);
    let r = runCli(['example.eth'], { TRI_ENS_RPC_URL: '' }, bridge);
    assert.equal(r.status, 1);
    assert.equal(JSON.parse(r.stdout).error, 'invalid_rpc_url');
    r = runCli(['example.eth'], { TRI_ENS_RPC_URL: 'http://rpc.example/' }, bridge);
    assert.equal(JSON.parse(r.stdout).error, 'invalid_rpc_url');
});

test('rejects malformed arguments and missing candidate file', () => {
    assert.equal(JSON.parse(runCli([]).stdout).error, 'invalid_args');
    assert.equal(JSON.parse(runCli(['--recheck', '/nonexistent.json']).stdout).error, 'invalid_request');
});

test('rejects non-.eth and malformed names before spawning', () => {
    const bridge = fakeBridge('no.mjs', `process.stdout.write(JSON.stringify({ok:false,error:'should_not_run'}));`);
    for (const name of ['example.com', 'foo', 'bad-.eth', 'xn--bcher-kva.eth', 'a..eth']) {
        const r = runCli([name], {}, bridge);
        assert.equal(r.status, 1, name);
        assert.equal(JSON.parse(r.stdout).error, 'invalid_args', name);
    }
});

test('uses UTF-8 byte length for the output cap', () => {
    const bridge = fakeBridge('multibyte.mjs', `process.stdout.write('é'.repeat(3000));`);
    const r = runCli(['example.eth'], {}, bridge);
    assert.equal(r.status, 1);
    assert.equal(JSON.parse(r.stdout).error, 'output_too_large');
});

test('rejects incomplete or malformed bridge output', () => {
    const bridge = fakeBridge('incomplete.mjs', `process.stdout.write(JSON.stringify({ok:true}));`);
    let r = runCli(['example.eth'], {}, bridge);
    assert.equal(r.status, 1);
    assert.equal(JSON.parse(r.stdout).error, 'bridge_failed');
    const bad = fakeBridge('badjson.mjs', `process.stdout.write('not json');`);
    r = runCli(['example.eth'], {}, bad);
    assert.equal(JSON.parse(r.stdout).error, 'bridge_failed');
});

test('rejects oversized recheck file before reading', () => {
    const file = path.join(dir, 'huge.json');
    writeFileSync(file, 'x'.repeat(5000));
    const bridge = fakeBridge('never2.mjs', `process.exit(0);`);
    const r = runCli(['--recheck', file], {}, bridge);
    assert.equal(r.status, 1);
    assert.equal(JSON.parse(r.stdout).error, 'input_too_large');
});

test('rejects relative bridge path and bad timeout', () => {
    const r = runCli(['example.eth'], { TRI_ENS_BRIDGE: 'relative.mjs' });
    assert.equal(JSON.parse(r.stdout).error, 'invalid_bridge');
    const t = runCli(['example.eth', '--timeout-ms', '50'], { TRI_ENS_BRIDGE: '/tmp/x.mjs' });
    assert.equal(JSON.parse(t.stdout).error, 'invalid_timeout');
});

test('kills the child on SIGINT and reports cancelled', async () => {
    const bridge = fakeBridge('hang2.mjs', `setTimeout(() => {}, 5000);`);
    const { spawn } = await import('node:child_process');
    const child = spawn(process.execPath, [cli, 'example.eth', '--timeout-ms', '4000'], {
        env: { TRI_ENS_RPC_URL: 'https://rpc.example/', TRI_ENS_BRIDGE: bridge },
    });
    let out = '';
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', c => out += c);
    await new Promise(r => setTimeout(r, 250));
    child.kill('SIGINT');
    const code = await new Promise(r => child.on('close', r));
    assert.equal(code, 1);
    assert.equal(JSON.parse(out).error, 'cancelled');
});

test('rejects extra outer fields and arbitrary bridge error codes', () => {
    const extra = fakeBridge('extra.mjs', `process.stdout.write(JSON.stringify({ok:true,candidate:${JSON.stringify(candidate)},providerDetails:'secret'}));`);
    let r = runCli(['example.eth'], {}, extra);
    assert.equal(r.status, 1);
    assert.equal(JSON.parse(r.stdout).error, 'bridge_failed');
    const weird = fakeBridge('weird.mjs', `process.stdout.write(JSON.stringify({ok:false,error:'provider_secret'}));`);
    r = runCli(['example.eth'], {}, weird);
    assert.equal(r.status, 1);
    assert.equal(JSON.parse(r.stdout).error, 'bridge_failed');
});

test('rejects malformed recheck candidate JSON', () => {
    const file = path.join(dir, 'bad-candidate.json');
    writeFileSync(file, JSON.stringify({ ...candidate, record: '0x1234' }));
    const bridge = fakeBridge('never3.mjs', `process.exit(0);`);
    const r = runCli(['--recheck', file], {}, bridge);
    assert.equal(r.status, 1);
    assert.equal(JSON.parse(r.stdout).error, 'invalid_request');
});

test('kills the child on SIGTERM and reports cancelled', async () => {
    const bridge = fakeBridge('hang3.mjs', `setTimeout(() => {}, 5000);`);
    const { spawn } = await import('node:child_process');
    const child = spawn(process.execPath, [cli, 'example.eth', '--timeout-ms', '4000'], {
        env: { TRI_ENS_RPC_URL: 'https://rpc.example/', TRI_ENS_BRIDGE: bridge },
    });
    let out = '';
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', c => out += c);
    await new Promise(r => setTimeout(r, 250));
    child.kill('SIGTERM');
    const code = await new Promise(r => child.on('close', r));
    assert.equal(code, 1);
    assert.equal(JSON.parse(out).error, 'cancelled');
});

test('rejects candidate with a required key replaced by an extra key', () => {
    const bad = { ...candidate };
    delete bad.blockHash;
    bad.extra = 'x';
    const file = path.join(dir, 'replaced.json');
    writeFileSync(file, JSON.stringify(bad));
    const bridge = fakeBridge('never4.mjs', `process.exit(0);`);
    const r = runCli(['--recheck', file], {}, bridge);
    assert.equal(r.status, 1);
    assert.equal(JSON.parse(r.stdout).error, 'invalid_request');
});

test('rejects an RPC URL over 2048 UTF-8 bytes', () => {
    const bridge = fakeBridge('never5.mjs', `process.exit(0);`);
    const r = runCli(['example.eth'], { TRI_ENS_RPC_URL: 'https://' + 'a'.repeat(2050) + '/' }, bridge);
    assert.equal(r.status, 1);
    assert.equal(JSON.parse(r.stdout).error, 'invalid_rpc_url');
});
