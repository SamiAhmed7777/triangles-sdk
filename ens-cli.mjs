#!/usr/bin/env node
// Supervised standalone ENS lookup CLI. Runs the fixed desktop bridge as a
// child process with a cleared environment, a hard deadline and a 4096-byte
// output cap. No wallet keys, addresses or other wallet data are passed.
import { spawn } from 'node:child_process';
import { readFileSync, statSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';

const MAX_INPUT = 4096;
const MAX_OUTPUT = 4096;
const DEFAULT_TIMEOUT_MS = 15000;
const CANDIDATE_KEYS = ['name', 'address', 'record', 'coinType', 'chainId', 'blockNumber', 'blockHash'];
const P2PKH = /^0x76a914[0-9a-f]{40}88ac$/;
const BLOCK_NUMBER = /^(0|[1-9][0-9]{0,77})$/;
const BLOCK_HASH = /^0x[0-9a-f]{64}$/;
const LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const ALLOWED_ERRORS = new Set([
    'invalid_args', 'invalid_timeout', 'invalid_bridge', 'invalid_rpc_url', 'invalid_request',
    'input_too_large', 'timeout', 'cancelled', 'output_too_large', 'bridge_failed',
    'lookup_failed', 'unsupported_recipient',
]);

function usage() {
    return 'Usage: tri-ens <name> | tri-ens --recheck <candidate.json> [--timeout-ms N]';
}

function validName(input) {
    if (typeof input !== 'string' || input.length === 0 || input.length > 253 ||
        !/^[A-Za-z0-9.-]+$/.test(input)) return false;
    const value = input.toLowerCase();
    const labels = value.split('.');
    return labels.length >= 2 && labels.at(-1) === 'eth' &&
        labels.every(label => LABEL.test(label) && !label.startsWith('xn--'));
}

function parseArgs(argv) {
    let action = 'lookup';
    let name = null;
    let candidateFile = null;
    let timeoutMs = DEFAULT_TIMEOUT_MS;
    for (let i = 0; i < argv.length; i++) {
        const arg = argv[i];
        if (arg === '--help' || arg === '-h') return { help: true };
        if (arg === '--timeout-ms') {
            const value = Number(argv[++i]);
            if (!Number.isInteger(value) || value < 100 || value > 60000) throw new Error('invalid_timeout');
            timeoutMs = value;
        } else if (arg === '--recheck') {
            action = 'recheck';
            candidateFile = argv[++i];
            if (!candidateFile) throw new Error('invalid_args');
        } else if (arg.startsWith('-')) {
            throw new Error('invalid_args');
        } else if (name === null) {
            name = arg;
        } else {
            throw new Error('invalid_args');
        }
    }
    if (action === 'lookup' && !validName(name)) throw new Error('invalid_args');
    if (action === 'recheck' && (name !== null || !candidateFile)) throw new Error('invalid_args');
    return { action, name, candidateFile, timeoutMs };
}

function fail(error) {
    process.stdout.write(JSON.stringify({ ok: false, error }) + '\n');
    process.exitCode = 1;
}

function sanitizeCandidate(candidate) {
    if (!exactKeys(candidate, CANDIDATE_KEYS)) return null;
    if (typeof candidate.name !== 'string' || !validName(candidate.name) ||
        candidate.name !== candidate.name.toLowerCase() ||
        typeof candidate.address !== 'string' || candidate.address.length === 0 ||
        candidate.address.length > 64 ||
        typeof candidate.record !== 'string' || !P2PKH.test(candidate.record) ||
        candidate.coinType !== 2223 || candidate.chainId !== 1 ||
        typeof candidate.blockNumber !== 'string' || !BLOCK_NUMBER.test(candidate.blockNumber) ||
        typeof candidate.blockHash !== 'string' || !BLOCK_HASH.test(candidate.blockHash)) return null;
    return {
        name: candidate.name, address: candidate.address, record: candidate.record,
        coinType: candidate.coinType, chainId: candidate.chainId,
        blockNumber: candidate.blockNumber, blockHash: candidate.blockHash,
    };
}

function exactKeys(value, keys) {
    return value !== null && typeof value === 'object' && !Array.isArray(value) &&
        Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));
}

function sanitizeResult(parsed) {
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    if (parsed.ok === true) {
        if (!exactKeys(parsed, ['ok', 'candidate'])) return null;
        const candidate = sanitizeCandidate(parsed.candidate);
        return candidate ? { ok: true, candidate } : null;
    }
    if (parsed.ok === false) {
        if (!exactKeys(parsed, ['ok', 'error']) ||
            typeof parsed.error !== 'string' || !ALLOWED_ERRORS.has(parsed.error)) return null;
        return { ok: false, error: parsed.error };
    }
    return null;
}

