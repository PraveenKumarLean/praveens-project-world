// Read-only progress page. Local (127.0.0.1): reads status.json from the controller. Public (GitHub Pages):
// reads the one snapshot issue the controller updates. Both carry the same whitelist snapshot (version 2).
const cfg=await (await fetch('config.json?v=ap1',{cache:'no-cache'})).json();
const $=id=>document.getElementById(id);
const node=(tag,txt,cls='')=>{const e=document.createElement(tag);e.textContent=txt;if(cls)e.className=cls;return e};
const label={waiting:'Not queued',ready:'Ready',running:'Running',waiting_quota:'Waiting for quota',interrupted:'Interrupted',review:'Gates passed · review',approved:'Approved',rejected:'Rejected',failed:'Failed',stopped:'Stopped',blocked:'Blocked'};
const cls={review:'done',approved:'done',running:'working',failed:'needs-fix',blocked:'blocked',rejected:'needs-fix',waiting_quota:'blocked',interrupted:'blocked',stopped:'blocked'};
const names={claude:'Claude Code',codex:'Codex'};
const STALE=10*60*1000;
let snap=null,local=false,failed=false,lastSync='',inFlight=false,nextRead=0,failures=0;
const stamp=t=>t?new Date(t).toLocaleString():'';
function row(name,badge,c){const e=node('div','','row');e.append(node('span',name),node('span',badge,'badge '+(c||'')));return e}
function valid(s){return s&&s.version===2&&Array.isArray(s.tasks)&&Array.isArray(s.phases)&&Number.isFinite(Date.parse(s.time))}
function render(){
 const age=snap?Date.now()-Date.parse(snap.time):Infinity;
 $('stale').hidden=!(snap&&age>STALE);
 if(snap&&age>STALE)$('stale').textContent='⚠ Stale: no update from the Mac for '+Math.round(age/60000)+' min (Mac asleep, offline or controller stopped).';
 $('sync').textContent=failed?'Connection paused · showing last data':lastSync?(local?'Local page · ':'')+'checked '+lastSync:'Connecting…';
 if(!snap){$('signal').textContent='Waiting for the first update';return}
 const cur=snap.current;
 $('signal').textContent='Mode: '+snap.mode+(cur?' · running '+cur.id+' · attempt '+cur.attempt+'/'+cur.max+' · '+(names[cur.worker]||'—'):' · no task running');
 const counts=$('counts');counts.replaceChildren();
 for(const [k,v] of Object.entries(snap.counts||{}))counts.append(node('span',(label[k]||k)+' '+v,'badge '+(cls[k]||'')));
 $('timing').textContent='Last update '+stamp(snap.time)+'. Updates about once a minute while the Mac is awake.';
 const tasks=$('tasks');tasks.replaceChildren();
 if(!snap.tasks.length)tasks.append(node('p','No autopilot tasks yet.'));
 for(const t of snap.tasks){
  tasks.append(row(t.id+' · '+t.title,(label[t.state]||t.state)+(t.attempt?' · '+t.attempt+'/'+t.max:'')+(t.worker?' · '+(names[t.worker]||t.worker):''),cls[t.state]));
  const g=(t.gates||[]).map(x=>x.name+' '+(x.passed?'PASS':'FAIL')+(x.n?' (n='+x.n+')':'')+Object.entries(x.numbers||{}).map(([k,v])=>' '+k+'='+v).join(''));
  if(g.length||t.updated)tasks.append(node('small',(g.join(' · ')||'No gate result yet')+(t.updated?' · '+stamp(t.updated):'')));
  for(const src of t.images||[]){const a=node('a','');a.href=src;const img=node('img','');img.src=src;img.alt=t.id+' evidence';img.loading='lazy';a.append(img);tasks.append(a)}
 }
 const phases=$('phases');phases.replaceChildren();
 for(const p of snap.phases)phases.append(row(p.name,p.done+' / '+p.total+' complete',p.total&&p.done===p.total?'done':''));
 const plan=$('plan');plan.replaceChildren();
 for(const i of snap.plan||[])plan.append(row(i.id+' '+i.title,i.done?'Done':'Open',i.done?'done':''));
}
async function read(){
 if(local){const r=await fetch('status.json',{cache:'no-store'});if(!r.ok)throw Error('local read failed');return r.json()}
 const r=await fetch('https://api.github.com/repos/'+cfg.repo+'/issues/'+cfg.snapshot,{signal:AbortSignal.timeout(12000),cache:'no-cache'});
 if(!r.ok){const reset=Number(r.headers.get('x-ratelimit-reset'));if(r.headers.get('x-ratelimit-remaining')==='0'&&reset)nextRead=Math.max(nextRead,reset*1000+2000);throw Error('read failed')}
 const issue=await r.json();if(issue.user.login!==cfg.owner)throw Error('unexpected publisher');return JSON.parse(issue.body);
}
async function refresh(){
 if(document.hidden||inFlight||Date.now()<nextRead)return;
 inFlight=true;nextRead=Date.now()+(local?30000:60000);
 try{const s=await read();if(!valid(s))throw Error('invalid snapshot');snap=s;try{localStorage.setItem('pw-ap-v2',JSON.stringify(s))}catch{}
  lastSync=stamp(Date.now());failed=false;failures=0}
 catch{failed=true;failures=Math.min(failures+1,5);nextRead=Math.max(nextRead,Date.now()+60000*2**(failures-1))}
 finally{inFlight=false;render()}
}
try{const s=JSON.parse(localStorage.getItem('pw-ap-v2'));if(valid(s))snap=s}catch{}
try{const r=await fetch('status.json',{cache:'no-store'});local=r.ok&&valid(await r.json())}catch{local=false}
render();refresh();
setInterval(()=>{if(!document.hidden){render();refresh()}},10000);
document.addEventListener('visibilitychange',()=>{if(!document.hidden){render();refresh()}});
