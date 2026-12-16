// Synthetic unsigned transaction bytes for offline parsing only.
import { createHash } from 'node:crypto';
import { parseUri, quote, uri } from '../../payments.js';

const sha = bytes => createHash('sha256').update(bytes).digest();
const address = 'TWrw4PfBWQkanfBfEVrAhLkhjyJaMQLNE6';
const script = '76a914e52ad667f06016fd1e318eb99fed679aacbe300f88ac';
const cases = [];
for (const [total, rate] of [['0.01', '0.000001'], ['4.50', '3'], ['2222222', '1']]) {
    const request = await parseUri(await uri(address, quote(total, rate)));
    const value = Buffer.alloc(8);
    value.writeBigUInt64LE(BigInt(request.amount.replace('.', '')));
    const raw = Buffer.from('01000000' + '023cc653' + '01' + 'ab'.repeat(32)
        + '0000000000ffffffff01' + value.toString('hex') + '19' + script + '00000000', 'hex');
    cases.push({ ...request, raw: raw.toString('hex'), txid: sha(sha(raw)).reverse().toString('hex') });
}
console.log(JSON.stringify(cases));
