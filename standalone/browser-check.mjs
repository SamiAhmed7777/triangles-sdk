// Optional developer acceptance, no dependency added to production.
// Use existing playwright-core and Chromium; blocks any non-loopback request.
import { createRequire } from 'node:module';
const { chromium }=createRequire(import.meta.url)('playwright-core');
import assert from 'node:assert/strict';
import { start } from './server.mjs';
const app=await start({dbPath:':memory:'});
const browser=await chromium.launch({executablePath:process.env.TRI_CHROMIUM||'/usr/bin/chromium',args:['--no-sandbox','--disable-gpu']});
try{
    for(const width of [1280,390]){
        const page=await browser.newPage({viewport:{width,height:900}});
        const errors=[];
        page.on('pageerror',e=>errors.push(e.message));
        await page.route('**/*',route=>route.request().url().startsWith(app.url+'/')?route.continue():route.abort());
        await page.goto(app.url);
        await page.locator('#available').filter({hasNotText:'—'}).waitFor();
        await page.getByLabel('Description').fill('Public fixture '+width);
        await page.getByLabel('Currency').selectOption('USD');
        await page.getByLabel('Amount',{exact:true}).fill('4.50');
        await page.getByLabel('TRI per USD').fill('3');
        await page.getByRole('button',{name:'Create test request'}).click();
        const card=page.locator('.invoice').filter({hasText:'Public fixture '+width});
        await card.waitFor();
        assert.match(await card.innerText(),/13.500000 TRI · pending/);
        assert.match(await card.innerText(),/DO NOT PAY/);
        await card.getByRole('button',{name:'Cancel request'}).click();
        await card.getByText('13.500000 TRI · cancelled').waitFor();
        assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width);
        assert.deepEqual(errors,[]);
        console.log('Browser acceptance passed:',width,'px');
        await page.close();
    }
}finally{await browser.close();await app.close();}
