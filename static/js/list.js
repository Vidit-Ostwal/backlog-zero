/* The issue list: loading with cursor pagination, rendering rows, selecting an issue, loading its report. */
/* ----- loading with cursor pagination (25 per page) ----- */
function query(){
  const v=S.view,pre=typeof v.q==="function"?v.q():(v.q||"");
  const p=new URLSearchParams({size:S.size,repo:repo(),kind:"issue",sort:$("#sort").value,q:(pre+" "+$("#q").value).trim()});
  if(v.linked)p.set("linked",v.linked);
  const c=S.cursors[S.page];if(c)p.set("after",c);return p}
const planOf=()=>S.plan[repo()]||{};
async function loadPlanner(){S.plan[repo()]=(await api(`/api/planner?repo=${encodeURIComponent(repo())}&kind=issue`).catch(()=>({entries:planOf()}))).entries||{};$("#plCount").textContent=Object.keys(planOf()).length||""}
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
    showGrid();topUp();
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
  $("#pinfo").textContent=S.items.length&&S.mode!=="planner"?`Page ${S.page+1} \u00b7 ${S.total.toLocaleString()} total`:"";
  const pl=S.mode==="planner";$(".listpane").classList.toggle("planner",pl);
  $("#tabIssues").setAttribute("aria-selected",!pl);$("#tabPlanner").setAttribute("aria-selected",pl);
  $("#vtitle").textContent=pl?(S.planTag?PLAN_TAG[S.planTag]:"Planned for later"):S.pin?"Opened from the usage list":S.loading&&!S.total?"Open issues":`${S.total.toLocaleString()} open issues`;$("#vcount").textContent=pl?`${S.items.length} set aside`:"";
  const todo=S.items.filter(i=>!i.verdict&&!busy("issue",i.number)).length;
  const u=S.usage,bk=u&&u.by_kind&&u.by_kind.issue,per=bk&&bk.runs?bk.cost/bk.runs:u&&u.runs?u.cost/u.runs:0,est=per&&todo?per*todo:0;
  $("#batch").innerHTML=`${ic("play",14)}Analyze page${est?`<span class="est">~${money(est)}</span>`:""}`;$("#batch").disabled=S.loading||!todo;
  $("#batch").title=todo?`${todo} not analyzed yet${est?`, about ${money(est)} at your average cost per analysis`:""}`:"Everything on this page is analyzed";
}

/* ----- list ----- */
function prSummary(rel){
  const o=rel.filter(p=>p.state==="OPEN").length,m=rel.filter(p=>p.state==="MERGED").length;
  const cls=o?"pr-open":m?"pr-merged":"pr-closed";
  const bits=[o&&`${o} PR${o>1?"s":""}`,m&&`${m} merged`,!o&&!m&&`${rel.length} closed`].filter(Boolean).join(", ");
  return `<span class="${cls}">${ic("pr",14)}${bits}</span>`}
// An issue with no PR says nothing: that is the default, and the verdict covers it.
function prChip(rel){
  if(!rel.length)return "";const g=bestGate(rel);
  return `<span class="prc">${prSummary(rel)}${g?`<span class="sep">\u00b7</span>${gateBdg(g.gate)}`:""}</span>`}
// The time shown follows the sort: opened for the newest/oldest sorts, updated for the others.
function whenOf(i){const byNew=["created","oldest"].includes($("#sort").value);const d=byNew?i.createdAt:i.updatedAt;
  return `<span class="${!byNew&&days(d)>60?"old":""}" title="${byNew?"Opened":"Updated"} ${esc(d)}">${ic("clock",14)}${ago(d)}</span>`}
// Planned-for-later has its own filter by tag, here instead of in the sidebar.
function planBar(){
  const e=Object.values(planOf());if(!e.length)return "";
  return `<div class="pltags">${[["",`All`,e.length],...Object.entries(PLAN_TAG).map(([k,l])=>[k,l,e.filter(x=>x.tag===k).length])].filter(r=>!r[0]||r[2]).map(([k,l,n])=>`<button class="btn sm" data-pltag="${k}" aria-pressed="${S.planTag===k}">${esc(l)}<span class="ct">${n}</span></button>`).join("")}</div>`}
