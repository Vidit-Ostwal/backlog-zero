/* Turning a chat into prompt rules: suggest, check against the current prompts, add. Every step is confirmed here. */
const RT={issue:"Issue prompt",pr:"PR prompt",both:"Both prompts"};
const rkey=(k,n)=>k+n;
const rs=(k,n)=>S.rules[rkey(k,n)]||(S.rules[rkey(k,n)]={});
function sessionUserMsgs(kind,n){const sid=sidOf(kind,n);return((S.chat[kind+n]||{}).messages||[]).filter(m=>m.role==="user"&&(!m.sid||m.sid===sid)).length}
async function loadRules(kind,n){
  const d=await api(`/api/rules-draft?repo=${encodeURIComponent(repo())}&kind=${kind}&number=${n}`).catch(()=>null);if(!d)return;
  const r=rs(kind,n);r.draft=d.draft&&(!d.draft.sid||d.draft.sid===sidOf(kind,n))?d.draft:null;r.running=d.running;
  drawRules(kind,n);if(d.running)setTimeout(()=>loadRules(kind,n),2000);
}
const rbox=(cls,inner)=>`<div class="rbox ${cls||""}">${inner}</div>`;
const rspin=t=>rbox("",`<span class="spin"></span><span>${t}</span>`);
function rulesHTML(kind,n){
  const r=rs(kind,n),d=r.draft,id=kind+":"+n;
  if(r.done)return rbox("done",`<span>${esc(r.done)}</span><span class="sp"></span><button class="btn sm" data-rulesopen="1">See all rules</button>`);
  if(r.running||d?.stage==="suggesting")return rspin("Reading this chat for things the analysis was missing…");
  if(d?.stage==="reviewing")return rspin("A fresh session is checking these against the current prompts…");
  if(d?.stage==="error")return rbox("bad",`<span>${esc(d.error||"That did not work.")}</span><span class="sp"></span><button class="btn sm" data-rules="discard:${id}">Dismiss</button>`);
  if(d?.stage==="suggested"){
    if(!d.candidates.length)return rbox("",`<span>Nothing general to learn from this chat. Everything you asked was specific to this ${kind}.</span><span class="sp"></span><button class="btn sm" data-rules="discard:${id}">Close</button>`);
    return `<div class="rbox col"><b>Rules Claude would add for future runs</b><span class="mut">Edit the wording, untick what you do not want, then have a fresh session check them against the current prompts.</span>
      ${d.candidates.map((c,i)=>`<div class="rcand"><label class="rtick"><input type="checkbox" data-rpick="${i}" checked><span class="sr">Use this rule</span></label>
        <div class="rbody"><textarea rows="2" data-rt="${i}">${esc(c.rule)}</textarea><div class="rmeta"><span class="mut">${esc(c.why)}</span><select data-rg="${i}" aria-label="Where it goes">${Object.entries(RT).map(([v,l])=>`<option value="${v}" ${v===c.target?"selected":""}>${l}</option>`).join("")}</select></div></div></div>`).join("")}
      <div class="vact"><button class="btn primary" data-rules="review:${id}">Check these rules</button><button class="btn" data-rules="discard:${id}">Discard</button></div></div>`;
  }
  if(d?.stage==="reviewed"){
    const res=d.results||[],ok=res.filter(x=>x.verdict!=="skip").length;
    return `<div class="rbox col"><b>The check is done</b><span class="mut">${ok?`${ok} of ${res.length} can be added.`:"None of them should be added."} The check looked for rules that are already covered, that conflict, or that are too specific.</span>
      ${res.map((x,i)=>`<div class="rcand ${x.verdict}"><label class="rtick"><input type="checkbox" data-rpick="${i}" ${x.verdict==="skip"?"disabled":"checked"}><span class="sr">Add this rule</span></label>
        <div class="rbody"><div class="rv2">${bdg(x.verdict==="add"?"New rule":x.verdict==="merge"?"Merge with an existing rule":"Skip",x.verdict==="add"?"ok":x.verdict==="merge"?"warn":"mute")}<span class="mut">${esc(RT[x.target])}</span></div>
          ${x.verdict==="skip"?`<div class="mut" style="text-decoration:line-through">${esc(x.rule)}</div>`:`<textarea rows="2" data-rt="${i}">${esc(x.final_rule)}</textarea>`}
          <div class="mut">${esc(x.reason)}</div>${x.quote?`<div class="rq">Existing: ${esc(x.quote)}</div>`:""}${x.verdict==="merge"&&x.replaces?`<div class="rq">Replaces: ${esc(x.replaces)}</div>`:""}</div></div>`).join("")}
      <div class="vact">${ok?`<button class="btn primary" data-rules="apply:${id}">Add to the prompts</button>`:""}<button class="btn" data-rules="discard:${id}">${ok?"Discard":"Close"}</button></div></div>`;
  }
  const dismissed=S.rulesNo[kind+n+":"+sidOf(kind,n)];
  if(dismissed||chatBusy(kind,n)||!sessionUserMsgs(kind,n))return"";
  return rbox("",`<span>Did you have to ask for something the analysis should have covered? Turn it into a rule for future runs.</span><span class="sp"></span><button class="btn sm primary" data-rules="suggest:${id}">Suggest a rule</button><button class="btn sm" data-rules="dismiss:${id}">Not now</button>`);
}
function drawRules(kind,n){const el=$("#rules-"+kind+n);if(el)el.innerHTML=rulesHTML(kind,n)}
async function rulesAction(act,kind,n){
  const r=rs(kind,n),box=$("#rules-"+kind+n),base={repo:repo(),kind,number:n};
  const picked=()=>[...box.querySelectorAll("[data-rpick]")].filter(c=>c.checked).map(c=>+c.dataset.rpick);
  const text=i=>box.querySelector(`[data-rt="${i}"]`)?.value||"",tgt=i=>box.querySelector(`[data-rg="${i}"]`)?.value;
  try{
    if(act==="dismiss"){S.rulesNo[kind+n+":"+sidOf(kind,n)]=true;drawRules(kind,n);return}
    if(act==="suggest"){await post("/api/rules/suggest",{...base,ts:(kind==="issue"?S.viewTs[n]:"")||""});r.running=true;r.draft={stage:"suggesting"};drawRules(kind,n);loadRules(kind,n)}
    else if(act==="review"){
      const items=picked().map(i=>({rule:text(i),target:tgt(i)||r.draft.candidates[i].target}));
      if(!items.length){toast("Tick at least one rule first.",{kind:"error"});return}
      await post("/api/rules/review",{...base,items});r.running=true;r.draft={...r.draft,stage:"reviewing"};drawRules(kind,n);loadRules(kind,n)}
    else if(act==="apply"){
      const res=r.draft.results,items=picked().map(i=>({target:res[i].target,rule:text(i),replaces:res[i].replaces}));
      if(!items.length){toast("Tick at least one rule first.",{kind:"error"});return}
      const d=await post("/api/rules/apply",{...base,items});r.draft=null;r.running=false;S.ruleList=d.rules;
      r.done=d.changed?`Added ${d.changed} rule${d.changed===1?"":"s"}. They apply from the next run.`:"Those rules were already there.";drawRules(kind,n);drawRulesSide();toast(r.done,{kind:"ok"})}
    else if(act==="discard"){
      if(r.draft&&["suggested","reviewed"].includes(r.draft.stage)&&(r.draft.candidates?.length||r.draft.results?.length)){
        const c=await actionModal({title:"Discard these rules",noText:true,confirm:"Discard rules",danger:true,intro:`This throws away the suggested rules and your edits to them. Nothing has been added to the prompts, and nothing changes on GitHub. This can't be undone from here.`});
        if(!c)return}
      await post("/api/rules/discard",base);r.draft=null;r.running=false;r.done="";drawRules(kind,n);toast("Rules discarded",{kind:"ok"})}
  }catch(e){toast(`Nothing was changed: ${e.message}`,{kind:"error"})}
}
/* ----- all rules, in the sidebar and a list to remove from ----- */
async function loadRuleList(){S.ruleList=await api("/api/rules").catch(()=>S.ruleList);drawRulesSide()}
function drawRulesSide(){
  const l=S.ruleList||{issue:[],pr:[]},n=l.issue.length+l.pr.length,el=$("#rlTxt");if(!el)return;
  el.textContent=n?`Prompt rules (${n})`:"Prompt rules";
}
function openRules(){
  const l=S.ruleList||{issue:[],pr:[]},sec=(t,title)=>`<h4 style="margin:14px 0 6px">${title}</h4>${l[t].length?l[t].map((x,i)=>`<div class="rrow"><span>${esc(x)}</span><button class="btn sm" data-rulesrm="${t}:${i}">Remove</button></div>`).join(""):'<div class="mut">None</div>'}`;
  $("#rbody").innerHTML=`<h3>Prompt rules<button class="btn sm" id="rclose">Close</button></h3><p class="mut" style="margin:0">Added from chats, and placed in the prompts before every run. The prompt files themselves are never edited. They are kept in <code>rules_issue.md</code> and <code>rules_pr.md</code>.</p>${sec("issue","Issue prompt")}${sec("pr","PR prompt")}`;
  $("#rmod").classList.add("on");$("#rclose").onclick=()=>$("#rmod").classList.remove("on");
}
/* Removing a rule asks first, then says it is done. */
async function removeRule(t,i){
  const rule=(S.ruleList||{})[t]?.[i];if(rule==null)return;
  const r=await actionModal({title:"Remove this rule",noText:true,confirm:"Remove rule",danger:true,
    intro:`This removes the rule from the ${t==="pr"?"PR":"issue"} prompt, for every run from now on. It only changes the rules file on this machine, not GitHub. This can't be undone from here.\n\n\u201c${rule.length>240?rule.slice(0,240)+"\u2026":rule}\u201d`});
  if(!r)return;
  try{const l=await post("/api/rules/remove",{target:t,index:i});S.ruleList=l;drawRulesSide();openRules();toast("Rule removed",{kind:"ok"})}
  catch(e){toast(`Nothing was removed: ${e.message}`,{kind:"error"})}
}
$("#rbody").addEventListener("click",e=>{const b=e.target.closest("[data-rulesrm]");if(!b)return;e.stopPropagation();const a=b.dataset.rulesrm.split(":");removeRule(a[0],+a[1])});
