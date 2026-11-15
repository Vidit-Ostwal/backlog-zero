/* Impact: what was looked at, what was done from here, and what came of it on GitHub. Four short views instead of one wall of numbers. */
S.impact=null;S.iDays=0;S.iTab="overview";
async function loadImpactSummary(){
  try{const d=await api("/api/stats?days=0&outcomes=0"),a=d.analyzed,n=a.issues+a.prs;
    $("#imTot").textContent=n;$("#imSub").textContent=n?`${a.issues} issue${a.issues===1?"":"s"}, ${a.prs} PR${a.prs===1?"":"s"}${d.actions.closed.total?`, ${d.actions.closed.total} closed here`:""}`:"Nothing analyzed yet"}catch{}
}
async function openImpact(days){
  if(days!=null)S.iDays=days;
  $("#imod").classList.add("on");
  S.impact=await api(`/api/stats?days=${S.iDays}&outcomes=0`).catch(()=>null);drawImpact(true);
  const full=await api(`/api/stats?days=${S.iDays}&outcomes=1`).catch(()=>null);   // asks GitHub, so it can take a moment
  if(full&&$("#imod").classList.contains("on")){S.impact=full;drawImpact(false)}
}
const IRANGE={0:"all time",30:"the last 30 days",7:"the last 7 days"};
const pl=(n,w)=>`${n} ${w}${n===1?"":"s"}`;
// A ledger: a label, a note, a count and a bar that shows its share of the largest row.
function iledger(rows){
  const max=Math.max(1,...rows.map(r=>r[1]));
  return `<div class="iled">${rows.map(([l,n,note])=>`<div class="ir${n?"":" zero"}"><span class="il">${l}${note?`<small>${note}</small>`:""}</span><span class="ib"><i style="width:${Math.round(n/max*100)}%"></i></span><b>${n}</b></div>`).join("")}</div>`;
}
function iOverview(d,loading){
  const A=d.analyzed,X=d.actions,O=d.outcomes,looked=A.issues+A.prs,resolved=O?O.issues_closed+O.prs_merged+O.prs_closed:null;
  const sentence=looked?`In ${IRANGE[S.iDays]} you looked at ${pl(A.issues,"issue")} and ${pl(A.prs,"PR")} here and acted on ${X.items}.${O?` ${resolved} ${resolved===1?"was":"were"} closed or merged on GitHub afterwards.`:""}`:`Nothing was analyzed in ${IRANGE[S.iDays]}.`;
  const max=Math.max(1,...d.daily.map(x=>x.issues+x.prs));
  const stage=(n,l,sub,cls)=>`<div class="ist ${cls||""}"><b>${n==null?"…":n}</b><span>${l}</span><small>${sub}</small></div>`;
  return `<p class="ihead">${sentence}</p>
   <div class="ipipe">${stage(looked,"Looked at",`${A.issue_runs+A.pr_runs} analysis runs`)}<i aria-hidden="true"></i>${stage(X.items,"Acted on from here",`${pl(Object.values({a:X.approved,b:X.commented,c:X.changes_requested,d:X.closed.total,e:X.prs_closed,f:X.merged,g:X.auto_merge}).reduce((p,c)=>p+c,0),"decision")}`)}<i aria-hidden="true"></i>${stage(resolved,"Resolved on GitHub",O?`${O.issues_closed} issues, ${O.prs_merged} PRs merged`:loading?"Checking GitHub…":"No analyzed items yet","res")}</div>
   <div class="ichart"><div class="ich"><b>Analyses per day</b><span><i style="background:var(--accent)"></i>Issues<i style="background:var(--human)"></i>PRs</span></div>
   <div class="bars" role="img" aria-label="Analyses per day, issues and PRs">${d.daily.map(x=>`<div class="bcol" title="${x.date}: ${pl(x.issues,"issue analysis")}, ${pl(x.prs,"PR analysis")}, ${pl(x.actions,"action")}"><div class="bplot"><div class="bseg" style="height:${Math.round(x.prs/max*100)}%;background:var(--human)"></div><div class="bseg" style="height:${Math.round(x.issues/max*100)}%;background:var(--accent)"></div></div><div class="blab">${x.date.slice(8)}</div></div>`).join("")}</div></div>`;
}
function iAnalysis(d){
  const A=d.analyzed;
  return `<p class="ihead">${money(d.cost)} of model cost in ${IRANGE[S.iDays]}.</p>`+iledger([
    ["Issues analyzed",A.issues,pl(A.issue_runs,"run")],["PRs reviewed",A.prs,pl(A.pr_runs,"run")],["Chat replies",A.chats,"messages you sent to Claude"],["Report updates",A.updates,"after a conversation"]]);
}
function iActions(d){
  const X=d.actions,c=X.closed;
  const rows=[["Approved",X.approved,"PRs"],["Changes requested",X.changes_requested,""],["Review comments",X.commented,""],["Auto-merge enabled",X.auto_merge,"merges when checks pass"],["Merged",X.merged,"from here"],
    ["Issues closed",c.total,`${c.not_planned} not planned, ${c.duplicate} duplicate, ${c.completed} completed`],["PRs closed",X.prs_closed,"without merging"],
    ["Workflow runs approved",X.workflows,""],["Branches updated",X.branches,""],["Labels added",X.labels,""]];
  return `<p class="ihead">${pl(rows.reduce((p,r)=>p+r[1],0),"action")} sent to GitHub in ${IRANGE[S.iDays]}, each one confirmed by you.</p>`+iledger(rows);
}
function iResults(d,loading){
  const O=d.outcomes;
  if(!O)return `<p class="ihead">${loading?"Checking GitHub…":"No analyzed items yet."}</p>`;
  return `<p class="ihead">What GitHub shows closed or merged after its first analysis here.</p>`+iledger([
    ["Issues closed",O.issues_closed,`${O.completed} completed, ${O.not_planned} not planned${O.duplicate?`, ${O.duplicate} duplicate`:""}`],["Closed from this app",O.closed_from_app,"of those issues"],
    ["PRs merged",O.prs_merged,O.merged_after_approval?`${O.merged_after_approval} approved here`:""],["PRs closed without merging",O.prs_closed,""]])
    +`<p class="mut" style="margin:10px 0 0;font-size:12.5px">Checked ${O.checked} of ${O.of} analyzed items.</p>`;
}
function drawImpact(loading){
  const d=S.impact,close=()=>$("#imod").classList.remove("on");
  if(!d){$("#ibody").innerHTML=`<h3>Impact<button class="btn sm" id="iclose">Close</button></h3><p>Could not load the numbers.</p>`;$("#iclose").onclick=close;return}
  const X=d.actions,nAct=X.approved+X.changes_requested+X.commented+X.auto_merge+X.merged+X.closed.total+X.prs_closed+X.workflows+X.branches+X.labels;
  const tabs=[["overview","Overview",""],["analysis","Analysis",d.analyzed.issues+d.analyzed.prs],["actions","Actions",nAct],["results","Results",d.outcomes?d.outcomes.issues_closed+d.outcomes.prs_merged+d.outcomes.prs_closed:""]];
  const rng=[[0,"All time"],[30,"30 days"],[7,"7 days"]].map(([v,l])=>`<button class="${S.iDays===v?"on":""}" data-idays="${v}">${l}</button>`).join("");
  const body={overview:iOverview,analysis:iAnalysis,actions:iActions,results:iResults}[S.iTab](d,loading);
  $("#ibody").innerHTML=`<h3>Impact<button class="btn sm" id="iclose">Close</button></h3>
   <div class="itop"><div class="tabs itabs" role="tablist">${tabs.map(([k,l,n])=>`<button class="tab" role="tab" data-itab="${k}" aria-selected="${S.iTab===k}">${l}${n!==""?`<span class="ct">${n}</span>`:""}</button>`).join("")}</div>
   <div class="seg2" role="group" aria-label="Time range">${rng}</div></div>
   <div class="ibodyin">${body}</div>`;
  $("#iclose").onclick=close;
  $$("[data-idays]").forEach(b=>b.onclick=()=>openImpact(+b.dataset.idays));
  $$("[data-itab]").forEach(b=>b.onclick=()=>{S.iTab=b.dataset.itab;drawImpact(false)});
}
$("#impact").onclick=()=>openImpact(S.iDays);
$("#imod").onclick=e=>{if(e.target.id==="imod")$("#imod").classList.remove("on")};
