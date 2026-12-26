import { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';
import { lstatSync, openSync, closeSync, readFileSync } from 'node:fs';
import { quote, uri, validAddress, parseUri } from '../payments.js';
const fixtures=JSON.parse(readFileSync(new URL('./fixture.json', import.meta.url),'utf8'));
const idPattern=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export class Problem extends Error { constructor(message,status=400){super(message);this.status=status;} }
const assert=(ok,message,status)=>{if(!ok)throw new Problem(message,status);};
function exact(obj,keys){
    assert(obj && typeof obj==='object' && !Array.isArray(obj) && Object.keys(obj).sort().join()===keys.sort().join(),'Unexpected request fields');
}
function request(input){
    exact(input,['requestId','description','currency','total','rate']);
    const {requestId,description,currency,total,rate}=input;
    assert(typeof requestId==='string' && idPattern.test(requestId),'Invalid request ID');
    assert(typeof description==='string' && description===description.trim() && description.length>=1 && description.length<=120 && !/[\u0000-\u001f\u007f]/.test(description),'Invalid description');
    assert(['TRI','USD'].includes(currency),'Unsupported currency');
    assert(typeof total==='string' && typeof rate==='string','Amounts must be decimal strings');
    assert(currency!=='TRI'||rate==='1','TRI rate must be 1');
    let amount;
    try{amount=quote(total,rate);}catch{throw new Problem('Invalid amount or rate');}
    return {requestId:requestId.toLowerCase(),description,currency,total,rate,amount};
}
export async function openLedger(path){
    // Prototype has no real-wallet mode. Existing unknown DBs must never be migrated.
    assert(path===':memory:' || typeof path==='string' && path.endsWith('.demo.sqlite'),'Use a dedicated .demo.sqlite database');
    let existing=false;
    if(path!==':memory:'){
        try {
            const st=lstatSync(path);
            assert(st.isFile()&&!st.isSymbolicLink(),'Refusing unsafe database path');
            existing=true;
        } catch(e) {
            if(e.code!=='ENOENT')throw e;
            closeSync(openSync(path,'wx',0o600));
        }
    }
    for(const addr of fixtures) assert(await validAddress(addr),'Invalid public fixture');
    assert(new Set(fixtures).size===fixtures.length,'Duplicate public fixture');
    const db=new DatabaseSync(path);
    try {
        db.exec('PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON; PRAGMA trusted_schema=OFF;');
        if(existing){
            assert(db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='meta'").get(),'Not a Triangles Pay demo database');
            assert(db.prepare('SELECT value FROM meta WHERE key=?').get('mode')?.value==='public-fixtures-v1','Unsupported database mode');
        }
        if(!existing){
            db.exec(`BEGIN IMMEDIATE;
            CREATE TABLE meta(key TEXT PRIMARY KEY,value TEXT NOT NULL) STRICT;
            INSERT INTO meta VALUES('mode','public-fixtures-v1');
            CREATE TABLE receiving(address TEXT PRIMARY KEY, ordinal INTEGER UNIQUE NOT NULL) STRICT;
            CREATE TABLE invoice(id TEXT PRIMARY KEY, request_id TEXT UNIQUE NOT NULL,
              description TEXT NOT NULL,currency TEXT NOT NULL,total TEXT NOT NULL,rate TEXT NOT NULL,
              amount TEXT NOT NULL,address TEXT UNIQUE NOT NULL REFERENCES receiving(address),
              state TEXT NOT NULL CHECK(state IN ('pending','cancelled')),created TEXT NOT NULL) STRICT;
            CREATE TRIGGER invoice_no_delete BEFORE DELETE ON invoice BEGIN SELECT RAISE(ABORT,'issued addresses cannot be released'); END;
            CREATE TRIGGER invoice_no_change BEFORE UPDATE ON invoice WHEN
              OLD.id IS NOT NEW.id OR OLD.request_id IS NOT NEW.request_id OR OLD.address IS NOT NEW.address OR
              OLD.description IS NOT NEW.description OR OLD.currency IS NOT NEW.currency OR OLD.total IS NOT NEW.total OR
              OLD.rate IS NOT NEW.rate OR OLD.amount IS NOT NEW.amount OR OLD.created IS NOT NEW.created OR
              OLD.state='cancelled' OR NEW.state!='cancelled'
              BEGIN SELECT RAISE(ABORT,'immutable invoice'); END;`);
            const ins=db.prepare('INSERT INTO receiving(address,ordinal) VALUES(?,?)');
            fixtures.forEach((a,i)=>ins.run(a,i));
            db.exec('COMMIT;');
        }
        const rows=db.prepare('SELECT address FROM receiving ORDER BY ordinal').all().map(r=>r.address);
        assert(JSON.stringify(rows)===JSON.stringify(fixtures),'Unexpected receiving pool; refusing to operate');
        return new Ledger(db);
    }catch(e){db.close();throw e;}
}
class Ledger{
    constructor(db){this.db=db;}
    close(){this.db.close();}
    get list(){return this.db.prepare('SELECT * FROM invoice ORDER BY created DESC,id DESC').all();}
    get available(){return this.db.prepare('SELECT count(*) AS count FROM receiving r WHERE NOT EXISTS(SELECT 1 FROM invoice i WHERE i.address=r.address)').get().count;}
    async create(input){
        const p=request(input);
        // Validate quote and candidates before BEGIN; do not await within transaction.
        this.db.exec('BEGIN IMMEDIATE');
        let row;
        try{
            const old=this.db.prepare('SELECT * FROM invoice WHERE request_id=?').get(p.requestId);
            if(old){
                assert(['description','currency','total','rate','amount'].every(k=>old[k]===p[k]),'Request ID already used for different details',409);
                row=old;
            }else{
                const addr=this.db.prepare('SELECT r.address FROM receiving r WHERE NOT EXISTS(SELECT 1 FROM invoice i WHERE i.address=r.address) ORDER BY ordinal LIMIT 1').get();
                assert(addr,'Receiving pool exhausted',409);
                const id=randomUUID();
                this.db.prepare('INSERT INTO invoice VALUES(?,?,?,?,?,?,?,?,?,?)').run(id,p.requestId,p.description,p.currency,p.total,p.rate,p.amount,addr.address,'pending',new Date().toISOString());
                row=this.db.prepare('SELECT * FROM invoice WHERE id=?').get(id);
            }
            this.db.exec('COMMIT');
        }catch(e){this.db.exec('ROLLBACK');throw e;}
        // Public fixture addresses only. The URI is never a proof of receipt.
        const link=await uri(row.address,row.amount);
        const parsed=await parseUri(link);
        assert(parsed.address===row.address && parsed.amount===row.amount,'Stored invoice mismatch',500);
        return {...row,demo_uri:link};
    }
    cancel(id){
        assert(typeof id==='string'&&idPattern.test(id),'Invalid invoice ID');
        const row=this.db.prepare('SELECT * FROM invoice WHERE id=?').get(id);
        assert(row,'Invoice not found',404);
        if(row.state==='pending') this.db.prepare("UPDATE invoice SET state='cancelled' WHERE id=? AND state='pending'").run(id);
        return this.db.prepare('SELECT * FROM invoice WHERE id=?').get(id);
    }
}