function renderList(){
  const el=$("#items");
  if(!S.items.length&&S.mode==="planner"){el.innerHTML=`<div class="empty"><b>Nothing here yet</b>Open an issue and choose <b>Set aside</b> to park it. It leaves your issue list until you move it back.</div>`;syncPager();queue();return}
  if(!S.items.length){el.innerHTML=`<div class="empty"><b>No issues here</b>Nothing matches this view and search. <button class="btn sm" id="clr" style="margin-top:10px">Clear search</button></div>`;
    $("#clr").onclick=()=>{$("#q").value="";load(true)};syncPager();queue();return}
  el.innerHTML=(S.mode==="planner"?planBar():"")+(S.pin?`<div class="pinbar"><span>Showing only issue #${S.items[0].number}.</span><button class="btn sm" id="unpin">Back to all issues</button></div>`:"")+S.items.map((i,x)=>{
    const b=busy("issue",i.number),v=i.verdict,pl=S.mode==="planner"&&planOf()[i.number];
    const bits=[prChip(i.related),i.comments>0?`<span>${ic("comment",14)}${i.comments}</span>`:"",whenOf(i),chips(i.brief)].filter(Boolean).join("");
    return `<div class="item${S.fresh&&S.fresh.has(i.number)?" enter":""}" role="option" tabindex="0" data-x="${x}" aria-selected="${x===S.sel}">
      <div><div class="t1">${b||v?`<span class="st ${v||""}">${b?'<span class="spin"></span>':ic(VI[v],16)}</span>`:""}<span class="n">#${i.number}</span><span class="tt">${esc(i.title)}</span></div>
      ${pl?`<div class="t2" style="margin-top:4px">${bdg(PLAN_TAG[pl.tag]||pl.tag,pl.tag==="no_action"?"mute":"warn")}<span>Set aside ${esc(pl.ts)}</span>${i.state==="CLOSED"?bdg("Closed on GitHub","mute"):""}</div>${pl.note?`<div class="t2" style="margin-top:2px"><span class="tt">${esc(pl.note)}</span></div>`:""}`:""}
      <div class="t2">${bits}</div></div>
      <button class="aside" data-aside="${x}" title="${pl?"Move back to your issues":"Set aside for later"}" aria-label="${pl?"Move back to your issues":"Set aside for later"}" aria-pressed="${!!pl}">${ic("bookmark",15)}</button></div>`}).join("");
  syncPager();queue();
}
function queue(){
  const pre=repo().replace("/","__")+"__";
  const act=Object.entries(S.jobs).filter(([k,j])=>k.startsWith(pre)&&["queued","running"].includes(j.status));
  $("#queue").hidden=$("#qHead").hidden=!act.length;
  $("#queue").innerHTML=act.length?act.map(([k,j])=>{const m=k.match(/__(issue|pr)(\d+)(__chat)?$/);return `<button class="qi" data-qk="${m[1]}" data-qn="${m[2]}" data-qp="${j.issue||0}" data-qc="${m[3]?1:0}" title="Open ${m[1]==="pr"?"PR":"issue"} #${m[2]}"><span class="spin"></span><span>${m[3]?"Chat on":(m[1]==="pr"?"PR":"Issue")} #${m[2]}</span><span class="sp"></span><span style="color:var(--mute);font-size:12px;max-width:120px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="${esc(j.phase||"")}">${esc(j.phase||j.status)}</span></button>`}).join(""):"";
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
/* A finished issue (closed, or set aside) leaves the grid: its card drops, then the next issue from the same query takes its place. */
const wait=ms=>new Promise(r=>setTimeout(r,ms));
async function retire(it){
  const i=S.items.indexOf(it);if(i<0)return;
  showGrid();await wait(260);                       // let the grid appear first
  const card=$$(".item")[i],box=$("#items");
  if(card){box.classList.add("dropping");card.classList.add("drop");await wait(560);box.classList.remove("dropping")}
  const j=S.items.indexOf(it);if(j<0)return;        // the list changed meanwhile
  S.items.splice(j,1);if(S.mode==="issues")S.total=Math.max(0,S.total-1);renderList();
  await topUp();
}
// Fill the page back up to the chosen size. Issues set aside for later are skipped, so a page can come up short.
async function topUp(){
  if(S.mode!=="issues"||S.pin)return;
  const seq=S.seq,fresh=new Set();
  while(S.items.length+fresh.size<S.size&&S.hasNext&&seq===S.seq){
    const need=S.size-S.items.length-fresh.size,p=query();p.set("after",S.endCursor);p.set("size",need);
    let r;for(let t=0;t<3&&!r;t++){try{r=await api("/api/list?"+p)}catch{await wait(1200)}}   // GitHub answers 502 now and then
    if(!r)break;
    if(seq!==S.seq)return;
    const have=new Set(S.items.map(x=>x.number)),add=r.items.filter(x=>!planOf()[x.number]&&!have.has(x.number));
    S.items.push(...add);add.forEach(x=>fresh.add(x.number));S.hasNext=r.hasNext;S.endCursor=r.endCursor;
  }
  if(fresh.size){S.fresh=fresh;renderList();loadPrStates();S.fresh=null}
}
/* Two screens: the card grid, and one issue filling the window. */
function showGrid(){$(".app").classList.remove("screen-detail");$("#detail").classList.remove("open");S.sel=-1;$$(".item").forEach(r=>r.setAttribute("aria-selected","false"));renderDetail()}
async function select(x,scroll){
  if(x<0||x>=S.items.length)return;$(".app").classList.add("screen-detail");if(S.items[S.sel]!==S.items[x])S.prView=null;S.sel=x;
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
  const c=S.checkout[it.number];
  if(c&&c.exists&&c.tracked&&c.behind>0)out.push(`<div class="oldban soft">The saved chat checkout is ${c.behind} commit${c.behind===1?"":"s"} behind ${esc(c.branch)} (at ${esc(c.sha)}). Continue this chat offers to update it first.</div>`);
  return out.join("");
}
