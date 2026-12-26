import http from 'node:http';
import { randomBytes } from 'node:crypto';
import { readFileSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openLedger, Problem } from './ledger.mjs';
const html=readFileSync(new URL('./index.html',import.meta.url));
const script=readFileSync(new URL('./ui.js',import.meta.url));
const css=readFileSync(new URL('./style.css',import.meta.url));
export async function start({dbPath,port=0}){
    const ledger=await openLedger(dbPath);
    const csrf=randomBytes(32).toString('hex');
    const server=http.createServer(async(req,res)=>{
        const origin='http://127.0.0.1:'+server.address().port;
        res.setHeader('Cache-Control','no-store');
        res.setHeader('X-Content-Type-Options','nosniff');
        res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'");
        res.setHeader('Referrer-Policy','no-referrer');
        const send=(code,body,type='application/json')=>{res.writeHead(code,{'Content-Type':type});res.end(type==='application/json'?JSON.stringify(body):body);};
        try{
            if(req.headers.host!==origin.slice(7))throw new Problem('Invalid host',403);
            if(req.method==='GET'){
                if(req.url==='/')return send(200,html,'text/html; charset=utf-8');
                if(req.url==='/ui.js')return send(200,script,'text/javascript; charset=utf-8');
                if(req.url==='/style.css')return send(200,css,'text/css; charset=utf-8');
                if(req.url==='/api/state')return send(200,{mode:'public-fixtures-only',csrf,invoices:ledger.list,available:ledger.available});
            }
            if(req.method==='POST'){
                if(req.headers.origin!==origin||req.headers['x-tri-csrf']!==csrf||req.headers['content-type']!=='application/json')throw new Problem('Request origin or token rejected',403);
                let data='';
                for await(const chunk of req){data+=chunk;if(Buffer.byteLength(data)>8192)throw new Problem('Request too large',413);}
                let body;try{body=JSON.parse(data);}catch{throw new Problem('Invalid JSON');}
                if(req.url==='/api/invoices')return send(200,await ledger.create(body));
                if(req.url==='/api/cancel'){
                    if(!body||Object.keys(body).length!==1)throw new Problem('Unexpected request fields');
                    return send(200,ledger.cancel(body.id));
                }
            }
            throw new Problem('Not found',404);
        }catch(e){send(e instanceof Problem?e.status:500,{error:e instanceof Problem?e.message:'Internal error'});}
    });
    server.requestTimeout=10000;
    server.headersTimeout=5000;
    try{await new Promise((ok,fail)=>{server.once('error',fail);server.listen(port,'127.0.0.1',ok);});}catch(e){ledger.close();throw e;}
    return {server,ledger,url:'http://127.0.0.1:'+server.address().port,close:()=>new Promise((ok,fail)=>server.close(e=>{ledger.close();e?fail(e):ok();}))};
}
if(process.argv[1] && resolve(process.argv[1])===resolve(fileURLToPath(import.meta.url))){
    if(process.argv.length!==3||process.argv[2]!=='--demo'){console.error('Run only with --demo. Live wallet mode is unavailable.');process.exit(2);}
    mkdirSync('triangles-pay-demo',{mode:0o700,recursive:true});
    const app=await start({dbPath:'triangles-pay-demo/ledger.demo.sqlite',port:8787});
    console.log('PUBLIC TEST FIXTURES — NEVER PAY. Open '+app.url);
    process.on('SIGINT',async()=>{await app.close();process.exit(0);});
}
