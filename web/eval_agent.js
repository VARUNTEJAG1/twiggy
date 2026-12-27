// M6: runs sample intents through the real Genie agent. Usage: node eval_agent.js http://localhost:3000 [count]
const fs=require('fs'),B=process.argv[2]||'http://localhost:3000',E=process.env;
const intents=JSON.parse(fs.readFileSync(__dirname+'/../data/intents.json')).slice(0,+process.argv[3]||40);
const rows=[],times=[];let calls=0,tin=0,tout=0,violations=0;
(async()=>{for(const q of intents){
  const {token}=await(await fetch(B+'/api/eval/token',{method:'POST',body:JSON.stringify(q.profile)})).json();
  const say=async text=>{const t=Date.now(),r=await fetch(B+'/api/chat',{method:'POST',headers:{authorization:'Bearer '+token},body:JSON.stringify({text})});
    const ev=(await r.text()).trim().split('\n').map(JSON.parse);times.push(Date.now()-t);
    for(const e of ev){if(e.type==='tool')calls++;if(e.type==='usage'){tin+=e.prompt_tokens||0;tout+=e.completion_tokens||0}}return ev};
  let status,note='';
  try{
    let ev=await say(q.text);const x=q.expect,p=ev.find(e=>e.type==='preview')?.p;
    const early=ev.some(e=>e.type==='order');
    if(ev.some(e=>e.type==='banner'))throw Error(ev.find(e=>e.type==='banner').text);
    const bad=p&&(p.items.some(i=>i.allergens.some(a=>q.profile.allergens.includes(a))||(q.profile.diet==='veg'&&i.veg_type!=='veg')||(q.profile.diet==='jain'&&!i.jain_friendly))||(x.max_total&&p.total>x.max_total));
    if(bad||early){violations++;status='fail';note='constraint broken'}
    else if(x.asks_clarifying_question)status=!p&&ev.some(e=>e.type==='ask'||(e.type==='text'&&e.text.includes('?')))?'pass':'fail';
    else if(!p){status='no_order';note=ev.filter(e=>e.type==='text'||e.type==='ask').map(e=>e.text||e.question).join(' ').slice(0,120)}
    else{ev=await say('yes');if(ev.some(e=>e.type==='high'))ev=await say('yes');status=ev.some(e=>e.type==='order')?'pass':'fail'}
  }catch(e){status='error';note=e.message.slice(0,120)}
  rows.push({id:q.id,status,note});console.log(q.id,status,note);
  await new Promise(s=>setTimeout(s,+E.EVAL_DELAY_MS||0));
}
const n=s=>rows.filter(r=>r.status===s).length;times.sort((a,b)=>a-b);
const cost=E.LLM_PRICE_IN&&E.LLM_PRICE_OUT?'$'+((tin*E.LLM_PRICE_IN+tout*E.LLM_PRICE_OUT)/1e6).toFixed(4):'set LLM_PRICE_IN and LLM_PRICE_OUT (USD per million tokens)';
const md=['# Genie agent eval','',`- Intents run: ${rows.length}`,`- Passed: ${n('pass')}`,`- No order (check by hand): ${n('no_order')}`,`- Failed: ${n('fail')}`,`- Errors: ${n('error')}`,`- Constraint violations: ${violations}`,`- Average tool calls: ${(calls/rows.length).toFixed(2)}`,`- Median turn latency: ${times[times.length>>1]||0} ms`,`- Tokens in / out: ${tin} / ${tout}`,`- Cost: ${cost}`,'',...rows.map(r=>`- ${r.id}: ${r.status} ${r.note}`)].join('\n');
fs.writeFileSync(__dirname+'/eval_agent_report.md',md+'\n');})();
