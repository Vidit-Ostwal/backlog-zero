/* The issue list: loading with cursor pagination, rendering rows, selecting an issue, loading its report. */
/* ----- loading with cursor pagination (25 per page) ----- */
function query(){
  const v=S.view,pre=typeof v.q==="function"?v.q():(v.q||"");
  const p=new URLSearchParams({repo:repo(),kind:"issue",sort:$("#sort").value,q:(pre+" "+$("#q").value).trim()});
  if(v.linked)p.set("linked",v.linked);
  const c=S.cursors[S.page];if(c)p.set("after",c);return p}
const planOf=()=>S.plan[repo()]||{};
async function loadPlanner(){S.plan[repo()]=(await api(`/api/planner?repo=${encodeURIComponent(repo())}&kind=issue`).catch(()=>({entries:planOf()}))).entries||{};$("#plCount").textContent=Object.keys(planOf()).length||"";drawPlanSide()}
async function load(reset){
  if(S.mode==="planner")return showPlanner();
  if(reset){S.cursors=[null];S.page=0}
  const seq=++S.seq;S.loading=true;S.sel=-1;S.pin=false;
  try{localStorage.repo=repo()}catch{}
  $("#items").innerHTML=Array(8).fill('<div class="skel"></div>').join("");syncPager();
  try{
    const [r]=await Promise.all([api("/api/list?"+query()),loadPlanner()]);if(seq!==S.seq)return;
    const keep=r.items.filter(i=>!planOf()[i.number]);   // issues set aside in the planner leave this list
    Object.assign(S,{items:keep,total:Math.max(0,r.total-(r.items.length-keep.length)),hasNext:r.hasNext,endCursor:r.endCursor});
    S.loading=false;renderList();loadPrStates();
    if(innerWidth>820&&S.items.length)select(0);else renderDetail();
  }catch(e){if(seq!==S.seq)return;S.loading=false;S.items=[];
    $("#items").innerHTML=`<div class="error"><b>Could not load issues.</b><br>${esc(e.message)}<br>If GitHub had a hiccup, <button class="btn sm" id="retry">Try again</button> Otherwise check the repository name and your GitHub login.</div>`;$("#retry").onclick=()=>load(false);syncPager()}
}
function go(dir){
  if(S.loading)return;
  if(dir>0&&S.hasNext){S.cursors[S.page+1]=S.endCursor;S.page++;load()}
  if(dir<0&&S.page>0){S.page--;load()}
}
function syncPager(){
  $("#prev").disabled=S.loading||S.page===0;$("#next").disabled=S.loading||!S.hasNext;
  const a=S.page*25+1,b=S.page*25+S.items.length;
  $("#pinfo").textContent=S.items.length?`${a} to ${b} of ${S.total.toLocaleString()}`:"";
  const pl=S.mode==="planner";$(".listpane").classList.toggle("planner",pl);
  $("#tabIssues").setAttribute("aria-selected",!pl);$("#tabPlanner").setAttribute("aria-selected",pl);
  $("#vtitle").textContent=pl?(S.planTag?PLAN_TAG[S.planTag]:"Planned for later"):S.pin?"Opened from the usage list":S.view.label;$("#vcount").textContent=pl?`${S.items.length} set aside`:S.pin||(S.loading&&!S.total)?"":`${S.total.toLocaleString()} open`;
  const todo=S.items.filter(i=>!i.verdict&&!busy("issue",i.number)).length;
  $("#batch").innerHTML=`${ic("play",14)}Analyze page`;$("#batch").disabled=S.loading||!todo;$("#batch").title=todo?`${todo} not analyzed yet`:"Everything on this page is analyzed";
}

/* ----- list ----- */
function prSummary(rel){
  if(!rel.length)return `<span class="pr-none">${ic("pr",14)}No PR</span>`;
  const o=rel.filter(p=>p.state==="OPEN").length,m=rel.filter(p=>p.state==="MERGED").length;
  const cls=o?"pr-open":m?"pr-merged":"pr-closed";
  const bits=[o&&`${o} open`,m&&`${m} merged`,!o&&!m&&`${rel.length} closed`].filter(Boolean).join(", ");
  return `<span class="${cls}">${ic("pr",14)}${bits}</span>`}
