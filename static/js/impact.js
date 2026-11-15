/* What was analyzed and what came out of it. */
/* ----- impact: what was analyzed and what came out of it ----- */
S.impact=null;S.iDays=0;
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
function drawImpact(loading){
  const d=S.impact;if(!d){$("#ibody").innerHTML="<h3>Impact<button class=\"btn sm\" id=\"iclose\">Close</button></h3><p>Could not load the numbers.</p>";$("#iclose").onclick=()=>$("#imod").classList.remove("on");return}
  const A=d.analyzed,X=d.actions,O=d.outcomes,st=(v,l,sub)=>`<div><b>${v}</b><small>${l}</small>${sub?`<small>${sub}</small>`:""}</div>`;
  const rng=[[0,"All time"],[30,"30 days"],[7,"7 days"]].map(([v,l])=>`<button class="${S.iDays===v?"on":""}" data-idays="${v}">${l}</button>`).join("");
  const max=Math.max(1,...d.daily.map(x=>x.issues+x.prs));
  $("#ibody").innerHTML=`<h3>Impact<button class="btn sm" id="iclose">Close</button></h3>
   <div class="seg2" role="group" aria-label="Time range">${rng}</div>
   <h4 class="ih">Analyzed here</h4>
   <div class="cost">${st(A.issues,"Issues analyzed",`${A.issue_runs} runs`)}${st(A.prs,"PRs reviewed",`${A.pr_runs} runs`)}${st(A.chats,"Chat replies")}${st(A.updates,"Report updates")}</div>
   <h4 class="ih">Done from this app</h4>
   <div class="cost">${st(X.closed.total,"Issues closed",`${X.closed.not_planned} not planned, ${X.closed.duplicate} duplicate, ${X.closed.completed} completed`)}${st(X.approved,"PRs approved")}${st(X.commented,"Review comments posted")}${st(X.changes_requested,"Changes requested")}${st(X.workflows,"Workflow runs approved")}${st(X.branches,"Branches updated")}${st(X.prs_closed,"PRs closed")}${st(X.labels,"Labels added")}</div>
   <h4 class="ih">Resolved on GitHub after we analyzed it</h4>
   ${O?`<div class="cost">${st(O.issues_closed,"Issues closed",`${O.completed} completed, ${O.not_planned} not planned${O.duplicate?`, ${O.duplicate} duplicate`:""}`)}${st(O.closed_from_app,"of those closed from this app")}${st(O.prs_merged,"PRs merged",O.merged_after_approval?`${O.merged_after_approval} approved here`:"")}${st(O.prs_closed,"PRs closed without merging")}</div>
     <p class="mut" style="margin:6px 0 0;font-size:12.5px">Counted when GitHub shows an item closed or merged after its first analysis here. Merging happens on GitHub; this app has no merge button.</p>`
     :`<p class="mut">${loading?"Checking GitHub…":"No analyzed items yet."}</p>`}
   <h4 class="ih">Last 14 days</h4>
   <div class="bars" role="img" aria-label="Analyses per day, issues and PRs">${d.daily.map(x=>`<div class="bcol" title="${x.date}: ${x.issues} issue and ${x.prs} PR analyses, ${x.actions} actions"><div class="bplot"><div class="bseg" style="height:${Math.round(x.prs/max*100)}%;background:var(--human)"></div><div class="bseg" style="height:${Math.round(x.issues/max*100)}%;background:var(--accent)"></div></div><div class="blab">${x.date.slice(8)}</div></div>`).join("")}</div>
   <div class="mut" style="font-size:12.5px;margin-top:6px"><span style="color:var(--accent)">&#9632;</span> issue analyses &nbsp; <span style="color:var(--human)">&#9632;</span> PR reviews. Model cost in this range: ${money(d.cost)}.</div>`;
  $("#iclose").onclick=()=>$("#imod").classList.remove("on");
  $$("[data-idays]").forEach(b=>b.onclick=()=>openImpact(+b.dataset.idays));
}
$("#impact").onclick=()=>openImpact(S.iDays);
$("#imod").onclick=e=>{if(e.target.id==="imod")$("#imod").classList.remove("on")};
