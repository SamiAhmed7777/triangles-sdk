// Test against a fresh disposable WordPress site. See ../README.md.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const php = process.env.TRI_TEST_PHP || 'php';
const script = fileURLToPath(new URL('./checkout-fixture.php', import.meta.url));
const run = (...args) => execFileSync(php, [script, ...args], {encoding: 'utf8', timeout: 60000});
const root = 'http://127.0.0.1:8119/';
const [product, checkout, address] = JSON.parse(run('prepare'));
const browser = await chromium.launch({executablePath: process.env.TRI_TEST_CHROMIUM});
try {
    const page = await browser.newPage({serviceWorkers: 'block'});
    await page.route('**/*', route => route.request().url().startsWith(root)
        ? route.continue() : route.abort());
    await page.goto(root + '?add-to-cart=' + product);
    await page.goto(root + '?page_id=' + checkout);
    await page.getByText('Triangles (TRI)', {exact: true}).first().waitFor();
    await page.getByText('3 TRI per USD.', {exact: false}).first().waitFor();
    for (const [id, value] of Object.entries({
        email: 'test@example.invalid', 'billing-first_name': 'Sandy', 'billing-last_name': 'Test',
        'billing-address_1': '100 Example St', 'billing-city': 'Long Beach', 'billing-postcode': '90802'
    })) {
        await page.locator('#' + id).fill(value);
    }
    await page.locator('#billing-state').selectOption('CA');
    await page.getByRole('button', {name: 'Place Order'}).click();
    await page.waitForURL('**/order-received/**');
    const link = page.locator('a[href^="Triangles:"]');
    assert.equal(await link.getAttribute('href'), 'Triangles:' + address + '?amount=13.500000');
    assert.equal(await link.count(), 1);
} finally {
    await browser.close();
}

// Each worker loads the gateway and waits for the same start signal.
const ids = JSON.parse(run('orders'));
const children = ids.map(id => spawn(php, [script, 'worker', String(id)], {
    stdio: ['pipe', 'pipe', 'inherit'], timeout: 60000
}));
try {
    const ready = [];
    const finished = children.map((child, i) => {
        let output = '';
        ready.push(new Promise((resolve, reject) => {
            child.stdout.on('data', chunk => {
                output += chunk;
                if (output.startsWith('ready\n')) resolve();
            });
            child.once('close', () => reject(new Error('Worker exited before start')));
        }));
        return once(child, 'close').then(([code]) => {
            assert.equal(code, 0);
            return [ids[i], output.trim().split('\n').at(-1)];
        });
    });
    await Promise.all(ready);
    children.forEach(child => child.stdin.end('go\n'));
    const results = Object.fromEntries(await Promise.all(finished));
    console.log(run('verify', JSON.stringify(results)).trim());
} finally {
    for (const child of children) if (child.exitCode === null) child.kill();
}

// Reproduce the precise race where the second request commits the last
// address for the same order while the first request is between its initial
// lookup and unused-pool SELECT. Both must return the existing reservation.
const retryId = String(JSON.parse(run('prepare-retry')));
const paused = spawn(php, [script, 'paused-worker', retryId], {
    stdio: ['pipe', 'pipe', 'inherit'], timeout: 60000
});
try {
    let output = '';
    const stopped = new Promise(resolve => paused.once('close', (code, signal) => resolve([code, signal])));
    await new Promise((resolve, reject) => {
        paused.stdout.on('data', chunk => {
            output += chunk;
            if (output.split('\n').includes('paused')) resolve();
        });
        paused.once('error', reject);
        paused.once('close', code => reject(new Error(`Worker exited before the unused-pool query (${code})`)));
    });
    assert.equal(run('pay', retryId).trim(), 'success');
    paused.stdin.end('resume\n');
    const [code, signal] = await stopped;
    assert.equal(code, 0, `Paused worker exited: ${signal}`);
    assert.equal(output.trim().split('\n').at(-1), 'success');
    console.log(run('verify-retry', retryId).trim());
} finally {
    if (paused.exitCode === null) paused.kill();
}

console.log(run('database-faults').trim());

// Exercise genuine cross-process order edits in the reservation/readback
// interval. The old invoice remains reserved, never repriced or recycled.
for (const [step, edit] of ['cancel', 'total', 'method'].entries()) {
    const id = String(JSON.parse(run('prepare-order-edit', String(step))));
    const worker = spawn(php, [script, 'paused-readback', id], {
        stdio: ['pipe', 'pipe', 'inherit'], timeout: 60000
    });
    try {
        let output = '';
        const stopped = new Promise(resolve => worker.once('close', (code, signal) => resolve([code, signal])));
        await new Promise((resolve, reject) => {
            worker.stdout.on('data', chunk => {
                output += chunk;
                if (output.split('\n').includes('paused')) resolve();
            });
            worker.once('error', reject);
            worker.once('close', code => reject(new Error(`Worker exited before readback (${code})`)));
        });
        const frozen = run('edit-order', id, edit);
        worker.stdin.end('resume\n');
        assert.equal((await stopped)[0], 0);
        const state = run('verify-order-edit', id, edit, frozen, String(10 + step));
        assert.equal(output.trim().split('\n').at(-1), 'failure');
        console.log(state.trim());
    } finally {
        if (worker.exitCode === null) worker.kill();
    }
}
