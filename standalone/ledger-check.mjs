import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync, symlinkSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openLedger } from './ledger.mjs';
import { start } from './server.mjs';
import { parseUri } from '../payments.js';
const req=(extra={})=>({requestId:randomUUID(),description:'Test invoice',currency:'USD',total:'4.50',rate:'3',...extra});
test('SDK quote, URI and immutable idempotency, cancellation never releases',async()=>{
    const l=await openLedger(':memory:');
    try{
        const r=req(), a=await l.create(r);
        assert.equal(a.amount,'13.500000');assert.equal(a.state,'pending');
        assert.deepEqual(await parseUri(a.demo_uri),{amount:a.amount,address:a.address});
        assert.equal((await l.create(r)).id,a.id);assert.equal(l.available,19);
        await assert.rejects(l.create({...r,total:'4.51'}),/different details/);
        assert.equal(l.cancel(a.id).state,'cancelled');
        assert.equal(l.cancel(a.id).state,'cancelled');
        assert.equal((await l.create(r)).state,'cancelled');
        assert.notEqual((await l.create(req())).address,a.address);
        assert.equal(l.available,18);
        assert.throws(()=>l.db.prepare('DELETE FROM invoice WHERE id=?').run(a.id));
        assert.throws(()=>l.db.prepare("UPDATE invoice SET state='pending' WHERE id=?").run(a.id));
        assert.throws(()=>l.db.prepare("UPDATE invoice SET amount='1' WHERE id=?").run(a.id));
    }finally{l.close();}
});
test('precise decimal and invalid request rejection',async()=>{
    const l=await openLedger(':memory:');
    try{
        assert.equal((await l.create(req({rate:'2.743484'}))).amount,'12.345678');
        for(const bad of [{total:'0'},{total:'1e3'},{total:4.5},{rate:'0'},{total:'2222223',rate:'1'},{description:'x\n'},{currency:'BTC'},{currency:'TRI',rate:'2'},{requestId:'bad'},{state:'paid'},{address:'fake'}])
            await assert.rejects(l.create(req(bad)));
        assert.equal(l.available,19);
    }finally{l.close();}
});
test('durable database, even cancelled slots are exhausted, no reassignment on restart',async()=>{
    const dir=mkdtempSync(join(tmpdir(),'tri-pay-'));
    const path=join(dir,'ledger.demo.sqlite');
    let l=await openLedger(path);
    try{
        const ids=new Set(), addresses=new Set();
        for(let i=0;i<20;i++){
            const r=await l.create(req());ids.add(r.id);addresses.add(r.address);
            if(i%2===0)l.cancel(r.id);
        }
        assert.equal(ids.size,20);assert.equal(addresses.size,20);assert.equal(l.available,0);
        l.close();l=await openLedger(path);
        assert.equal(l.list.length,20);assert.equal(l.available,0);
        await assert.rejects(l.create(req()),/exhausted/);
    }finally{l.close();rmSync(dir,{recursive:true,force:true});}
});
test('unknown and symlink databases are refused without modifying foreign file',async()=>{
    const dir=mkdtempSync(join(tmpdir(),'tri-pay-'));
    try{
        const f=join(dir,'foreign.demo.sqlite');writeFileSync(f,'untouched');
        await assert.rejects(openLedger(f));
        assert.equal(readFileSync(f,'utf8'),'untouched');
        await assert.rejects(openLedger(join(dir,'real-wallet.sqlite')));
        if(process.platform!=='win32'){
            symlinkSync(f,join(dir,'link.demo.sqlite'));
            await assert.rejects(openLedger(join(dir,'link.demo.sqlite')),/unsafe/);
        }
    }finally{rmSync(dir,{recursive:true,force:true});}
});
test('loopback HTTP requests reject foreign origin, invalid host, missing token, paid API; concurrent requests have unique addresses',async()=>{
    const app=await start({dbPath:':memory:'});
    try{
        const state=await (await fetch(app.url+'/api/state')).json();
        const headers={'Content-Type':'application/json','X-TRI-CSRF':state.csrf,Origin:app.url};
        const post=(path,body,h=headers)=>fetch(app.url+path,{method:'POST',headers:h,body:JSON.stringify(body)});
        assert.equal((await post('/api/invoices',req(),{...headers,Origin:'https://example.invalid'})).status,403);
        assert.equal((await post('/api/invoices',req(),{...headers,'X-TRI-CSRF':'bad'})).status,403);
        assert.equal((await post('/api/paid',req())).status,404);
        const responses=await Promise.all(Array.from({length:24},()=>post('/api/invoices',req())));
        const rows=await Promise.all(responses.filter(r=>r.status===200).map(r=>r.json()));
        assert.equal(rows.length,20);assert.equal(new Set(rows.map(r=>r.address)).size,20);
        assert.equal(responses.filter(r=>r.status===409).length,4);
        const html=await fetch(app.url);assert.equal(html.status,200);assert.match(await html.text(),/Never send TRI/);
        assert.match(html.headers.get('content-security-policy'),/frame-ancestors 'none'/);
    }finally{await app.close();}
});
