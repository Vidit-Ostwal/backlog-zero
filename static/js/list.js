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
  if(reset){S.cursors=[null];S.page=0;S.last=null;S.gscroll=null}
  const seq=++S.seq;S.loading=true;S.sel=-1;S.pin=false;S.pinSrc="";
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
  $("#vtitle").textContent=pl?(S.planTag?PLAN_TAG[S.planTag]:"Planned for later"):S.pin?(S.pinSrc||"Single issue"):S.loading&&!S.total?"Open issues":`${S.total.toLocaleString()} open issues`;
  const pq=pl&&$("#q").value.trim();$("#vcount").textContent=pl?(pq?`${planVis().length} of ${S.items.length} set aside`:`${S.items.length} set aside`):"";
  $("#sort").disabled=pl;$("#sort").title=pl?"Planned for later is listed by the date you set each issue aside":"";
  if(typeof updateTitle==="function")updateTitle();
  const todo=S.items.filter(i=>!i.verdict&&!busy("issue",i.number)).length;
  const u=S.usage,bk=u&&u.by_kind&&u.by_kind.issue,per=bk&&bk.runs?bk.cost/bk.runs:u&&u.runs?u.cost/u.runs:0,est=per&&todo?per*todo:0;
  const bs=typeof batchState==="function"?batchState():null;
  $("#batch").innerHTML=bs?`<span class="spin"></span>Analyzing ${bs.done} of ${bs.total}`:`${ic("play",14)}Analyze page${est?`<span class="est">~${money(est)}</span>`:""}`;$("#batch").disabled=S.loading||!todo||!!bs;
  $("#batch").title=bs?`Analyzing ${bs.done} of ${bs.total} issues from this page. Two run at a time.`:todo?`${todo} not analyzed yet${est?`, about ${money(est)} at your average cost per analysis`:""}`:"Everything on this page is analyzed";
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
// Planned for later has no server query: the search box filters it here, by title.
const planVis=()=>{const q=$("#q").value.trim().toLowerCase();return S.items.map((i,x)=>[i,x]).filter(([i])=>!q||(i.title+" #"+i.number).toLowerCase().includes(q))};
function renderList(){
  const el=$("#items");
  if(!S.items.length&&S.mode==="planner"){el.innerHTML=`<div class="empty"><b>Nothing here yet</b>Open an issue and choose <b>Set aside</b> to park it. It leaves your issue list until you move it back.</div>`;syncPager();queue();return}
  if(S.mode==="planner"&&!planVis().length){el.innerHTML=planBar()+`<div class="empty"><b>No planned issue matches</b>Nothing set aside has that in its title. <button class="btn sm" id="clr" style="margin-top:10px">Clear search</button></div>`;
    $("#clr").onclick=()=>{$("#q").value="";try{sessionStorage.q=""}catch{}renderList()};syncPager();queue();return}
  if(!S.items.length){el.innerHTML=`<div class="empty"><b>No issues here</b>Nothing matches this view and search. <button class="btn sm" id="clr" style="margin-top:10px">Clear search</button></div>`;
    $("#clr").onclick=()=>{$("#q").value="";load(true)};syncPager();queue();return}
  el.innerHTML=(S.mode==="planner"?planBar():"")+(S.pin?`<div class="pinbar"><span>${esc(S.pinSrc?S.pinSrc+". ":"")}Showing only issue #${S.items[0].number}.</span><button class="btn sm" id="unpin">Back to all issues</button></div>`:"")+(S.mode==="planner"?planVis():S.items.map((i,x)=>[i,x])).map(([i,x])=>{
    const b=busy("issue",i.number),v=i.verdict,pl=S.mode==="planner"&&planOf()[i.number];
    const bits=[prChip(i.related),i.comments>0?`<span>${ic("comment",14)}${i.comments}</span>`:"",whenOf(i),chips(i.brief)].filter(Boolean).join("");
    return `<div class="item${S.fresh&&S.fresh.has(i.number)?" enter":""}${i.number===S.last&&x!==S.sel?" last":""}" role="option" tabindex="0" data-x="${x}" aria-selected="${x===S.sel}">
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
const detailOpen=()=>$(".app").classList.contains("screen-detail");
// now: the grid is already showing (or the item is not on screen), so skip the wait for the grid to appear.
async function retire(it,now){
  if(!S.items.includes(it))return;
  if(!now){showGrid();await wait(260)}              // let the grid appear first
  const card=$$(".item")[S.items.indexOf(it)],box=$("#items");
  if(card&&!detailOpen()){box.classList.add("dropping");card.classList.add("drop");await wait(560);box.classList.remove("dropping")}
  const j=S.items.indexOf(it);                       // the list may have changed meanwhile
  if(j>=0){S.items.splice(j,1);if(S.sel>j)S.sel--;else if(S.sel===j)S.sel=-1;if(S.mode==="issues")S.total=Math.max(0,S.total-1)}
  renderList();
  await topUp();
}
// A finished issue (closed, merged-closed, set aside): drops from the grid at once. If its detail is open, say so and drop it when you go back.
function retireDone(it,message){
  if(!S.items.includes(it))return;
  if(detailOpen()&&S.items[S.sel]===it){it.done=true;toast(message,{action:{label:"Back to issues",fn:()=>showGrid()},ms:12000});return}
  if(message)toast(message);
  retire(it,true);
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
    S.total=Math.max(0,S.total-r.items.filter(x=>planOf()[x.number]).length);   // set-aside issues are not in this list
    S.items.push(...add);add.forEach(x=>fresh.add(x.number));S.hasNext=r.hasNext;S.endCursor=r.endCursor;
  }
  if(fresh.size){S.fresh=fresh;renderList();loadPrStates();S.fresh=null}else syncPager();
}
/* An issue closed on GitHub outside the app: every 3 minutes, while the page is in front, check the visible cards. */
let staleBusy=false;
async function staleCheck(){
  if(staleBusy||document.hidden||S.mode!=="issues"||S.loading)return;
  staleBusy=true;const rp=repo();
  try{for(const it of S.items.slice(0,9)){
    if(document.hidden||S.mode!=="issues"||repo()!==rp)break;
    const d=await api(`/api/issue?repo=${encodeURIComponent(rp)}&kind=issue&number=${it.number}`).catch(()=>null);
    if(d&&d.state==="CLOSED"&&S.items.includes(it)&&repo()===rp)retireDone(it,`Issue #${it.number} was closed on GitHub`)}
  }finally{staleBusy=false}
}
setInterval(staleCheck,18e4);
/* Auto-run: a step that is obviously next starts by itself, with a visible countdown and a Cancel button.
   - an issue with no analysis yet: the analysis, after 6 seconds
   - an analyzed issue whose open PR has no review yet: the PR review, after 3 seconds
   It is cancelled by Cancel, by leaving the issue (Home, another issue), by starting the step by hand, or when the window
   is not in front. Once cancelled, that step does not auto-run again in this session. */
S.autoOff=S.autoOff||{};
const autoKey=a=>repo()+"#"+a.what+(a.t||a.n);
function autoPlan(it){
  if(S.mode!=="issues"||planOf()[it.number]||it.state==="CLOSED"||document.hidden||S.viewTs[it.number])return null;
  const n=it.number,R=S.reports["issue"+n]?.report;
  if(S.tab!=="analysis")return null;   // the countdown sits in the analysis tab
  if(!R)return busy("issue",n)?null:{what:"issue",n,sec:6,label:"Analyzing"};
  if(R.verdict==="close")return null;
  const t=reviewTarget(it,R);
  if(!t||S.reports["pr"+t]?.report||busy("pr",t))return null;
  return {what:"pr",n,t,sec:3,label:`Reviewing PR #${t}`};
}
function cancelAuto(remember,why){
  if(!S.auto)return;clearInterval(S.auto.tm);if(remember===true)S.autoOff[autoKey(S.auto)]=true;S.auto=null;
  $$("#autoRun").forEach(e=>e.remove());if(why)toast("Auto-run stopped: "+why);
}
function autoLabel(){return `${ic("play",14)}${S.auto.label} in ${Math.max(1,Math.ceil((S.auto.end-Date.now())/1000))}s<button class="btn sm" id="autoCancel">Cancel</button>`}
function startAuto(it){
  cancelAuto();
  const plan=autoPlan(it);if(!plan||S.autoOff[autoKey(plan)])return;
  S.auto={...plan,end:Date.now()+plan.sec*1000,tm:setInterval(()=>{
    const cur=S.items[S.sel],a=S.auto,pl=cur&&autoPlan(cur);
    if(!a||!cur||cur.number!==a.n||!detailOpen())return cancelAuto();
    if(!pl||pl.what!==a.what||pl.t!==a.t)return cancelAuto(false,document.hidden?"the window was hidden":S.tab!=="analysis"?"you switched away from the Analysis tab":busy("issue",a.n)||(a.t&&busy("pr",a.t))?"another job started on it":"");
    if(Date.now()>=a.end){cancelAuto();a.what==="issue"?analyze("issue",a.n):startReview(cur,a.t);return}
    const el=$("#autoRun");if(el)el.innerHTML=autoLabel();
  },250)};
  renderDetail();
}
/* Two screens: the card grid, and one issue filling the window. Leaving an issue keeps its card marked and the grid where it was. */
function showGrid(){
  cancelAuto();const was=S.sel>=0?S.items[S.sel]:null;if(was)S.last=was.number;
  $(".app").classList.remove("screen-detail");$("#detail").classList.remove("open");S.sel=-1;
  $$(".item").forEach(r=>{r.setAttribute("aria-selected","false");r.classList.toggle("last",S.last!=null&&S.items[+r.dataset.x]?.number===S.last)});
  renderDetail();
  if(was){const box=$("#items");if(S.gscroll!=null)box.scrollTop=S.gscroll;else $(".item.last")?.scrollIntoView({block:"center"})}
  S.items.filter(i=>i.done).forEach(i=>retire(i,true));
}
// opts.tab / opts.pr: where to land. Without them an issue always opens on Analysis. Set before the first render.
async function select(x,scroll,opts){
  if(x<0||x>=S.items.length)return;opts=opts||{};const it=S.items[x],was=detailOpen();
  if(S.auto&&S.auto.n!==it.number)cancelAuto();
  if(!was||S.sel!==x){S.tab=opts.tab||"analysis";S.prView=opts.pr||null}else if(opts.tab){S.tab=opts.tab;if(opts.pr)S.prView=opts.pr}
  const split=innerWidth>=1100&&it.related.length>0;
  if(split&&S.tab==="prs"){S.tab="analysis";S.focusPr=true}      // wide screens show the PRs beside the issue
  if(!was)$$(".item")[x]?.scrollIntoView({block:"nearest"});
  S.gscroll=was?null:$("#items").scrollTop;S.last=it.number;
  $(".app").classList.add("screen-detail");S.sel=x;
  $$(".item").forEach(r=>{r.setAttribute("aria-selected",+r.dataset.x===x);r.classList.remove("last")});
  renderDetail();$("#detail").classList.add("open");watch(it);
  if(S.focusPr){S.focusPr=false;const c=$(".dpr");if(c){c.tabIndex=-1;c.scrollIntoView({block:"start"});c.focus({preventScroll:true})}}
  const rest=Promise.all([getHist("issue",it.number),...it.related.filter(p=>p.verdict).flatMap(p=>[getReport("pr",p.number),getHist("pr",p.number)])]);
  await getReport("issue",it.number);
  let early=false;
  if(S.items[S.sel]===it&&!S.reports["issue"+it.number]?.report){early=true;renderDetail();startAuto(it)}   // nothing else is needed to know the analysis is next
  await rest;
  loadCheckout(it);loadWorkflows(it);loadChat("issue",it.number);loadSince(it);
  if(S.items[S.sel]===it){renderDetail();if(!early)startAuto(it)}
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