function validRpcUrl(raw) {
    if (typeof raw !== 'string' || raw.length === 0 || Buffer.byteLength(raw, 'utf8') > 2048) return false;
    try {
        const url = new URL(raw);
        return url.protocol === 'https:' && !url.username && !url.password && !url.hash;
    } catch {
        return false;
    }
}

function bridgePath() {
    const raw = process.env.TRI_ENS_BRIDGE ||
        fileURLToPath(new URL('./ens-desktop.mjs', import.meta.url));
    if (typeof raw !== 'string' || !path.isAbsolute(raw) || path.extname(raw) !== '.mjs') return null;
    try {
        if (!statSync(raw).isFile()) return null;
    } catch {
        return null;
    }
    return raw;
}

function run(payload, timeoutMs) {
    return new Promise((resolve) => {
        const endpoint = process.env.TRI_ENS_RPC_URL;
        if (!validRpcUrl(endpoint)) {
            resolve({ ok: false, error: 'invalid_rpc_url' });
            return;
        }
        const bridge = bridgePath();
        if (!bridge) {
            resolve({ ok: false, error: 'invalid_bridge' });
            return;
        }
        const env = { TRI_ENS_RPC_URL: endpoint };
        if (process.platform === 'win32' && process.env.SystemRoot) env.SystemRoot = process.env.SystemRoot;
        const child = spawn(process.execPath, [bridge], {
            env, stdio: ['pipe', 'pipe', 'ignore'], shell: false,
        });
        let outputChunks = [];
        let outputBytes = 0;
        let settled = false;
        let failure = null;
        let timer = null;
        const cleanup = () => {
            if (timer) clearTimeout(timer);
            process.removeListener('SIGINT', onSignal);
            process.removeListener('SIGTERM', onSignal);
        };
        const finish = (result) => {
            if (settled) return;
            settled = true;
            cleanup();
            resolve(result);
        };
        const onSignal = () => {
            failure = 'cancelled';
            child.kill('SIGKILL');
        };
        process.once('SIGINT', onSignal);
        process.once('SIGTERM', onSignal);
        timer = setTimeout(() => {
            failure = 'timeout';
            child.kill('SIGKILL');
        }, timeoutMs);
        child.stdout.on('data', (chunk) => {
            outputBytes += chunk.length;
            if (outputBytes > MAX_OUTPUT) {
                failure = 'output_too_large';
                child.kill('SIGKILL');
                return;
            }
            outputChunks.push(chunk);
        });
        child.on('error', () => finish({ ok: false, error: 'bridge_failed' }));
        child.on('close', () => {
            if (failure) { finish({ ok: false, error: failure }); return; }
            let result = null;
            try {
                const output = Buffer.concat(outputChunks).toString('utf8');
                result = sanitizeResult(JSON.parse(output));
            } catch {
                result = null;
            }
            finish(result || { ok: false, error: 'bridge_failed' });
        });
        child.stdin.on('error', () => {});
        child.stdin.end(payload);
    });
}

async function main() {
    let args;
    try {
        args = parseArgs(process.argv.slice(2));
    } catch (error) {
        fail(error.message === 'invalid_timeout' ? 'invalid_timeout' : 'invalid_args');
        return;
    }
    if (args.help) {
        process.stdout.write(usage() + '\n');
        return;
    }
    let request;
    try {
        if (args.action === 'lookup') {
            request = { action: 'lookup', name: args.name };
        } else {
            const stat = statSync(args.candidateFile);
            if (!stat.isFile() || stat.size > MAX_INPUT) {
                fail(stat.isFile() ? 'input_too_large' : 'invalid_request');
                return;
            }
            const candidate = sanitizeCandidate(JSON.parse(readFileSync(args.candidateFile, 'utf8')));
            if (!candidate) {
                fail('invalid_request');
                return;
            }
            request = { action: 'recheck', candidate };
        }
    } catch {
        fail('invalid_request');
        return;
    }
    const payload = Buffer.from(JSON.stringify(request), 'utf8');
    if (payload.length > MAX_INPUT) {
        fail('input_too_large');
        return;
    }
    const result = await run(payload, args.timeoutMs);
    process.stdout.write(JSON.stringify(result) + '\n');
    process.exitCode = result.ok ? 0 : 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
    await main();
}
