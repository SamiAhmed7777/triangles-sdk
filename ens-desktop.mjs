// Read-only, one-request desktop ENS bridge. Node >= 20. No wallet access.
import { pathToFileURL } from 'node:url';
import { resolveTriEns, recheckTriEns } from './ens.js';

const MAX_INPUT = 4096;
const P2PKH = /^0x76a914[0-9a-f]{40}88ac$/;
const BLOCK_NUMBER = /^(0|[1-9][0-9]{0,77})$/;
const MAX_BLOCK = (1n << 256n) - 1n;

function exactKeys(value, keys) {
    return value !== null && typeof value === 'object' && !Array.isArray(value) &&
        Object.keys(value).length === keys.length &&
        keys.every(key => Object.hasOwn(value, key));
}

const candidateKeys = ['name', 'address', 'record', 'coinType', 'chainId', 'blockNumber', 'blockHash'];
function decodeCandidate(value) {
    if (!exactKeys(value, candidateKeys) || typeof value.blockNumber !== 'string' ||
        !BLOCK_NUMBER.test(value.blockNumber) || BigInt(value.blockNumber) > MAX_BLOCK ||
        typeof value.record !== 'string' || !P2PKH.test(value.record)) {
        throw new Error('Invalid candidate.');
    }
    return { ...value, blockNumber: BigInt(value.blockNumber) };
}

// The options factory is injected in tests. Call only after parsing an explicit request.
export async function handleDesktopRequest(request, getOptions) {
    try {
        let candidate;
        if (exactKeys(request, ['action', 'name']) && request.action === 'lookup' &&
            typeof request.name === 'string' && request.name.length <= 253) {
            candidate = await resolveTriEns(request.name, await getOptions());
        } else if (exactKeys(request, ['action', 'candidate']) && request.action === 'recheck') {
            const previous = decodeCandidate(request.candidate);
            candidate = await recheckTriEns(previous, await getOptions());
        } else {
            return { ok: false, error: 'invalid_request' };
        }
        // Desktop Send remains P2PKH-only even though the core SDK can decode P2SH.
        if (!P2PKH.test(candidate.record)) return { ok: false, error: 'unsupported_recipient' };
        if (candidate.blockNumber > MAX_BLOCK) return { ok: false, error: 'lookup_failed' };
        return { ok: true, candidate: { ...candidate, blockNumber: candidate.blockNumber.toString() } };
    } catch {
        // Provider errors can contain credentials or request URLs. Never emit them.
        return { ok: false, error: 'lookup_failed' };
    }
}

export function validateRpcUrl(raw) {
    if (typeof raw !== 'string' || raw.length > 2048) throw new Error('RPC configuration required.');
    const url = new URL(raw);
    if (url.protocol !== 'https:' || url.username || url.password || url.hash) {
        throw new Error('Explicit HTTPS RPC URL required.');
    }
    return url.href;
}

export async function createOptions() {
    const endpoint = validateRpcUrl(process.env.TRI_ENS_RPC_URL);
    const { createPublicClient, http } = await import('viem');
    const { mainnet } = await import('viem/chains');
    const { normalize } = await import('viem/ens');
    const client = createPublicClient({
        chain: mainnet, ccipRead: false, cacheTime: 0,
        transport: http(endpoint, {
            retryCount: 0, timeout: 10000,
            fetchOptions: { redirect: 'error' },
        }),
    });
    return { client, normalize };
}

export async function readDesktopRequest(stream) {
    let length = 0;
    const chunks = [];
    for await (const chunk of stream) {
        const bytes = Buffer.from(chunk);
        length += bytes.length;
        if (length > MAX_INPUT) throw new Error('Input too large.');
        chunks.push(bytes);
    }
    const body = new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks));
    return JSON.parse(body);
}

async function main() {
    let result;
    try {
        result = await handleDesktopRequest(await readDesktopRequest(process.stdin), createOptions);
    } catch {
        result = { ok: false, error: 'invalid_request' };
    }
    process.stdout.write(JSON.stringify(result) + '\n');
    process.exitCode = result.ok ? 0 : 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    await main();
}