function renderList(){
  const el=$("#items");
  if(!S.items.length&&S.mode==="planner"){el.innerHTML=`<div class="empty"><b>Nothing here yet</b>Open an issue and choose <b>Set aside</b> to park it. It leaves your issue list until you move it back.</div>`;syncPager();queue();return}
  if(!S.items.length){el.innerHTML=`<div class="empty"><b>No issues here</b>Nothing matches this view and search. <button class="btn sm" id="clr" style="margin-top:10px">Clear search</button></div>`;
    $("#clr").onclick=()=>{$("#q").value="";load(true)};syncPager();queue();return}
  el.innerHTML=(S.pin?`<div class="pinbar"><span>Showing only issue #${S.items[0].number}.</span><button class="btn sm" id="unpin">Back to all issues</button></div>`:"")+S.items.map((i,x)=>{
    const b=busy("issue",i.number),v=i.verdict;
    return `<div class="item" role="option" tabindex="0" data-x="${x}" aria-selected="${x===S.sel}">
      <span class="st ${v||""}">${b?'<span class="spin"></span>':ic(v?VI[v]:"minus",18)}</span>
      <div><div class="t1"><span class="n">#${i.number}</span><span class="tt">${esc(i.title)}</span></div>
      ${S.mode==="planner"&&planOf()[i.number]?`<div class="t2" style="margin-top:4px">${bdg(PLAN_TAG[planOf()[i.number].tag]||planOf()[i.number].tag,planOf()[i.number].tag==="no_action"?"mute":"warn")}<span>Set aside ${esc(planOf()[i.number].ts)}</span>${i.state==="CLOSED"?bdg("Closed on GitHub","mute"):""}</div>${planOf()[i.number].note?`<div class="t2" style="margin-top:2px"><span class="tt">${esc(planOf()[i.number].note)}</span></div>`:""}`:""}
      <div class="t2">${i.labels.slice(0,1).map(l=>`<span class="chip">${esc(l)}</span>`).join("")}
        ${prSummary(i.related)}${(()=>{const b=bestGate(i.related);return b?gateBdg(b.gate):""})()}
        <span>${ic("comment",14)}${i.comments}</span>
        <span class="${days(i.updatedAt)>60?"old":""}" title="Updated ${esc(i.updatedAt)}">${ic("clock",14)}${ago(i.updatedAt)}</span>
        ${chips(i.brief)}</div></div></div>`}).join("");
  syncPager();queue();
}
function queue(){
  const pre=repo().replace("/","__")+"__";
  const act=Object.entries(S.jobs).filter(([k,j])=>k.startsWith(pre)&&["queued","running"].includes(j.status));
  $("#queue").innerHTML=act.length?act.map(([k,j])=>{const m=k.match(/__(issue|pr)(\d+)(__chat)?$/);return `<button class="qi" data-qk="${m[1]}" data-qn="${m[2]}" data-qp="${j.issue||0}" data-qc="${m[3]?1:0}" title="Open ${m[1]==="pr"?"PR":"issue"} #${m[2]}"><span class="spin"></span><span>${m[3]?"Chat on":(m[1]==="pr"?"PR":"Issue")} #${m[2]}</span><span class="sp"></span><span style="color:var(--mute);font-size:12px;max-width:90px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="${esc(j.phase||"")}">${esc(j.phase||j.status)}</span></button>`}).join(""):'<div class="qempty">Nothing running</div>';
}

/* ----- detail ----- */
async function getReport(kind,n,ts){
  const k=kind+n+(ts?"@"+ts:"");if(S.reports[k]!==undefined)return S.reports[k];
  S.reports[k]=await api(`/api/report?repo=${encodeURIComponent(repo())}&kind=${kind}&number=${n}${ts?"&ts="+ts:""}`).catch(()=>({}));return S.reports[k]}
