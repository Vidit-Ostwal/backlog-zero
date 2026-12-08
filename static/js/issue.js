/* The issue page: the live session feed, the analysis view. */
/* ----- live session feed ----- */
const KI={step:"dot",note:"comment",run:"term",read:"file",search:"search",write:"edit",result:"check",error:"alert",tool:"dot"};
const WAIT1="Waiting for the first step";   // one text for a session that has not reported a step yet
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
    const icon=spin?'<span class="spin"></span>':ic(h?"check":"dot",14),text=h?esc(h.text):WAIT1,tm=h?`<span class="tm">${fm(h.t)}</span>`:"<span></span>";
    if(!x.items.length)return `<li class="fg"><div class="fe step ${spin?"now":""}"><span class="fi">${icon}</span><span class="ft">${text}</span><span class="gc"></span>${tm}</div></li>`;
    const open=S.fopen[id]??(live&&last);
    return `<li class="fg"><details ${open?"open":""} ontoggle="S.fopen['${esc(id)}']=this.open"><summary class="fe step ${spin?"now":""}"><span class="fi">${icon}</span><span class="ft">${text}</span><span class="gc">${x.items.length} action${x.items.length===1?"":"s"}</span>${tm}</summary><ol class="fkids">${x.items.map(evRow).join("")}</ol></details></li>`}).join("");
}
function liveEl(kk){const m=kk.match(/__(issue|pr)(\d+)(__chat)?$/);if(m[3])return $("#chat-live-"+m[1]+m[2]);return m[1]==="issue"?$("#live"):$("#live-pr"+m[2])}
async function pollLive(kk){
  const L=S.live[kk]||(S.live[kk]={events:[],last:0});
  try{const d=await api(`/api/job?key=${encodeURIComponent(kk)}&since=${L.last}`);
    if(d.status){L.phase=d.phase;L.started=d.started;d.events.forEach(e=>{L.events.push(e);L.last=Math.max(L.last,e.i);L.stage=Math.max(L.stage||0,stageOf(e))});if(L.events.length>600)L.events.splice(0,100)}}catch{}
  drawLive(kk);
}
function livePoll(){const it=S.items[S.sel];if(!it)return;
  if(busy("issue",it.number))pollLive(jk("issue",it.number));
  if(chatBusy("issue",it.number))pollLive(jk("issue",it.number)+"__chat");
  it.related.forEach(p=>{if(busy("pr",p.number))pollLive(jk("pr",p.number));if(chatBusy("pr",p.number))pollLive(jk("pr",p.number)+"__chat")})}
