import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';

const root = 'http://127.0.0.1:8127';
const browser = await chromium.launch({channel: 'chrome'});
try {
    const page = await browser.newPage({serviceWorkers: 'block'});
    page.setDefaultTimeout(15000);
    await page.route('**/*', route => new URL(route.request().url()).origin === root
        ? route.continue() : route.abort());
    page.on('response', response => {
        if (response.status() >= 400) console.log(response.status(), new URL(response.url()).pathname);
    });
    page.on('pageerror', error => console.log('Page error:', error.name));
    await page.goto(root + '/login');
    await page.locator('#login input[name=email]').fill('tri@example.invalid');
    await page.locator('#login input[name=password]').fill(process.env.TRI_FIXTURE_PASSWORD);
    await page.locator('#login button[type=submit]').click();
    await page.waitForURL(url => url.origin === root && url.pathname !== '/login');
    for (const width of [1280, 390]) {
        await page.setViewportSize({width, height: 844});
        const invoice = new URL(process.env.TRI_INVOICE_PATH, root);
        assert.equal(invoice.origin, root);
        assert.ok(invoice.pathname.startsWith('/invoices/'));
        const response = await page.goto(invoice.href);
        assert.equal(response.status(), 200);
        assert.equal(new URL(page.url()).pathname, invoice.pathname);
        await page.locator('button[wire\\:click*="showPayModal"]').click();
        await page.getByText('Triangles', {exact:true}).first().click();
        await page.locator('button[wire\\:click="processPayment"]').click();
        await page.getByText('Pay 13.500000 TRI to this address', {exact:true}).waitFor();
        const address = page.getByText('TWrw4PfBWQkanfBfEVrAhLkhjyJaMQLNE6', {exact:true});
        await address.waitFor();
        assert.equal(await address.count(), 1);
        const box = await address.boundingBox();
        assert.ok(box && box.x >= 0 && box.x + box.width <= width + 1);
        console.log('TRI invoice and address visible at width', width);
    }
} finally {
    await browser.close();
}
