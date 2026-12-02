// Read-only progress page. Local (127.0.0.1): reads status.json from the controller every 10 s and streams the
// live activity panel from /live (Server-Sent Events). Public (GitHub Pages): reads the one snapshot issue the
// controller updates, as often as GitHub's anonymous limit allows (60 reads/hour per visitor, 304s included;
// never more often than every 30 s). Both carry the same whitelist snapshot (version 2); the public one has no
// activity lines, only the step type of "currently doing".
const cfg=await (await fetch('config.json?v=ap2',{cache:'no-cache'})).json();
const $=id=>document.getElementById(id);
const node=(tag,txt,cls='')=>{const e=document.createElement(tag);e.textContent=txt;if(cls)e.className=cls;return e};
const label={waiting:'Not queued',ready:'Ready',running:'Running',waiting_quota:'Waiting for quota',interrupted:'Interrupted',review:'Gates passed · review',approved:'Approved',rejected:'Rejected',failed:'Failed',stopped:'Stopped',blocked:'Blocked'};
const cls={review:'done',approved:'done',running:'working',failed:'needs-fix',blocked:'blocked',rejected:'needs-fix',waiting_quota:'blocked',interrupted:'blocked',stopped:'blocked'};
const names={claude:'Claude Code',codex:'Codex',controller:'controller'};
// Fixed wording for the whitelisted codes of the snapshot (the snapshot never carries free text for these).
const steps={preparing:'preparing the task',starting:'starting the worker',thinking:'thinking',planning:'planning',reading:'reading code',searching:'searching code',editing:'editing code',command:'running a command',unity:'working in Unity',unity_tests:'running Unity tests',browser_test:'running the browser test',blender:'running Blender',checking:'checking the changes',committing:'committing',gates:'running gates',reporting:'reporting',waiting_approval:'waiting for approval',waiting_quota:'waiting for quota',paused:'paused',stopped:'stopped',idle:'idle'};
const hhmm=a=>{const t=Date.parse(a);return Number.isFinite(t)?new Date(t).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'}):''};
const why={no_ready:()=>'no READY file yet',ready_older:()=>'READY older than SPEC (write a new READY)',ready_used:()=>'READY already used by the last run (write a new READY)',gate_missing:a=>'gate missing: '+(a||'?'),no_gates:()=>'SPEC lists no gates',paused:()=>'controller paused',stopped:()=>'controller stopped',busy:a=>'waits for '+(a||'the current task')+' to finish',next:()=>'next in queue',dirty:a=>'dirty files in the workspace'+(a?' ('+a+')':''),base_missing:()=>'base branch not found',quota:a=>'waiting for quota'+(a?' until '+hhmm(a):''),review:()=>'waiting for your approval',failed:a=>'gates failed after '+(a||3)+' attempts',error:()=>'controller error (see /log)',stopped_run:()=>'stopped by /stop',interrupted:()=>'interrupted; resumes when running'};
const STALE=10*60*1000,AMBER=120,RED=600;
let snap=null,local=false,failed=false,lastSync='',inFlight=false,nextRead=0,failures=0;
const stamp=t=>t?new Date(t).toLocaleString():'';
function row(name,badge,c){const e=node('div','','row');e.append(node('span',name),node('span',badge,'badge '+(c||'')));return e}
function valid(s){return s&&s.version===2&&Array.isArray(s.tasks)&&Array.isArray(s.phases)&&Number.isFinite(Date.parse(s.time))}
function whyText(w){const f=w&&why[w.code];return f?f(w.arg):''}
function render(){
 const age=snap?Date.now()-Date.parse(snap.time):Infinity;
 $('stale').hidden=!(snap&&age>STALE);
 if(snap&&age>STALE)$('stale').textContent='⚠ Stale: no update from the Mac for '+Math.round(age/60000)+' min (Mac asleep, offline or controller stopped).';
 $('sync').textContent=failed?'Connection paused · showing last data':lastSync?(local?'Local page · ':'')+'checked '+lastSync:'Connecting…';
 if(!snap){$('signal').textContent='Waiting for the first update';return}
 const cur=snap.current,d=snap.doing;
 if(d&&!local){$('doing').hidden=false;$('doing').classList.toggle('active',!!d.active&&age<STALE);
  $('doing-text').textContent='Currently doing: '+(steps[d.step]||'working')+(d.since?' · since '+hhmm(d.since):'')+' · last update '+hhmm(snap.time)}
 $('signal').textContent='Mode: '+snap.mode+(cur?' · running '+cur.id+' · attempt '+cur.attempt+'/'+cur.max+' · '+(names[cur.worker]||'—'):' · no task running');
 const counts=$('counts');counts.replaceChildren();
 for(const [k,v] of Object.entries(snap.counts||{}))counts.append(node('span',(label[k]||k)+' '+v,'badge '+(cls[k]||'')));
 $('timing').textContent='Last update '+stamp(snap.time)+(local?'. This page re-reads every 10 s.':'. Re-read about once a minute (GitHub limit for visitors).');
 const tasks=$('tasks');tasks.replaceChildren();
 if(!snap.tasks.length)tasks.append(node('p','No autopilot tasks yet.'));
 for(const t of snap.tasks){
  const w=whyText(t.why);
  tasks.append(row(t.id+' · '+t.title,(label[t.state]||t.state)+(t.attempt?' · '+t.attempt+'/'+t.max:'')+(t.worker?' · '+(names[t.worker]||t.worker):''),cls[t.state]));
  if(w)tasks.append(node('small','Why: '+w,'why'));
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
 const left=Number(r.headers.get('x-ratelimit-remaining')),reset=Number(r.headers.get('x-ratelimit-reset'))*1000;
 if(Number.isFinite(left)&&reset>Date.now())nextRead=Math.max(nextRead,left<=0?reset+2000:Date.now()+Math.max(30000,(reset-Date.now())/Math.max(1,left-2)));
 if(!r.ok)throw Error('read failed');
 const issue=await r.json();if(issue.user.login!==cfg.owner)throw Error('unexpected publisher');return JSON.parse(issue.body);
}
async function refresh(){
 if(document.hidden||inFlight||Date.now()<nextRead)return;
 inFlight=true;nextRead=Date.now()+(local?10000:30000);
 try{const s=await read();if(!valid(s))throw Error('invalid snapshot');snap=s;try{localStorage.setItem('pw-ap-v2',JSON.stringify(s))}catch{}
  lastSync=stamp(Date.now());failed=false;failures=0}
 catch{failed=true;failures=Math.min(failures+1,5);nextRead=Math.max(nextRead,Date.now()+(local?10000:60000)*2**(failures-1))}
 finally{inFlight=false;render()}
}
// ---------------------------------------------------------------- local live panel (127.0.0.1 only)
let head=null,skew=0,contact=false,lostAt=0,shown=0;
const two=n=>String(n).padStart(2,'0');
const clock=s=>{const d=new Date(s*1000);return two(d.getHours())+':'+two(d.getMinutes())+':'+two(d.getSeconds())};
const dur=s=>s<90?Math.round(s)+' s':s<5400?Math.round(s/60)+' min':(s/3600).toFixed(1)+' h';
function line(l){
 const li=node('li','','w-'+(l.w||'x'));
 li.append(node('time',clock(l.ts)),node('b',names[l.w]||l.w||''),node('span',' · '+(l.a||'')),node('span',l.x?' · '+l.x:'','tgt'));
 return li;
}
function addLines(list){
 const ol=$('activity'),atTop=ol.scrollTop<8,before=ol.scrollHeight;
 const frag=document.createDocumentFragment();
 for(let i=list.length-1;i>=0;i--)frag.append(line(list[i]));
 ol.prepend(frag);shown+=list.length;
 while(ol.children.length>500)ol.lastChild.remove();
 if(atTop)ol.scrollTop=0;else ol.scrollTop+=ol.scrollHeight-before;      // newest on top; keep a reader's place
 $('lv-count').textContent=ol.children.length+' lines';
}
function renderHead(){
 if(!head)return;
 const now=Date.now()/1000+skew,pill=$('pill');
 const age=head.last_ts?now-head.last_ts:null,ageCls=!head.running||age==null||age<=AMBER?'ok':age<=RED?'amber':'red';   // only a running task can be stale
 let state=head.pill.toLowerCase(),text=head.pill;
 if(!contact&&Date.now()-lostAt>5000){state='nocontact';text='NO CONTACT'}
 else if(head.pill==='WORKING'&&ageCls==='red'){state='stale';text='STALE'}
 pill.className='pill '+state;pill.textContent=text;
 pill.title=state==='stale'?'Working, but no event for over 10 min':state==='nocontact'?'The controller does not answer':'';
 $('lv-task').textContent=head.task?head.task+' · '+(head.title||''):'No run yet';
 const bits=[];
 if(head.worker)bits.push(names[head.worker]||head.worker);
 if(head.attempt)bits.push('attempt '+head.attempt+'/'+head.max);
 if(head.started)bits.push(head.running?dur(now-head.started)+' elapsed':'last run '+(head.run_state||'')+(head.ended?' · ended '+clock(head.ended):''));
 bits.push('step: '+(steps[head.step]||head.step||'—'));
 $('lv-meta').textContent=bits.join(' · ');
 const a=$('lv-age');a.className='age '+ageCls;a.textContent=age==null?'no events yet':'last event '+dur(Math.max(0,age))+' ago';
 $('lv-wait').hidden=!head.waiting;$('lv-wait').textContent=head.waiting?'Waiting for '+head.waiting:'';
}
function connectLive(){
 $('live').hidden=false;
 const es=new EventSource('live');
 es.onopen=()=>{contact=true};
 es.onerror=()=>{if(contact)lostAt=Date.now();contact=false;renderHead()};
 es.addEventListener('reset',()=>{$('activity').replaceChildren();shown=0;$('lv-count').textContent=''});
 es.addEventListener('head',e=>{head=JSON.parse(e.data);skew=head.now-Date.now()/1000;contact=true;renderHead()});
 es.addEventListener('lines',e=>addLines(JSON.parse(e.data)));
 setInterval(renderHead,1000);
}
try{const s=JSON.parse(localStorage.getItem('pw-ap-v2'));if(valid(s))snap=s}catch{}
try{const r=await fetch('status.json',{cache:'no-store'});local=r.ok&&valid(await r.json())}catch{local=false}
if(local){connectLive();$('foot').textContent='Local page (this Mac only): live activity streams as it happens; the task list re-reads every 10 s. Control is on Telegram.'}
render();refresh();
setInterval(()=>{if(!document.hidden){render();refresh()}},5000);
document.addEventListener('visibilitychange',()=>{if(!document.hidden){render();refresh()}});