function watch(it){[["issue",it.number],...it.related.map(p=>["pr",p.number])].forEach(([k,n])=>{const kk=jk(k,n),j=S.jobs[kk];if(j&&j.status!=="done"&&!S.live[kk])pollLive(kk)})}
// The session as one line of stages (a dot each) instead of the full log, which stays one click away.
const STAGES=["Session started","Collecting","Analyzing","Writing the report","Report ready"];
function stageOf(e){
  if(e.kind!=="step")return 2;                                                   // reads, searches, commands: Claude is working
  const t=e.text;
  if(/^Report (ready|updated)/.test(t))return 4;
  if(/^Writing the report|did not match the format/.test(t))return 3;
  if(/^(Asking the open session|Continuing the issue|Starting a new Claude|Asking Claude to update)/.test(t))return 2;
  if(/^Session started/.test(t))return 0;
  return 1;                                                                      // cloning, rebasing, gate, feedback, related items
}
const stageNames=kind=>{const n=STAGES.slice();if(kind==="pr")n[2]="Reviewing";return n};
const stageCur=L=>Math.min(L.stage||0,STAGES.length-1);
const stageCls=(i,cur,run)=>i<cur||(!run&&i<=cur&&cur===4)?"done":i===cur?(run?"now":"fail"):"";
function stepperHTML(L,run,kind){
  const cur=stageCur(L);
  return `<ol class="stp" aria-label="Progress">${stageNames(kind).map((n,i)=>`<li class="stg ${stageCls(i,cur,run)}"${i===cur?' aria-current="step"':""}><i></i><span>${n}</span></li>`).join("")}</ol>`;
}
// The collapsed view: one bar per stage, the current stage and the time. The stepper and log open below it.
function barsHTML(L,run,kind,sec){
  const cur=stageCur(L),names=stageNames(kind);
  return `<span class="wk-bars" role="progressbar" aria-valuemin="0" aria-valuemax="${names.length}" aria-valuenow="${cur+1}" aria-valuetext="${esc(names[cur])}">${names.map((n,i)=>`<i class="${stageCls(i,cur,run)}" title="${esc(n)}"></i>`).join("")}</span>
    <span class="wk-lbl">${run?esc(names[cur]):"Stopped"}</span>${run?`<span class="wk-tm">${fm(sec)}</span>`:""}`;
}
function drawLive(kk){
  const el=liveEl(kk);if(!el)return;
  const L=S.live[kk]||{events:[]},j=S.jobs[kk]||{},run=["queued","running"].includes(j.status);
  const chat=/__chat$/.test(kk),upd=S.upd&&S.upd[kk]&&!L.events.length;if(!run&&S.upd)delete S.upd[kk];
  const t0=L.started||j.started,sec=t0?Math.max(0,Date.now()/1000-t0):0;
  const acts=L.events.filter(e=>["run","read","search","write"].includes(e.kind)).length;
  const old=el.querySelector(".feed"),stick=!old||old.scrollHeight-old.scrollTop-old.clientHeight<40;
  const feed=`<ol class="feed">${feedHTML(L.events.slice(-120),kk,true,run)||'<li class="fe"><span class="fi">'+ic("dot",14)+'</span><span class="ft mut">'+(upd?"Updating the report\u2026":WAIT1)+'</span><span></span></li>'}</ol>`;
  const head=`<div class="lv-h">${run?'<span class="spin"></span>':ic("alert")}<b>${esc(run?(upd?"Updating the report\u2026":L.phase||j.phase||(chat?"Replying\u2026":"Working\u2026")):"Session stopped")}</b><span class="sp"></span>${run?`<span>${fm(sec)} elapsed</span>`:""}<span>${acts} actions</span></div>`;
  if(chat){   // a bubble in the conversation: what Claude is doing now, the steps one click away
    const body=el.closest(".ch-body"),near=!body||body.scrollHeight-body.scrollTop-body.clientHeight<80,id=kk+":steps",last=L.events[L.events.length-1];
    el.innerHTML=`<div class="msg bot working"><div class="who"><span class="av">C</span><b>${run?"Claude is working":"Claude stopped"}</b><span class="mt">${run?fm(sec):""}</span></div>
      <div class="wk-line">${run?'<span class="typing"><i></i><i></i><i></i></span>':ic("alert",14)}<span>${esc(last?last.text:upd?"Updating the report":L.phase||j.phase||"Reading your message")}</span></div>
      ${acts?`<details class="lvlog" ${S.fopen[id]?"open":""} ontoggle="S.fopen['${esc(id)}']=this.open"><summary>${acts} step${acts===1?"":"s"} so far</summary>${feed}</details>`:""}</div>`;
    if(body&&near)body.scrollTop=body.scrollHeight}
  else{const id=kk+":log",open=S.fopen[id]??!run,m=kk.match(/__(issue|pr)(\d+)$/)||[],kind=m[1],num=m[2];
    const last=L.events[L.events.length-1],now=last?`<div class="wk-now k-${last.kind}"><span class="fi">${ic(KI[last.kind]||"dot",14)}</span><span class="ft">${esc(last.text)}</span></div>`:"";
    const what=upd?"Updating the report":kind==="pr"?"Reviewing PR":"Analyzing issue",sub=run?(L.phase||j.phase||"Working"):(j.error||"The session stopped before the report was ready");
    const wid=kk+":wk",wopen=!!S.fopen[wid];    // closed by default, for issues and PRs alike
    el.innerHTML=`<div class="live work ${run?"":"failed"}"><details class="wkd" ${wopen?"open":""} ontoggle="S.fopen['${esc(wid)}']=this.open">
      <summary class="wk-sum" title="Show the stages and the session log">${barsHTML(L,run,kind,sec)}</summary><div class="wk-h"><div class="wk-t"><b>${run?`${what} #${num}`:"Session stopped"}</b><span class="wk-s">${run?'<i class="wk-dot"></i>':""}${esc(sub)}</span></div>
      <div class="wk-m">${run?`<b class="wk-time">${fm(sec)}</b>`:""}<span>${acts} action${acts===1?"":"s"}</span></div></div>
      ${stepperHTML(L,run,kind)}${run?now:""}
      <details class="lvlog" ${open?"open":""} ontoggle="S.fopen['${esc(id)}']=this.open"><summary>Session log</summary>${feed}</details></details></div>`}
  const f=el.querySelector(".feed");if(f&&stick)f.scrollTop=f.scrollHeight;
}

function renderDetail(){
  const box=$("#detail"),it=S.items[S.sel];
  // A redraw of the same view (a click on a decision option, a finished job) keeps both scroll positions where they were.
  const vk=`${S.sel}:${S.tab}:${S.prView}`,same=renderDetail.vk===vk,y0=box.scrollTop,y1=$("#detail .dpr")?.scrollTop||0;
  renderDetail.vk=vk;
  if(!it){box.innerHTML=`<div class="ph"><b>Select an issue</b>Its analysis and related PRs open here.</div>`;return}
  const ts=S.viewTs[it.number],kk=jk("issue",it.number),r=S.reports["issue"+it.number+(ts?"@"+ts:"")]||{},R=r.report,b=busy("issue",it.number),j=S.jobs[kk];
  const showLive=b||j?.status==="error";
  const split=innerWidth>=1100&&it.related.length>0;   // wide screen with PRs: issue left, PR right
  if(split&&S.tab==="prs")S.tab="analysis";
  let h=`<div class="dwrap${split?" split":""}"><div class="dcol"><div class="dhead"><div class="dtop">
    <a class="ghico" href="${esc(it.url)}" target="_blank" rel="noopener" title="Open issue #${it.number} on GitHub" aria-label="Open issue #${it.number} on GitHub">${ic("ext",16)}</a><h2>${esc(it.title)}</h2>
    <div class="meta">${it.state==="CLOSED"?'<span class="bdg mute">Closed</span>':""}<span>Opened by ${esc(it.author)}</span><span id="sessChip">${sessChip(r.meta?.session_id)}</span></div>
    ${it.labels.length?`<div class="labels">${it.labels.map(l=>`<span class="chip">${esc(l)}</span>`).join("")}</div>`:""}</div>
    <div class="bar"><button class="btn${R?"":" primary"}" id="go" ${b?`disabled title="Claude is already ${j.status==="queued"?"queued to analyze":"analyzing"} this issue."`:""}>${b?'<span class="spin"></span>'+(j.status==="queued"?"Queued":"Analyzing"):ic("play",14)+(R?"Analyze again":"Analyze with Claude")}</button>${planOf()[it.number]?"":`${abtn(`issue:${it.number}:aside`,"Set aside",'id="plan"',"","Moves it to Planned for later. Nothing changes on GitHub.")}`}${S.auto&&S.auto.what==="issue"&&S.auto.n===it.number&&!R&&!b?`<span class="autorun" id="autoRun">${autoLabel()}</span>`:""}${R?`<details class="more" id="more"><summary class="btn" aria-label="More actions" title="More actions">\u22ef</summary><div class="menu"><button id="cp">${ic("copy",14)}Copy as markdown</button>${r.meta?.session_id?`<button id="resume" title="Open this Claude session in a new Terminal window">${ic("term",14)}Open in Terminal</button>`:""}</div></details>`:""}</div>
    ${planOf()[it.number]?`<div class="oldban soft"><span><b>${esc(PLAN_TAG[planOf()[it.number].tag])}.</b> Set aside on ${esc(planOf()[it.number].ts)}${planOf()[it.number].note?`: ${esc(planOf()[it.number].note)}`:"."}</span><button class="btn sm" id="plan" title="Puts it back in your issue list">Move back to issues</button></div>`:""}
    ${ts?`<div class="oldban">Viewing the analysis from ${esc(r.meta?.analyzed_at||"an earlier run")}. <button class="btn sm" id="latest">Back to latest</button></div>`:""}
    ${j?.status==="error"?`<div class="err retry"><span>${esc(j.error)}</span><button class="btn sm" data-retry="issue:${it.number}">Retry</button></div>`:""}
    </div>
    ${showLive?'<div id="live"></div>':""}
    <div class="tabs" role="tablist"><button class="tab" role="tab" data-t="analysis" aria-selected="${S.tab==="analysis"}">Analysis</button>
    ${split?"":`<button class="tab" role="tab" data-t="prs" aria-selected="${S.tab==="prs"}">Related PRs<span class="ct">${it.related.length}</span></button>`}</div>`;
  h+=S.tab==="analysis"?staleBanners(it,r)+analysisHTML(it,R,r,b):prsHTML(it);
  box.innerHTML=h+"</div>"+(split?`<div class="dcol dpr">${splitPrHTML(it)}</div>`:"")+"</div>";
  $("#go")?.addEventListener("click",()=>{cancelAuto();analyze("issue",it.number)});
  $("#plan")?.addEventListener("click",()=>setAside(it));
  $("#cp")?.addEventListener("click",()=>navigator.clipboard.writeText(md(it,R)).then(()=>toast("Copied")));
  $$("[data-dbr]").forEach(t=>t.onclick=()=>{S.fopen["dec:"+it.number]=t.dataset.dbr;renderDetail()});
  $$("[data-closewhy]").forEach(t=>t.onclick=()=>closeIssue(it,R,t.dataset.closewhy));
  $("#decChat")?.addEventListener("click",()=>openTerm());
  $$("[data-decrev]").forEach(t=>t.onclick=()=>{cancelAuto();startReview(it,+t.dataset.decrev)});
  $("#reanalyze")?.addEventListener("click",()=>analyze("issue",it.number));
  $$("[data-wf]").forEach(t=>t.onclick=()=>approveWorkflows(+t.dataset.wf));
  $$("[data-rv]").forEach(t=>t.onclick=()=>postReview(+t.dataset.p,t.dataset.rv));
  $$("[data-rvplain]").forEach(t=>t.onclick=()=>postReview(+t.dataset.rvplain,"request_changes",true));
  $$("[data-dbrpr]").forEach(t=>t.onclick=()=>{const [n,k]=t.dataset.dbrpr.split(":");S.fopen["decpr:"+n]=k;renderDetail()});
  $$("[data-decchatpr]").forEach(t=>t.onclick=()=>{S.termFor=+t.dataset.decchatpr;openTerm()});
  $("#resume")?.addEventListener("click",()=>resumeChat("issue",it.number,ts));
  $$("[data-retry]").forEach(t=>t.onclick=()=>{const [k,n]=t.dataset.retry.split(":");if(k==="issue")cancelAuto();analyze(k,+n,(S.lastReq||{})[jk(k,+n)]||null)});
  $$("[data-viewpr]").forEach(t=>t.onclick=()=>{const [n,ts]=t.dataset.viewpr.split("@");viewPastPr(+n,ts)});
  $$("[data-latestpr]").forEach(t=>t.onclick=()=>{delete S.viewTs["pr"+t.dataset.latestpr];renderDetail()});
  $("#latest")?.addEventListener("click",()=>{delete S.viewTs[it.number];renderDetail()});
  $$("[data-view]").forEach(t=>t.onclick=()=>viewPast(it.number,t.dataset.view));
  $$("[data-rc]").forEach(t=>t.onclick=()=>resumeChat("pr",+t.dataset.rc));
  $("#qall")?.addEventListener("click",()=>{const ds=$$("details.q"),all=ds.every(d=>d.open);ds.forEach(d=>{d.open=!all;S.open[d.dataset.k]=!all});$("#qall").textContent=all?"Show all":"Hide details"});
  $("#cpt")?.addEventListener("click",()=>navigator.clipboard.writeText(R.failing_test.code).then(()=>toast("Test copied")));
  $("#cpr")?.addEventListener("click",()=>navigator.clipboard.writeText(R.reply_draft).then(()=>toast("Reply copied")));
  $$("[data-t]").forEach(t=>t.onclick=()=>{S.tab=t.dataset.t;if(S.tab==="prs")S.prView=null;renderDetail()});
  $$(".ch-body").forEach(c=>c.scrollTop=c.scrollHeight);
  $$("[data-pr]").forEach(t=>t.onclick=()=>analyze("pr",+t.dataset.pr,t.dataset.same?it.number:null));
  $$("details[data-k]").forEach(d=>d.addEventListener("toggle",()=>{S.open[d.dataset.k]=d.open}));
  if(showLive)drawLive(kk);
  it.related.forEach(p=>{const k2=jk("pr",p.number);if(S.live[k2]&&(busy("pr",p.number)||S.jobs[k2]?.status==="error"))drawLive(k2)});
  if(same){box.scrollTop=y0;const d=$("#detail .dpr");if(d)d.scrollTop=y1}
}
// One quiet line. Tokens and the session id are in the Usage list.
// The same line under an analysis and a review: date, how long, what it cost, and which session.
function costHTML(m,kind){
  const pr=kind==="pr",sess=pr?(m.mode==="resume"?`in issue #${m.parent_issue||"?"}'s session`:"in a new session"):m.mode==="resume"?"continued the issue's session":"new session";
  const bits=[(m.analyzed_at||"").slice(0,16),m.duration_s?fm(m.duration_s):"",m.cost_usd!=null?money(m.cost_usd):"",sess].filter(Boolean);
  return `<div class="foot">${pr?"Reviewed":"Analyzed"} ${esc(bits.join(" \u00b7 "))}</div>`}
// What a past run was, in words: used by both history lists.
const histMode=(x,kind)=>x.mode==="refresh"?"Report updated from the chat":kind==="pr"?(x.mode==="resume"?"Reviewed in the issue's session":"Reviewed in a new session"):(x.mode==="resume"?"Continued session":"New session");
// Stale banners can be hidden for good (until something changes again), the same way the PR ones can.
function staleBanners(it,r){
  const html=staleHTML(it,r);if(!html)return"";
  const t=document.createElement("template");t.innerHTML=html;
  [...t.content.querySelectorAll(".oldban")].forEach(b=>{
    const k=`${repo()}#${it.number}:stale:${[...b.textContent].reduce((h,c)=>(h*31+c.charCodeAt(0))|0,7)}`;
    if(bannerOff(k)){b.remove();return}
    b.insertAdjacentHTML("afterbegin",`<button class="xbtn" data-dismiss="${esc(k)}" aria-label="Hide this notice" title="Hide this notice. It comes back if something changes again.">${ic("x",14)}</button>`)});
  return t.innerHTML}
function histHTML(it,r){
  const hs=S.hist["issue"+it.number]||[];if(hs.length<2)return "";const cur=S.viewTs[it.number];
  return det("hist",`Past analyses (${hs.length})`,hs.map((x,i)=>`<div class="hrow"><span>${esc(x.analyzed_at||x.ts)}</span>${x.verdict?`<span class="vchip ${x.verdict}">${VT[x.verdict]}</span>`:""}<span class="mut">${histMode(x,"issue")}, ${money(x.cost)}</span><span class="sp"></span>${(cur?cur===x.ts:i===0)?'<span class="mut">Showing</span>':`<button class="btn sm" data-view="${x.ts}">View</button>`}</div>`).join(""),false)}
const det=(k,title,body,def)=>`<details class="panel" data-k="${k}" ${(S.open[k]??def)?"open":""}><summary>${title}</summary><div class="pb">${body}</div></details>`;
// The analysis as the questions a maintainer decides from: one row each with a mark, the question and the short answer.
// Details (the failing test, file locations, risks) open on demand. Question 7, the recommendation, is "Your decision".
// It is about the issue only: related PRs are listed as facts from GitHub, and are judged by their own review.
const FREQ={common:["Common","ordinary use hits it"],niche:["Niche","a specific setup or feature"],rare:["Rare","needs unusual input"]};
const FIX_SIZE={small:["Small fix","a few lines in one file"],medium:["Medium fix","several files in one area"],large:["Large fix","a design or API change"]};
const QM={ok:"check",bad:"x",warn:"alert",mute:"dot"};
const mdIn=t=>{const h=mdLite(t||"");return /^<p>(?:(?!<p>)[\s\S])*<\/p>$/.test(h)?h.slice(3,-4):h};   // one paragraph: inline
// A row: a status mark, the question, and a one-line answer; the full answer opens below it.
// Green (ok) rows are fine and start closed. Red (bad) and amber (warn) rows need the maintainer and start open.
// A row you open or close stays that way for this issue.
const QWHY={ok:"Looks fine",bad:"Needs your attention",warn:"Worth a look",mute:"Not applicable"};
function qRow(n,k,mark,q,short,body){
  const key=`${k}:${n}`,open=S.open[key]??(mark==="bad"||mark==="warn");
  const head=`<span class="qm ${mark}" title="${QWHY[mark]}">${ic(QM[mark],12)}<span class="sr">${QWHY[mark]}</span></span><span class="qq">${q}</span><span class="qs">${short}</span>`;
  return body?`<details class="q ${mark}" data-k="${key}" ${open?"open":""}><summary>${head}</summary><div class="qx">${body}</div></details>`:`<div class="q ${mark}">${head}</div>`;
}
function analysisHTML(it,R,r,b){
  if(!R)return `<div class="panel"><div class="ph"><b>${b?"Claude is working on this issue":"Not analyzed yet"}</b>${b?"Follow along in the live panel above.":"Run an analysis to check that it is relevant, reproduce it on main, and find the bug and the fix."}</div></div>`;
  if(!R.tldr)return legacyHTML(it,R,r);
  const n=it.number,ft=R.failing_test||{},rel=R.relevance||{verdict:"relevant"},rows=[];
  const chips=[PRI[R.priority]&&bdg(PRI[R.priority][0]+" priority",PRI[R.priority][1]),R.type&&R.type!=="bug"&&TYPE[R.type]?bdg(TYPE[R.type],"mute"):""].filter(Boolean).join("");
  // 1. Relevant?
  const relOk=rel.verdict==="relevant";
  rows.push({k:"q1",m:relOk?"ok":rel.verdict==="unclear"?"warn":"bad",q:"Relevant?",s:relOk?"Yes":esc(REL[rel.verdict]||rel.verdict),b:`<p>${mdIn(rel.note)}</p>`});
  if(relOk||rel.verdict==="unclear"){          // not about the project: nothing else was looked at
    // 2. Already handled? Open PRs are a fact from GitHub, not judged here.
    const dup=R.duplicate_of||[],open=it.related.filter(p=>p.state==="OPEN");
    const [m2,s2,b2]=dup.length?["bad",`Duplicate of ${dup.map(x=>"#"+x).join(", ")}`,"Another issue already covers this."]
      :R.already_fixed==="yes"?["bad","Already fixed on main","The default branch no longer shows the problem."]
      :R.already_fixed==="maybe"?["warn","Maybe fixed on main","Something on the default branch may already fix it; check before working on it."]
      :["ok","No","Not a duplicate, and not fixed on main."];
    const prs=open.length?`<p class="qline"><span>${ic("pr",13)} Open PR${open.length>1?"s":""} linked: ${open.map(p=>{const v=S.reports["pr"+p.number]?.report?.verdict;return `#${p.number}${v?` <span class="vchip ${v}">Review: ${vt(v,"pr")}</span>`:` <span class="mut">(not reviewed)</span>`}`}).join(", ")}</span></p>`:"";
    rows.push({k:"q2",m:m2,q:"Already handled?",s:s2+(open.length?` <span class="mut">· ${open.length} open PR${open.length>1?"s":""}</span>`:""),b:`<p>${b2}</p>${prs}`});
    // 3. Reproduced on main?
    const rp=({yes:["ok",ft.code?"Yes, with a failing test":"Yes"],no:["bad","No"],unable:["warn","Could not reproduce"],not_applicable:["mute","Not applicable"]})[R.reproduced]||["warn","Unknown"];
    const ask=!ft.code&&R.reproduced!=="not_applicable"?`<p><button class="btn sm" data-sugg="issue:${n}" data-text="${esc(NOTEST_MSG)}">Ask Claude for a failing test</button></p>`:"";
    const test=ft.code?`<div class="codebar"><span>${esc(ft.path||"Suggested test")}</span><button class="btn sm" id="cpt">${ic("copy",14)}Copy test</button></div><pre><code>${esc(ft.code)}</code></pre>`:"";
    rows.push({k:"q3",m:rp[0],q:"Reproduced on main?",s:rp[1],b:`<p>${mdIn(R.repro_details)}</p>${ask}${test}`});
    // 4. Who is affected? Critical needs attention, major is worth a look, the rest is fine.
    const sev=SEV[R.severity],fq=FREQ[R.frequency],demand=it.comments+(it.reactions||0)>0?`${it.comments} comment${it.comments===1?"":"s"}, ${it.reactions||0} reaction${it.reactions===1?"":"s"} on GitHub`:"";
    const wk=R.workaround&&!/^(none|n\/a|no workaround)/i.test(R.workaround.trim())?R.workaround:"";
    rows.push({k:"q4",m:R.severity==="critical"?"bad":R.severity==="major"?"warn":"ok",q:"Who is affected?",
      s:[sev?sev[0]:"",fq?fq[0]:""].filter(Boolean).join(" · ")||"Unknown",
      b:`${fq?`<p class="qline mut">How often: ${fq[0].toLowerCase()}, ${fq[1]}.</p>`:""}<p>${mdIn(R.impact)}</p>${wk?`<p class="qline"><b>Workaround:</b>&nbsp;<span>${mdIn(wk)}</span></p>`:""}${demand?`<p class="qline mut">${demand}</p>`:""}`});
    // 5. The bug: found (with the function it is in) or not.
    const fn=(R.root_cause||"").match(/`([^`]+)`/),guard="safeguards" in R?`<p class="qline">${R.safeguards?`<b>Existing safeguard:</b>&nbsp;<span>${mdIn(R.safeguards)}</span>`:'<span class="mut">No existing check prevents it.</span>'}</p>`:"";
    rows.push({k:"q5",m:R.root_cause?"ok":"warn",q:"The bug",s:R.root_cause?(fn?`Found in <code>${esc(fn[1])}</code>`:"Found"):"Cause not found",b:R.root_cause?`<p>${mdIn(R.root_cause)}</p>${guard}`:""});
    // 6. The fix: small or medium is fine; large, unknown, or a compatibility break needs a look.
    const fs=FIX_SIZE[R.fix_size],locs=R.fix_locations||[],risks=R.risks||[],stepsN=(R.fix_steps||[]).length;
    const steps=stepsN?`<ol class="qsteps">${R.fix_steps.map(x=>`<li>${mdIn(x)}</li>`).join("")}</ol>`:`<p>${mdIn(R.approach)}</p>`;
    const loc=x=>{const m=x.match(/^(\S+?)\s+[-–—:]\s+(.+)$/);return m?`<li><code>${esc(m[1])}</code><span>${mdIn(m[2])}</span></li>`:`<li><code>${esc(x)}</code></li>`};
    const m6=R.fix_size==="large"||R.fix_size==="unknown"||!R.fix_size?"warn":"ok";
    rows.push({k:"q6",m:m6,q:"The fix",s:[fs?fs[0]:"Size unknown",stepsN?`${stepsN} step${stepsN>1?"s":""}`:"",locs.length?`${locs.length} place${locs.length>1?"s":""}`:""].filter(Boolean).join(" · "),
      b:`${steps}${locs.length?`<ul class="qlocs">${locs.map(loc).join("")}</ul>`:""}${R.backward_compat?`<p class="qlab">Compatibility</p><p>${mdIn(R.backward_compat)}</p>`:""}${risks.length?`<p class="qlab">Risks</p><ul>${risks.map(x=>`<li>${mdIn(x)}</li>`).join("")}</ul>`:""}`});
  }
  const need=rows.filter(x=>x.m==="bad"||x.m==="warn").length,fine=rows.filter(x=>x.m==="ok").length;
  const sum=`<div class="qsum"><span>${need?`<b class="qneed">${need} need${need===1?"s":""} your attention</b>`:'<b class="qfine">Everything checks out</b>'}${fine&&need?` <span class="mut">· ${fine} look${fine===1?"s":""} fine</span>`:""}</span><button class="btn sm" id="qall">Show all</button></div>`;
  return `<div class="qcard"><div class="qhead"><p class="tldr">${mdIn(R.tldr)}</p>${chips?`<div class="badges">${chips}</div>`:""}</div>${sum}${rows.map(x=>qRow(n,x.k,x.m,x.q,x.s,x.b)).join("")}</div>
  ${issueDecisionHTML(it,R,r)}${histHTML(it,r)}${costHTML(r.meta,"issue")}`;
}

// Closing an issue: the reason, and the comment posted with it.
const CLOSE_WHY={not_planned:"not planned",completed:"already fixed",duplicate:"a duplicate"};
const closeReason=R=>R.close_reason&&R.close_reason!=="none"?R.close_reason:"not_planned";
function closeText(it,R,reason){
  reason=reason||closeReason(R);
  if(R.verdict==="close"&&R.reply_draft&&reason===closeReason(R))return R.reply_draft;
  const why=reason==="duplicate"&&(R.duplicate_of||[]).length?`a duplicate of ${R.duplicate_of.map(n=>"#"+n).join(", ")}`:CLOSE_WHY[reason];
  return `Thanks for the report, @${it.author}. I'm closing this as ${why}.${R.verdict==="close"&&R.verdict_reason?" "+R.verdict_reason:""}`;
}
/* The open PR this issue's analysis points to, if any. */
const reviewTarget=(it,R)=>((R.next_steps||[]).find(x=>x.kind==="review_pr"&&x.target)||{}).target||(it.related.find(p=>p.state==="OPEN")||{}).number;
/* Open the review of PR t, or start it inside this issue's own Claude session when there is none yet. */
function startReview(it,t){
  const r=S.reports["issue"+it.number]||{};
  S.tab="prs";S.prView=t;loadFeedback(t);loadBranch(t);loadCI(t);loadCIAuto();
  if(S.reports["pr"+t]?.report){loadChat("pr",t);renderDetail();$("#detail").scrollTo(0,0)}
  else analyze("pr",t,r.meta?.session_id?it.number:null);
}
// Question 7 as a small flowchart: what Claude suggests, then three branches (review a PR, dig deeper, close).
// The suggested branch is open by default; a click opens another one and shows its options.
const DEC_BR=[["review","pr","Review a PR"],["chat","comment","Dig deeper"],["close","x","Close issue"]];
const CLOSE_OPT=[["not_planned","Not planned","Invalid, off topic, spam or won't fix"],["duplicate","Duplicate","Already reported in another issue"],["completed","Completed","Already fixed"]];
function issueDecisionHTML(it,R,r){
  const rec=`<div class="vban ${R.verdict} drec"><span class="bi">${ic(VI[R.verdict]||"flag",16)}</span><div><b>Claude suggests: ${esc(VT[R.verdict]||R.verdict)}</b><p>${mdIn(R.verdict_reason)}</p></div></div>`;
  if(it.state==="CLOSED"||planOf()[it.number])return `<section class="decide" id="decide"><h3>Recommendation</h3>${rec}</section>`;
  const tgt=reviewTarget(it,R),closing=R.verdict==="close",prs=it.related.filter(p=>p.state==="OPEN");
  const sug=closing?"close":tgt?"review":"chat",cur=S.fopen["dec:"+it.number]||sug;
  const chatN=((S.chat["issue"+it.number]||{}).messages||[]).filter(m=>m.role==="user"&&(!m.sid||m.sid===r.meta?.session_id)).length;
  const sub={review:prs.length?`${prs.length} open`:"No open PR",chat:chatN?`${chatN} question${chatN===1?"":"s"} asked`:"Ask Claude",close:closing?CLOSE_WHY[closeReason(R)]:"Choose a reason"};
  const node=([k,icn,t])=>`<button class="dnode${k===cur?" on":""}${k===sug?" sug":""}" data-dbr="${k}" aria-expanded="${k===cur}" ${k==="review"&&!prs.length?"disabled":""}>
    ${k===sug?'<span class="dtag">Suggested</span>':""}<span class="dni">${ic(icn,16)}</span><b>${t}</b><span class="mut">${esc(sub[k])}</span></button>`;
  let opts="";
  if(cur==="review")opts=prs.map(p=>{const done=!!S.reports["pr"+p.number]?.report,w=busy("pr",p.number);
    return `<button class="dch" data-decrev="${p.number}" ${w?"disabled":""}>${w?'<span class="spin"></span>':ic("pr",14)}<span class="dch-t"><b>${w?(S.jobs[jk("pr",p.number)]?.status==="queued"?"Queued":"Reviewing")+` PR #${p.number}`:done?`Open the review of PR #${p.number}`:`Review PR #${p.number}`}</b>${p.title?`<span class="mut">${esc(p.title)}</span>`:""}</span>${p.number===tgt?'<span class="dtag">Suggested</span>':""}</button>`}).join("");
  else if(cur==="chat"){const ch=nextChips("issue",it.number,R,["review_pr","close"]);
    opts=`<button class="dch" id="decChat">${ic("comment",14)}<span class="dch-t"><b>Open the chat</b><span class="mut">Ask follow-up questions in this issue's Claude session</span></span></button>${ch?`<div class="dnext"><span class="mut">Or ask Claude to:</span>${ch}</div>`:""}`}
  else opts=CLOSE_OPT.map(([k,t,d])=>`<button class="dch" data-closewhy="${k}">${ic("x",14)}<span class="dch-t"><b>${t}</b><span class="mut">${d}</span></span>${closing&&k===closeReason(R)?'<span class="dtag">Suggested</span>':""}</button>`).join("")
    +`<p class="mut dhint">You see and can edit the closing comment before anything is posted.</p>`;
  const reply=R.reply_draft&&!closing?`<details class="dcom"><summary>Draft reply to the reporter</summary><p>${esc(R.reply_draft)}</p><div style="margin-top:8px"><button class="btn sm" id="cpr">${ic("copy",14)}Copy reply</button></div></details>`:"";
  return `<section class="decide" id="decide"><h3>Your decision</h3>${rec}
    <div class="dflow"><div class="dtrunk"></div><div class="dbranches">${DEC_BR.map(node).join("")}</div>
    <div class="dchs" data-for="${cur}">${opts}</div></div>
    ${labelsHTML("issue",it.number,R,it.labels)}${reply}
  </section>`;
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
  ${costHTML(m,"issue")}`;
}
