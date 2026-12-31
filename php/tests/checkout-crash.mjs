// Run against fresh disposable tables only. Reuse the existing SQL pause points.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';

const storage = process.argv[2];
assert.ok(['legacy', 'hpos'].includes(storage));
const php = process.env.TRI_TEST_PHP || 'php';
const script = fileURLToPath(new URL('./checkout-fixture.php', import.meta.url));
const run = (...args) => execFileSync(php, [script, ...args], {encoding: 'utf8', timeout: 60000});

async function crash(phase, id) {
    const worker = spawn(php, [script, phase, id], {
        stdio: ['pipe', 'pipe', 'inherit'], timeout: 60000
    });
    try {
        const stopped = once(worker, 'close');
        let output = '';
        for await (const chunk of worker.stdout) {
            output += chunk;
            if (output.includes('\n')) {
                assert.equal(output.trim(), 'paused');
                assert.ok(worker.kill('SIGKILL'));
                break;
            }
        }
        assert.deepEqual(await stopped, [null, 'SIGKILL']);
    } finally {
        if (worker.exitCode === null && worker.signalCode === null) worker.kill('SIGKILL');
    }
}

for (const [index, scenario] of ['before selection', 'after insert', 'last address'].entries()) {
    const [order, address] = JSON.parse(run('prepare-crash', storage, String(index)));
    const id = String(order);
    const snapshot = () => JSON.parse(run('crash-state', id));
    await crash(index === 0 ? 'paused-worker' : 'paused-readback', id);
    const before = snapshot();
    assert.equal(before.status, 'pending');
    assert.equal(before.available, index !== 2);
    assert.equal(before.count, index + Number(index !== 0));
    if (index === 0) assert.equal(before.row, null);
    else assert.equal(before.row.address, address);

    let frozen = before.row;
    for (let attempt = 0; attempt < 2; attempt++) {
        assert.equal(run('pay', id).trim(), 'success');
        const after = snapshot();
        assert.equal(after.status, 'on-hold');
        assert.equal(after.available, index !== 2);
        assert.equal(after.count, index + 1);
        assert.equal(after.row.address, address);
        frozen ??= after.row;
        assert.deepEqual(after.row, frozen);
    }
    console.log(`PASS ${storage} crash ${scenario}: two retries, one unchanged unpaid invoice`);
}
