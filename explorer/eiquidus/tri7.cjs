'use strict';

// eIquidus 1.103.0 uses 10^8 internal units per coin. TRI7 uses 10^6.
// Only adapt the exact empty marker on a resolved, single-address stake.
function isSimpleStake(outputs, inputs, hidden) {
    if (!Array.isArray(outputs) || outputs.length < 2 || inputs?.length !== 1 || hidden?.length) return false;
    const first = outputs[0];
    const script = first?.scriptPubKey;
    if (first?.n !== 0 || first.value !== 0 || first.value_sats !== 0 ||
        script?.type !== 'nulldata' || script.script_hex !== '' || script.asm !== '' ||
        script.addresses !== null || script.address != null) return false;
    const {addresses, amount} = inputs[0];
    if (typeof addresses !== 'string' || !/^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(addresses) ||
        !amount?.isInteger?.() || !amount.gt(0) || !amount.mod(100).isZero()) return false;

    let returned = 0;
    for (let index = 1; index < outputs.length; index++) {
        const output = outputs[index];
        const key = output?.scriptPubKey;
        if (output?.n !== index || !['pubkey', 'pubkeyhash'].includes(key?.type) ||
            !Array.isArray(key.addresses) || key.addresses.length !== 1 || key.addresses[0] !== addresses ||
            !Number.isSafeInteger(output.value_sats) || output.value_sats <= 0 ||
            output.value !== output.value_sats / 1_000_000) return false;
        returned += output.value_sats;
        if (!Number.isSafeInteger(returned)) return false;
    }
    return amount.lte(String(returned) + '00');
}

const installed = new WeakSet();
module.exports = function installTri7(explorer) {
    if (installed.has(explorer)) return;
    const original = explorer.prepare_vout;
    if (typeof original !== 'function') throw new TypeError('Expected eIquidus prepare_vout');
    explorer.prepare_vout = function (outputs, txid, inputs, hidden, callback) {
        if (isSimpleStake(outputs, inputs, hidden)) {
            const first = outputs[0];
            // Reuse the explorer's native staking path without changing the RPC response.
            outputs = [{...first, scriptPubKey: {...first.scriptPubKey, type: 'nonstandard'}}, ...outputs.slice(1)];
            inputs = inputs.slice();
        }
        return original.call(this, outputs, txid, inputs, hidden, callback);
    };
    installed.add(explorer);
};
