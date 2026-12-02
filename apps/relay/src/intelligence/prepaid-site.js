import { SERVICES, fits } from './catalog.js';

export function checkoutPage() {
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Prepaid checkout · XGuard</title><style>
:root{font-family:Inter,system-ui,sans-serif;color:#20372f;background:#f5f7f3;line-height:1.5}*{box-sizing:border-box}main{max-width:50rem;margin:auto;padding:2rem 1rem 4rem}header{display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid #cbd6cd;padding-bottom:1rem}a{color:#235d45}h1{font:normal clamp(2.4rem,7vw,3.8rem)/1.05 Georgia,serif;margin:2.3rem 0 .7rem}h2{font-size:1.1rem}section{margin:1.5rem 0;padding:1.25rem;background:white;border:1px solid #d3dfd6;border-radius:.55rem}label{display:block;font-weight:600;margin:.8rem 0 .25rem}input,select,textarea,button{font:inherit;max-width:100%}input,select,textarea{width:100%;padding:.6rem;border:1px solid #92a59a;border-radius:.3rem}textarea,pre{font-family:ui-monospace,monospace}pre{overflow:auto;white-space:pre-wrap;overflow-wrap:anywhere}button{color:white;background:#27593f;border:0;border-radius:.35rem;padding:.65rem 1.2rem;cursor:pointer}button:disabled{opacity:.55;cursor:default}summary{cursor:pointer}details{margin:1rem 0}.tools{display:flex;gap:.7rem;flex-wrap:wrap;align-items:center}p{margin:.65rem 0}.status{font-weight:600}[hidden]{display:none!important}
</style></head><body><main><header><a href="/">XGuard</a><a href="/api/intelligence/v1/catalog">Service catalog</a></header>
<h1>Prepaid checkout</h1><p>USD 1 buys 1,000 successful operations. Each unit costs USD 0.001. A fact batch uses one unit per fact.</p>
<section><h2>Choose a task</h2><form id="task"><label for="service">Service</label><select id="service"></select><p id="description"></p><div id="fields"></div><p id="cost"></p><button id="run" disabled>Check payment availability</button></form>
<p class="status" id="status" role="status" aria-live="polite">Checking checkout availability…</p><p><a href="/api/intelligence/v1/install">Pay per use with USDC on Base</a></p></section>
<section><h2>Your balance and receipts</h2><div id="packs"></div><p id="balance">No saved pack in this browser.</p><div class="tools"><button type="button" id="refresh" hidden>Recover order</button><button type="button" id="change" hidden>Choose a different task</button><button type="button" id="download" hidden>Save recovery file</button></div>
<details><summary>Restore from a recovery file</summary><label for="recovery">Private XGuard recovery file</label><input id="recovery" type="file" accept="application/json,.json"><p>Keep this file private. It allows its holder to spend the balance.</p></details><pre id="result" aria-live="polite"></pre></section>
<noscript>Enable JavaScript to purchase or use a pack. The service catalog includes the HTTP payment instructions.</noscript>
</main><script src="/assets/intelligence-checkout.js" defer></script></body></html>`;
  return new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8',
    'content-security-policy': "default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'" } });
}

const browserSource = String.raw`function browser(services, fitsInput) {
  const byId = id => document.getElementById(id);
  const say = text => { byId('status').textContent = text; };
  const storeKey = 'xguard.intelligence.packs.v1';
  let saved, available = false, balance = null, busy = false;
  try { saved = JSON.parse(localStorage.getItem(storeKey) || '{"packs":[]}'); }
  catch { say('Browser storage is unavailable. Open checkout in a browser that can save your order.'); return; }
  const active = () => saved.packs.find(p => p.key === saved.selected);
  const persist = () => localStorage.setItem(storeKey, JSON.stringify(saved));
  const selected = () => services.find(s => s.route === byId('service').value);
  const statusMessage = error => say(error.message || 'The request could not be completed. Recover the same order to retry.');
  function option(parent, value, text) {
    const node = document.createElement('option'); node.value = value; node.textContent = text; parent.append(node);
  }
  for (const s of services) option(byId('service'), s.route, s.name);
  function units(route, input) { return route === 'batch' ? input.facts?.length : 1; }
  function renderFields() {
    const s = selected(), fields = byId('fields'); fields.replaceChildren(); byId('description').textContent = s.description;
    if (s.route === 'facts') {
      const label = document.createElement('label'); label.htmlFor = 'fact'; label.textContent = 'Fact identifier';
      const input = document.createElement('input'); input.id = 'fact'; input.value = s.example.fact; input.required = true; fields.append(label,input);
    } else {
      const label = document.createElement('label'); label.htmlFor = 'input'; label.textContent = 'Service input (JSON)';
      const input = document.createElement('textarea'); input.id = 'input'; input.rows = 6; input.value = JSON.stringify(s.example,null,2); fields.append(label,input);
    }
    showCost();
  }
  function readTask() {
    const s = selected();
    const input = s.route === 'facts' ? { fact: byId('fact').value.trim() } : JSON.parse(byId('input').value);
    if (!fitsInput(s.schema,input)) throw Error('Check the service input against its catalog entry.');
    return { route:s.route,input,units:units(s.route,input) };
  }
  function showCost() {
    try { const n=readTask().units; byId('cost').textContent='This task uses '+n+' '+(n===1?'unit':'units')+' on successful delivery.'; }
    catch { byId('cost').textContent='Enter a valid input to calculate this task.'; }
  }
  byId('service').onchange=()=>{ renderFields(); show(); }; byId('fields').oninput=()=>{ showCost(); show(); }; renderFields();
  function show() {
    const p=active(), pending=p?.pending;
    byId('refresh').hidden=!p; byId('download').hidden=!p;
    byId('change').hidden=!(balance?.funded && p?.pending); byId('change').disabled=busy;
    byId('balance').textContent=balance ? 'Order '+balance.status+' · '+balance.remaining_units+' units available.' : p?'Saved order. Recover it to check its balance.':'No saved pack in this browser.';
    let required;
    try { required=readTask().units; } catch { required=Infinity; }
    const canUse=balance?.funded && balance.remaining_units>=required;
    const waiting=pending && p && !['REFUNDED','REVERSED','EXPIRED','REVIEW_REQUIRED','REFUND_REQUIRED'].includes(balance?.status);
    byId('run').textContent=waiting?'Continue saved task':canUse?'Run using my balance':available?'Buy a USD 1 pack and run':'Card checkout unavailable';
    byId('run').disabled=busy || !(canUse||available||waiting) || (!waiting && !Number.isFinite(required));
    const list=byId('packs');list.replaceChildren();
    if(saved.packs.length>1){
      const label=document.createElement('label');label.htmlFor='pack-select';label.textContent='Saved packs';
      const select=document.createElement('select');select.id='pack-select';
      for(const [index,item] of saved.packs.entries())option(select,item.key,'Pack '+(index+1)+(item.id?' · '+item.id.slice(-8):''));
      select.value=saved.selected;select.onchange=()=>{saved.selected=select.value;persist();balance=null;guard(()=>recover(false));};list.append(label,select);
    }
  }
  async function api(path, init={}) {
    const res=await fetch(path,{...init,cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer'});
    const value=await res.json(); if(!res.ok) throw Object.assign(Error(value.error || 'Request failed. Recover the same order to retry.'),{status:res.status}); return value;
  }
  const headers = p => ({'content-type':'application/json','x-xguard-checkout-token':p.token});
  const path = p => '/v1/prepaid/orders/'+p.id;
  async function execute(p) {
    const task=p.pending;
    const output=await api('/api/intelligence/v1/'+task.route,{method:'POST',headers:{...headers(p),'x-xguard-prepaid-order':p.id,'idempotency-key':task.key},body:JSON.stringify(task.input)});
    byId('result').textContent=JSON.stringify(output,null,2);
    p.last=p.pending;delete p.pending;persist();
    balance={status:'SUCCEEDED',funded:true,remaining_units:output.remaining_units};say(output.replayed?'Recovered your previous result.':'Task completed. Your receipt is below.');
  }
  async function recover(capture, resume=false) {
    const p=active(); if(!p) return;
    const result=p.id ? await api(path(p),{headers:headers(p)}) :
      await api('/v1/prepaid/orders',{method:'POST',headers:{...headers(p),'idempotency-key':p.key},body:'{}'});
    if(!result.order?.id) throw Error('Order recovery unavailable. Keep the original recovery file.');
    p.id=result.order.id;persist();
    if(capture && result.order.status==='AWAITING_PAYMENT') await api(path(p)+'/capture',{method:'POST',headers:headers(p)});
    balance=await api(path(p)+'/balance',{headers:headers(p)});
    for(let attempt=0;resume && ['CAPTURING','PAID','EXECUTING','DELIVERY_PENDING'].includes(balance.status) && attempt<5;attempt++){
      await new Promise(done=>setTimeout(done,1200));balance=await api(path(p)+'/balance',{headers:headers(p)});
    }
    if (balance.funded && p.pending && resume) return execute(p);
    if (resume && balance.status==='AWAITING_PAYMENT' && result.order.approval_url && !capture) {
      const destination=new URL(result.order.approval_url);
      if(destination.origin!=='https://www.paypal.com'||destination.pathname!=='/checkoutnow')throw Error('Merchant approval link is unavailable.');
      location.assign(destination.href);return;
    }
    if (p.last && !p.pending && resume) {
      const result=await api(path(p)+'/operations/'+p.last.key,{headers:headers(p)});
      byId('result').textContent=JSON.stringify(result,null,2);
    }
    say(balance.funded?'Your balance is ready.':'Order status: '+balance.status+'. Recover the same order for updates.');
  }
  async function guard(fn) {
    if(busy)return;busy=true;show();try{await fn();}catch(e){statusMessage(e);}finally{busy=false;show();}
  }
  byId('task').onsubmit=e=>{e.preventDefault();guard(async()=>{
    let p=active();
    if(p?.pending && !['EXPIRED','REFUNDED','REVERSED','REVIEW_REQUIRED','REFUND_REQUIRED'].includes(balance?.status))return recover(false,true);
    const task=readTask();
    if(!balance?.funded||balance.remaining_units<task.units){
      if(!available)throw Error('Card checkout is currently unavailable.');
      p={key:crypto.randomUUID(),token:crypto.randomUUID().replaceAll('-','')+crypto.randomUUID().replaceAll('-','')};
      saved.packs.push(p);saved.selected=p.key;balance=null;
    }
    p.pending={...task,key:crypto.randomUUID()};persist();
    if(balance?.funded)return execute(p);await recover(false,true);
  });};
  byId('refresh').onclick=()=>guard(()=>recover(true,true));
  byId('change').onclick=()=>guard(async()=>{
    const p=active();if(!p?.pending||!balance?.funded)return;
    try {
      const last=await api(path(p)+'/operations/'+p.pending.key,{headers:headers(p)});
      byId('result').textContent=JSON.stringify(last,null,2);p.last=p.pending;
    } catch(e) { if(e.message!=='prepaid_operation_not_delivered')throw e; }
    delete p.pending;persist();say('Choose your next task. Your balance is available.');
  });
  byId('download').onclick=()=>{const p=active();if(!p)return;const link=document.createElement('a');
    const url=URL.createObjectURL(new Blob([JSON.stringify({format:'xguard-pack-v1',id:p.id,key:p.key,token:p.token,pending:p.pending,last:p.last})],{type:'application/json'}));
    link.href=url;link.download='xguard-private-recovery.json';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
  byId('recovery').onchange=()=>guard(async()=>{
    const file=byId('recovery').files[0];if(!file||file.size>120000)throw Error('Choose an XGuard recovery file.');
    const p=JSON.parse(await file.text());
    if(p.format!=='xguard-pack-v1'||!/^[-A-Za-z0-9_]{16,100}$/.test(p.key)||!/^[-A-Za-z0-9_]{40,128}$/.test(p.token)||(p.id&&!/^xgo_[a-f0-9]{40}$/.test(p.id)))throw Error('Invalid recovery file.');
    for(const t of [p.pending,p.last].filter(Boolean)){const s=services.find(s=>s.route===t.route);if(!s||!fitsInput(s.schema,t.input)||!/^[-A-Za-z0-9_]{8,128}$/.test(t.key))throw Error('Invalid saved task.');}
    const known=saved.packs.find(item=>item.key===p.key);if(known&&known.token!==p.token)throw Error('Recovery file conflicts with a saved pack.');
    if(!known)saved.packs.push(p);saved.selected=p.key;persist();balance=null;if(p.id)await recover(false);
  });
  guard(async()=>{
    const cfg=await api('/v1/prepaid/config');available=cfg.ready;
    say(available?'PayPal will show the payment methods available to you.':'Card purchases are currently unavailable. Existing funded packs can still be used.');
    const returned=new URL(location.href).searchParams.get('paypal');
    if(returned)history.replaceState(null,'','/checkout');
    if(active()?.id)await recover(returned==='return',returned==='return');
    if(returned==='cancel')say('Checkout cancelled. Your saved order is available for recovery.');
  });
}`;

export function checkoutScript() {
  const services = SERVICES.map(({route,name,description,example,schema}) => ({route,name,description,example,schema}));
  return new Response('('+browserSource+')('+JSON.stringify(services)+', '+fits.toString()+');', {
    headers: { 'content-type':'text/javascript; charset=utf-8' },
  });
}
