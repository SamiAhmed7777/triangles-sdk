const $=id=>document.getElementById(id);
let state, requestId, requestBody;
function row(tag,text){const e=document.createElement(tag);e.textContent=text;return e;}
async function getState(){
    const res=await fetch('/api/state',{cache:'no-store'});
    if(!res.ok)throw Error('Could not load workspace');
    state=await res.json();
    $('pending').textContent=state.invoices.filter(i=>i.state==='pending').length;
    $('cancelled').textContent=state.invoices.filter(i=>i.state==='cancelled').length;
    $('available').textContent=state.available;
    $('rows').replaceChildren();
    if(!state.invoices.length){$('rows').append(row('p','No requests yet. Create one to begin.'));return;}
    for(const i of state.invoices){
        const card=row('article','');card.className='invoice';
        const details=row('div','');details.append(row('h3',i.description),row('p',i.amount+' TRI · '+i.state),row('code',i.address),row('small','TEST ADDRESS — DO NOT PAY'));
        card.append(details);
        if(i.state==='pending'){
            const b=row('button','Cancel request');b.type='button';b.className='secondary';
            b.addEventListener('click',async()=>{b.disabled=true;try{await post('/api/cancel',{id:i.id});await getState();}catch(e){$('status').textContent=e.message;b.disabled=false;}});
            card.append(b);
        }
        $('rows').append(card);
    }
}
async function post(path,body){
    const res=await fetch(path,{method:'POST',headers:{'Content-Type':'application/json','X-TRI-CSRF':state.csrf},body:JSON.stringify(body)});
    const result=await res.json();
    if(!res.ok)throw Error(result.error);
    return result;
}
$('currency').addEventListener('change',()=>{$('ratebox').hidden=$('currency').value==='TRI';});
$('new').addEventListener('submit',async e=>{
    e.preventDefault();
    const details={description:$('description').value.trim(),currency:$('currency').value,total:$('total').value.trim(),rate:$('currency').value==='TRI'?'1':$('rate').value.trim()};
    const serialized=JSON.stringify(details);
    if(requestBody!==serialized){requestBody=serialized;requestId=crypto.randomUUID();}
    const button=e.target.querySelector('button');button.disabled=true;
    try{
        await post('/api/invoices',{...details,requestId});
        requestId=null;requestBody=null;
        e.target.reset();$('ratebox').hidden=true;$('status').textContent='Test request created. No payment has been recorded.';
        await getState();
    }catch(err){$('status').textContent=err.message;}finally{button.disabled=false;}
});
getState().catch(e=>{$('status').textContent=e.message;});