async function getHist(kind,n){S.hist[kind+n]=await api(`/api/history?repo=${encodeURIComponent(repo())}&kind=${kind}&number=${n}`).catch(()=>[])}
async function viewPast(n,ts){S.viewTs[n]=ts;await getReport("issue",n,ts);renderDetail()}
async function resumeChat(kind,n,ts){
  let update=false;
  try{const c=await api(`/api/checkout?repo=${encodeURIComponent(repo())}&kind=${kind}&number=${n}${ts?"&ts="+ts:""}`);
    if(c.exists&&c.tracked&&c.behind>0)update=confirm(`The saved checkout is ${c.behind} commit${c.behind===1?"":"s"} behind ${c.branch} (it is at ${c.sha}).\n\nOK updates it to the latest ${c.branch} first.\nCancel opens it as it is.`)}catch{}
  try{const d=await api("/api/resume",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({repo:repo(),kind,number:n,ts:ts||"",update})});
    if(d.opened)toast(update?"Updated the checkout and opened it in Terminal":"Opened in a new Terminal window");else{await navigator.clipboard.writeText(d.command).catch(()=>{});toast("Could not open Terminal. Command copied.")}
  }catch(e){toast(e.message)}}
const tk=n=>n>=1e6?(n/1e6).toFixed(1)+"M":n>=1e3?(n/1e3).toFixed(1)+"k":String(n||0);
const money=v=>v==null?"n/a":"$"+(+v).toFixed(2);
async function select(x,scroll){
  if(x<0||x>=S.items.length)return;if(S.items[S.sel]!==S.items[x])S.prView=null;S.sel=x;
  $$(".item").forEach(r=>r.setAttribute("aria-selected",+r.dataset.x===x));
  if(scroll)$$(".item")[x]?.scrollIntoView({block:"nearest"});
  const it=S.items[x];renderDetail();$("#detail").classList.add("open");watch(it);
  await Promise.all([getHist("issue",it.number),getReport("issue",it.number),...it.related.filter(p=>p.verdict).flatMap(p=>[getReport("pr",p.number),getHist("pr",p.number)])]);
  loadCheckout(it);loadWorkflows(it);loadChat("issue",it.number);loadSince(it);
  if(S.items[S.sel]===it)renderDetail();
}
const EV={yes:["Yes","yes","check"],no:["No","no","x"],unknown:["Unknown","warn","help"],no_test:["No test","warn","alert"],not_applicable:["Not applicable","","minus"],unable:["Unable to","warn","help"]};
const ev=(l,v)=>{const [t,c,i]=EV[v]||[v,"","minus"];return `<div class="ev ${c}"><span class="ei">${ic(i,14)}</span><div><small>${l}</small><b>${esc(t)}</b></div></div>`};
async function loadCheckout(it){
  const ts=S.viewTs[it.number],r=S.reports["issue"+it.number+(ts?"@"+ts:"")];
  if(!r?.meta?.session_id){delete S.checkout[it.number];return}
  S.checkout[it.number]=await api(`/api/checkout?repo=${encodeURIComponent(repo())}&kind=issue&number=${it.number}${ts?"&ts="+ts:""}`).catch(()=>null);
  if(S.items[S.sel]===it)renderDetail();
}
function staleHTML(it,r){
  if(!r?.meta||S.viewTs[it.number])return"";
  const m=r.meta,fr=r.freshness,out=[],btn=`<button class="btn sm" id="reanalyze">Analyze again</button>`;
  const merged=it.related.filter(p=>p.state==="MERGED"&&m.related_states&&m.related_states[p.number]&&m.related_states[p.number]!=="MERGED");
  if(merged.length)out.push(`<div class="oldban"><span>PR ${merged.map(p=>"#"+p.number).join(", ")} ${merged.length>1?"were":"was"} merged since this analysis. Check whether the issue is fixed.</span>${btn}</div>`);
  if(fr&&fr.touching.length)out.push(`<div class="oldban"><span>Code this report points to changed since it was analyzed (main was at ${esc(fr.analyzed_sha)}, now ${esc(fr.current_sha)}): ${fr.touching.map(c=>`${esc(c.sha)} ${esc(c.subject)}`).join("; ")}.</span>${merged.length?"":btn}</div>`);
  else if(fr&&fr.commits_since>0)out.push(`<div class="oldban soft">main has moved ${fr.commits_since} commit${fr.commits_since===1?"":"s"} since this analysis. None of them touched the files it points to.</div>`);
  const c=S.checkout[it.number];
  if(c&&c.exists&&c.tracked&&c.behind>0)out.push(`<div class="oldban soft">The saved chat checkout is ${c.behind} commit${c.behind===1?"":"s"} behind ${esc(c.branch)} (at ${esc(c.sha)}). Continue this chat offers to update it first.</div>`);
  return out.join("");
}
