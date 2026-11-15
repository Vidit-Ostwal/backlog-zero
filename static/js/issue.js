/* The issue page: the live session feed, the case file, the analysis view. */
/* ----- live session feed ----- */
const KI={step:"dot",note:"comment",run:"term",read:"file",search:"search",write:"edit",result:"check",error:"alert",tool:"dot"};
const fm=s=>`${Math.floor(s/60)}:${String(Math.round(s%60)).padStart(2,"0")}`;
const evRow=e=>`<li class="fe ${e.kind}"><span class="fi">${ic(KI[e.kind]||"dot",14)}</span><span class="ft">${esc(e.text)}</span><span class="tm">${fm(e.t)}</span></li>`;
// The feed as phases: each "step" is a heading, and what Claude did in it (reads, searches, commands, notes) sits indented below.
// The newest phase is open while the session runs; older ones fold to a count. A hand-toggled phase stays as you left it.
function feedHTML(events,key,live,run){
  const groups=[];let g=null;
  events.forEach(e=>{if(e.kind==="step"||!g){g={head:e.kind==="step"?e:null,items:[]};groups.push(g)}if(e.kind!=="step")g.items.push(e)});
  if(!groups.length)return"";
  return groups.map((x,i)=>{
    const last=i===groups.length-1,spin=live&&run&&last,id=key+":"+(x.head?x.head.i:"0"),h=x.head;
    const icon=spin?'<span class="spin"></span>':ic(h?"check":"dot",14),text=h?esc(h.text):"Starting",tm=h?`<span class="tm">${fm(h.t)}</span>`:"<span></span>";
    if(!x.items.length)return `<li class="fg"><div class="fe step ${spin?"now":""}"><span class="fi">${icon}</span><span class="ft">${text}</span><span class="gc"></span>${tm}</div></li>`;
    const open=S.fopen[id]??(live&&last);
    return `<li class="fg"><details ${open?"open":""} ontoggle="S.fopen['${esc(id)}']=this.open"><summary class="fe step ${spin?"now":""}"><span class="fi">${icon}</span><span class="ft">${text}</span><span class="gc">${x.items.length} action${x.items.length===1?"":"s"}</span>${tm}</summary><ol class="fkids">${x.items.map(evRow).join("")}</ol></details></li>`}).join("");
}
function liveEl(kk){const m=kk.match(/__(issue|pr)(\d+)(__chat)?$/);if(m[3])return $("#chat-live-"+m[1]+m[2]);return m[1]==="issue"?$("#live"):$("#live-pr"+m[2])}
async function pollLive(kk){
  const L=S.live[kk]||(S.live[kk]={events:[],last:0});
  try{const d=await api(`/api/job?key=${encodeURIComponent(kk)}&since=${L.last}`);
    if(d.status){L.phase=d.phase;L.started=d.started;d.events.forEach(e=>{L.events.push(e);L.last=Math.max(L.last,e.i)});if(L.events.length>600)L.events.splice(0,100)}}catch{}
  drawLive(kk);
}
function livePoll(){const it=S.items[S.sel];if(!it)return;
  if(busy("issue",it.number))pollLive(jk("issue",it.number));
  if(chatBusy("issue",it.number))pollLive(jk("issue",it.number)+"__chat");
  it.related.forEach(p=>{if(busy("pr",p.number))pollLive(jk("pr",p.number));if(chatBusy("pr",p.number))pollLive(jk("pr",p.number)+"__chat")})}
function watch(it){[["issue",it.number],...it.related.map(p=>["pr",p.number])].forEach(([k,n])=>{const kk=jk(k,n),j=S.jobs[kk];if(j&&j.status!=="done"&&!S.live[kk])pollLive(kk)})}
function drawLive(kk){
  const el=liveEl(kk);if(!el)return;
  const L=S.live[kk]||{events:[]},j=S.jobs[kk]||{},run=["queued","running"].includes(j.status);
  const t0=L.started||j.started,sec=t0?Math.max(0,Date.now()/1000-t0):0;
  const acts=L.events.filter(e=>["run","read","search","write"].includes(e.kind)).length;
  const old=el.querySelector(".feed"),stick=!old||old.scrollHeight-old.scrollTop-old.clientHeight<40;
  el.innerHTML=`<div class="live ${run?"":"failed"}"><div class="lv-h">${run?'<span class="spin"></span>':ic("alert")}<b>${esc(run?(L.phase||j.phase||"Working"):"Session stopped")}</b><span class="sp"></span>${run?`<span>${fm(sec)} elapsed</span>`:""}<span>${acts} actions</span></div>
   <ol class="feed">${feedHTML(L.events.slice(-120),kk,true,run)||'<li class="fe"><span class="fi">'+ic("dot",14)+'</span><span class="ft mut">Waiting for the first step</span><span></span></li>'}</ol></div>`;
  const f=el.querySelector(".feed");if(f&&stick)f.scrollTop=f.scrollHeight;
}

function renderDetail(){
  const box=$("#detail"),it=S.items[S.sel];
  if(!it){box.innerHTML=`<div class="ph"><b>Select an issue</b>Its case file and related pull requests open here.</div>`;return}
  const ts=S.viewTs[it.number],kk=jk("issue",it.number),r=S.reports["issue"+it.number+(ts?"@"+ts:"")]||{},R=r.report,b=busy("issue",it.number),j=S.jobs[kk];
  const showLive=b||j?.status==="error";
  let h=`<div class="dwrap"><div class="dhead"><div class="dtop">
    <button class="btn sm back" id="back">Back to list</button>
    <h2>${esc(it.title)}</h2>
    <div class="meta"><span>#${it.number}${it.state==="CLOSED"?' <span class="bdg mute">Closed</span>':""}</span><span>Opened by ${esc(it.author)}</span><span>${ic("clock",14)}Updated ${ago(it.updatedAt)} ago</span><span>${ic("comment",14)}${it.comments} comments</span><a href="${esc(it.url)}" target="_blank" rel="noopener">${ic("ext",14)}Open on GitHub</a></div>
    ${it.labels.length?`<div class="labels">${it.labels.map(l=>`<span class="chip">${esc(l)}</span>`).join("")}</div>`:""}</div>
    <div class="bar"><button class="btn primary" id="go" ${b?"disabled":""}>${b?'<span class="spin"></span>'+(j.status==="queued"?"Queued":"Analyzing"):ic("play",14)+(R?"Analyze again":"Analyze with Claude")}</button>${R?`<button class="btn" id="cp">${ic("copy",14)}Copy as markdown</button>`:""}${planOf()[it.number]?"":`${abtn(`issue:${it.number}:aside`,"Set aside",'id="plan"',"","Hide it from your list and keep it in Planned for later. Nothing changes on GitHub.")}`}${R&&r.meta?.session_id?`<button class="btn" id="resume" title="Open this Claude session in a new Terminal window">${ic("term",14)}Continue this chat</button>`:""}</div>
    ${planOf()[it.number]?`<div class="oldban soft"><span><b>${esc(PLAN_TAG[planOf()[it.number].tag])}.</b> Set aside on ${esc(planOf()[it.number].ts)}${planOf()[it.number].note?`: ${esc(planOf()[it.number].note)}`:"."}</span><button class="btn sm" id="plan">Move back to issues</button></div>`:""}
    ${ts?`<div class="oldban">Viewing the analysis from ${esc(r.meta?.analyzed_at||"an earlier run")}. <button class="btn sm" id="latest">Back to latest</button></div>`:""}
    ${j?.status==="error"?`<div class="err">${esc(j.error)}</div>`:""}
    ${stepper(it,R)}</div>
    ${showLive?'<div id="live"></div>':""}
    <div class="tabs" role="tablist"><button class="tab" role="tab" data-t="analysis" aria-selected="${S.tab==="analysis"}">Analysis</button>
    <button class="tab" role="tab" data-t="chat" aria-selected="${S.tab==="chat"}">Chat${chatBusy("issue",it.number)?'<span class="spin" style="margin-left:6px"></span>':(()=>{const c=((S.chat["issue"+it.number]||{}).messages||[]).filter(m=>m.role==="user"&&(!m.sid||m.sid===r.meta?.session_id)).length;return c?`<span class="ct">${c}</span>`:""})()}</button>
    <button class="tab" role="tab" data-t="prs" aria-selected="${S.tab==="prs"}">Related PRs<span class="ct">${it.related.length}</span></button></div>`;
  h+=S.tab==="analysis"?staleHTML(it,r)+analysisHTML(it,R,r,b):S.tab==="chat"?(R&&r.meta?.session_id?chatHTML("issue",it.number,R,r.meta,true):`<div class="panel"><div class="ph"><b>Chat is not available yet</b>Analyze the issue first. The chat continues that same Claude session.</div></div>`):prsHTML(it);
  box.innerHTML=h+"</div>";
  $("#go")?.addEventListener("click",()=>analyze("issue",it.number));
  $("#plan")?.addEventListener("click",()=>setAside(it));
  $("#cp")?.addEventListener("click",()=>navigator.clipboard.writeText(md(it,R)).then(()=>toast("Copied")));
  $("#closeIssue")?.addEventListener("click",()=>closeIssue(it,R));
  $("#reanalyze")?.addEventListener("click",()=>analyze("issue",it.number));
  $$("[data-wf]").forEach(t=>t.onclick=()=>approveWorkflows(+t.dataset.wf));
  $$("[data-rv]").forEach(t=>t.onclick=()=>postReview(+t.dataset.p,t.dataset.rv));
  $("#resume")?.addEventListener("click",()=>resumeChat("issue",it.number,ts));
  $("#latest")?.addEventListener("click",()=>{delete S.viewTs[it.number];renderDetail()});
  $$("[data-view]").forEach(t=>t.onclick=()=>viewPast(it.number,t.dataset.view));
  $$("[data-rc]").forEach(t=>t.onclick=()=>resumeChat("pr",+t.dataset.rc));
  $("#cpt")?.addEventListener("click",()=>navigator.clipboard.writeText(R.failing_test.code).then(()=>toast("Test copied")));
  $("#cpr")?.addEventListener("click",()=>navigator.clipboard.writeText(R.reply_draft).then(()=>toast("Reply copied")));
  $("#back")?.addEventListener("click",()=>box.classList.remove("open"));
  $$("[data-t]").forEach(t=>t.onclick=()=>{S.tab=t.dataset.t;if(S.tab==="prs")S.prView=null;renderDetail()});
  $$(".ch-body").forEach(c=>c.scrollTop=c.scrollHeight);
  $$("[data-pr]").forEach(t=>t.onclick=()=>analyze("pr",+t.dataset.pr,t.dataset.same?it.number:null));
  $$("details[data-k]").forEach(d=>d.addEventListener("toggle",()=>{S.open[d.dataset.k]=d.open}));
  if(showLive)drawLive(kk);
  it.related.forEach(p=>{const k2=jk("pr",p.number);if(S.live[k2]&&(busy("pr",p.number)||S.jobs[k2]?.status==="error"))drawLive(k2)});
}
function costHTML(m){
  const t=m.tokens||{},tin=(t.input||0)+(t.cache_creation||0)+(t.cache_read||0);
  const sess=m.mode==="resume"?`Continued the issue's session${m.parent_issue?` (#${m.parent_issue})`:""}`:"New session";
  return `<div class="cost"><div><b>${money(m.cost_usd)}</b><small>Cost of this run</small></div><div><b>${tk(tin)}</b><small>Tokens in, ${tk(t.cache_read||0)} from cache</small></div><div><b>${tk(t.output)}</b><small>Tokens out</small></div><div><b>${fm(m.duration_s||0)}</b><small>${m.turns||0} turns</small></div></div>
  <div class="foot">${esc(m.analyzed_at||"")}. ${sess}${m.session_id?`, session ${esc(m.session_id.slice(0,8))}`:""}.</div>`}
function histHTML(it,r){
  const hs=S.hist["issue"+it.number]||[];if(hs.length<2)return "";const cur=S.viewTs[it.number];
  return det("hist",`Past analyses (${hs.length})`,hs.map((x,i)=>`<div class="hrow"><span>${esc(x.analyzed_at||x.ts)}</span>${x.verdict?`<span class="vchip ${x.verdict}">${VT[x.verdict]}</span>`:""}<span class="mut">${x.mode==="resume"?"Continued session":"New session"}, ${money(x.cost)}</span><span class="sp"></span>${(cur?cur===x.ts:i===0)?'<span class="mut">Showing</span>':`<button class="btn sm" data-view="${x.ts}">View</button>`}</div>`).join(""),false)}
const det=(k,title,body,def)=>`<details class="panel" data-k="${k}" ${(S.open[k]??def)?"open":""}><summary>${title}</summary><div class="pb">${body}</div></details>`;
function analysisHTML(it,R,r,b){
  if(!R)return `<div class="panel"><div class="ph"><b>${b?"Claude is working on this issue":"Not analyzed yet"}</b>${b?"Follow along in the live panel above.":"Run an analysis to reproduce the bug, find the root cause, and check whether the related PRs really fix it."}</div></div>`;
  if(!R.tldr)return legacyHTML(it,R,r);
  const m=r.meta,rp=R.related_prs||[],ft=R.failing_test||{},lg=r.log||[];
  const badges=[TYPE[R.type]&&bdg(TYPE[R.type],"mute"),R.relevance&&REL[R.relevance.verdict]&&R.relevance.verdict!=="unclear"?bdg(REL[R.relevance.verdict],"bad"):"",SEV[R.severity]&&bdg(SEV[R.severity][0]+" severity",SEV[R.severity][1]),
    ({yes:bdg("Reproduced","ok"),no:bdg("Not reproduced","bad"),unable:bdg("Could not reproduce","warn")})[R.reproduced],
    SIZE[R.fix_size]&&bdg(...SIZE[R.fix_size]),PRI[R.priority]&&bdg(PRI[R.priority][0]+" priority",PRI[R.priority][1]),
    R.good_first_issue&&bdg("Good first issue","human"),
    (()=>{const b=bestGate(it.related);return b?(b.gate.passes?bdg(`PR #${b.number} changes ${pm(b.gate)}, under the ${b.gate.limit}-line gate`,"ok"):bdg(`Smallest open PR changes ${pm(b.gate)}, over the ${b.gate.limit}-line gate`,"bad")):""})(),
    R.gate_downgraded?bdg("Held back by the size gate","warn"):"",
    R.already_fixed==="yes"?bdg("Already fixed on main","warn"):R.already_fixed==="maybe"?bdg("May be fixed on main","warn"):"",
    (R.duplicate_of||[]).length?bdg("Duplicate of "+R.duplicate_of.map(n=>"#"+n).join(", "),"warn"):""].filter(Boolean).join("");
  const facts=[["Impact",R.impact],["Workaround",R.workaround||"None known"],["Where",[R.area,R.versions&&R.versions!=="unknown"?"versions "+R.versions:""].filter(Boolean).join(", ")],
    ["Demand",`${it.comments} comments, ${it.reactions||0} reactions`],["Owner",R.owner]].filter(f=>f[1]);
  const next=R.next_steps||[],hasCloseChip=next.some(x=>x.kind==="close");
  const closeBtn=!hasCloseChip&&(R.verdict==="close"||(R.close_reason&&R.close_reason!=="none"))?`${abtn(`issue:${it.number}:close`,"Close issue on GitHub",'id="closeIssue"',"primary")}`:"";
  const relNote=R.relevance&&REL[R.relevance.verdict]&&R.relevance.verdict!=="unclear"?`<p style="margin-top:6px"><b>${REL[R.relevance.verdict]}.</b> ${esc(R.relevance.note)}</p>`:"";
  return `<div class="vban ${R.verdict}"><span class="bi">${ic(VI[R.verdict],16)}</span><div style="flex:1;min-width:0"><b>${VT[R.verdict]}</b><p>${mdLite(R.verdict_reason)}</p><p style="color:var(--ink2);margin-top:4px;font-size:13px">Confidence ${esc(R.confidence)}. A person still decides.</p>${relNote}
    ${closeBtn||next.length?`<div class="vact">${closeBtn}${nextChips("issue",it.number,R)}</div>`:""}</div></div>
  ${labelsHTML("issue",it.number,R,it.labels)}
  <div class="card"><p class="tldr">${mdLite(R.tldr)}</p><div class="badges">${badges}</div><dl class="facts">${facts.map(f=>`<dt>${f[0]}</dt><dd>${mdLite(f[1])}</dd>`).join("")}</dl></div>
  ${det("fix","Root cause and fix",`<p>${mdLite(R.root_cause)}</p>${R.fix_locations.length?`<ul class="locs">${R.fix_locations.map(x=>`<li><code>${esc(x)}</code></li>`).join("")}</ul>`:""}<p>${mdLite(R.approach)}</p>`,true)}
  ${det("test","Reproduction and failing test",`<p>${mdLite(R.repro_details)}</p>${ft.code?`<div class="codebar"><span>${esc(ft.path||"Suggested test")}</span><button class="btn sm" id="cpt">${ic("copy",14)}Copy test</button></div><pre><code>${esc(ft.code)}</code></pre>`:`<p class="mut" style="margin-top:6px">No failing test yet. <button class="btn sm" data-sugg="issue:${it.number}" data-text="${esc(NOTEST_MSG)}">Ask Claude to try</button></p>`}`,true)}
  ${rp.length?det("prs",`Do the related PRs fix it? (${rp.length})`,rp.map(x=>`<p style="margin:0 0 8px"><b>#${x.number}</b> ${mdLite(x.assessment)}${(()=>{const v=S.reports["pr"+x.number]?.report?.verdict;return v?` <span class="vchip ${v}">PR review: ${VT[v]}</span>`:""})()}</p>`).join(""),true):""}
  ${R.risks.length?det("risks",`Risks (${R.risks.length})`,`<ul>${R.risks.map(x=>`<li>${esc(x)}</li>`).join("")}</ul>`,false):""}
  ${R.reply_draft?det("reply","Draft reply to the reporter",`<p>${esc(R.reply_draft)}</p><div style="margin-top:10px"><button class="btn sm" id="cpr">${ic("copy",14)}Copy reply</button></div>`,false):""}
  ${lg.length?det("log",`Session log (${lg.length} steps)`,`<ol class="feed" style="margin:-12px -16px;border-radius:0 0 12px 12px">${feedHTML(lg,"log"+it.number,false,false)}</ol>`,false):""}
  ${histHTML(it,r)}${costHTML(m)}`;
}
function legacyHTML(it,R,r){
  const m=r.meta,vc=R.verdict,rp=R.related_prs||[];
  return `<div class="vban ${vc}"><span class="bi">${ic(VI[vc],16)}</span><div><b>${VT[vc]}</b><p>${esc(R.verdict_reason)}</p><p style="color:var(--ink2);margin-top:4px;font-size:13px">Confidence ${esc(R.confidence)}. A person still decides.</p></div></div>
  <div class="panel"><h3>Summary</h3><div class="pb"><p>${esc(R.summary)}</p></div></div>
  <div class="panel"><h3>Root cause</h3><div class="pb"><p>${esc(R.root_cause)}</p></div></div>
  <div class="panel"><h3>Reproduction and tests</h3><div class="evid">${ev("Reproduced",R.reproduced)}${ev("Test fails on main",R.tests.fails_on_base)}${ev("Test passes on fix",R.tests.passes_on_branch)}</div>
    <div class="pb"><p>${esc(R.repro_details)}</p>${R.tests.evidence?`<p style="margin-top:8px;color:var(--ink2)">${esc(R.tests.evidence)}</p>`:""}</div></div>
  <div class="panel"><h3>Suggested fix</h3><div class="pb"><p>${esc(R.changes)}</p></div></div>
  ${rp.length?`<div class="panel"><h3>Do the related PRs fix it?</h3>${rp.map(x=>`<div class="pb" style="border-top:1px solid var(--line2)"><b>#${x.number}</b> ${esc(x.assessment)}</div>`).join("")}</div>`:""}
  <div class="panel"><h3>Impact</h3><div class="pb"><p>${esc(R.impact)}</p></div></div>
  <div class="panel"><h3>Risks</h3><div class="pb">${R.risks.length?`<ul>${R.risks.map(x=>`<li>${esc(x)}</li>`).join("")}</ul>`:"<p>None found.</p>"}</div></div>
  <div class="panel"><h3>Best reviewer</h3><div class="pb"><p>${esc(R.route_to)}</p></div></div>
  <div class="foot">Analyzed ${esc(m.analyzed_at)} in ${m.duration_s}s${m.cost_usd!=null?`, cost $${(+m.cost_usd).toFixed(2)}`:""}</div>`;
}
