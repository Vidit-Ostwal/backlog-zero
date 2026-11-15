/* Usage and cost, and jumping to the item behind a row or a queue entry. */
/* ----- usage ----- */
async function loadUsage(off){
  if(off!=null)S.uOff=off;
  try{S.usage=await api(`/api/usage?offset=${S.uOff}&limit=15`)}catch{return}
  const u=S.usage;$("#spTot").textContent=money(u.cost);
  $("#spSub").textContent=u.runs?`${u.runs} analyses, average ${money(u.cost/u.runs)}`:"No analyses yet";
  if($("#umod").classList.contains("on"))drawUsage();
  loadImpactSummary();try{syncPager()}catch{}
}
const WHAT=r=>r.mode==="chat"?"Chat":r.mode==="refresh"?"Report update":r.kind==="pr"?"PR review":"Issue analysis";
function drawUsage(){
  const u=S.usage;if(!u){$("#ubody").innerHTML="<h3>Usage</h3><p>Loading…</p>";return}
  const t=u.tokens,tin=t.input+t.cache_creation+t.cache_read,share=tin?Math.round(t.cache_read/tin*100):0;
  const st=(a,b)=>`<div><b>${a}</b><small>${b}</small></div>`;
  const bk=k=>u.by_kind[k]?`${u.by_kind[k].runs} runs, ${money(u.by_kind[k].cost)}`:"none yet";
  const a=u.total_rows?u.offset+1:0,b=u.offset+u.recent.length;
  $("#ubody").innerHTML=`<h3>Usage and cost<button class="btn sm" id="uclose">Close</button></h3>
  <div class="cost">${st(money(u.cost),"Total spend")}${st(u.runs,"Analyses run")}${st(u.runs?money(u.cost/u.runs):"n/a","Average per analysis")}${st(money(u.cost_24h),"Last 24 hours")}
  ${st(tk(tin),`Tokens in, ${share}% from cache`)}${st(tk(t.output),"Tokens out")}</div>
  <p class="mut" style="margin:8px 0 0">Issues: ${bk("issue")}. Pull requests: ${bk("pr")}. Every run is counted, including re-runs. Click a row to open that item.</p>
  <table class="ut"><thead><tr><th>When</th><th>Item</th><th>What</th><th>Session</th><th class="r">Cost</th><th class="r">In</th><th class="r">Out</th><th class="r">Time</th></tr></thead><tbody>
  ${u.recent.map(r=>`<tr class="urow" tabindex="0" role="link" data-uk="${r.kind}" data-un="${r.number}" data-up="${r.parent||0}" title="Open ${r.kind==="pr"?"PR":"issue"} #${r.number}"><td>${esc(r.ts)}</td><td><span class="ulink">${r.kind==="pr"?"PR":"Issue"} #${r.number}</span>${r.label?`<div class="ulabel">${esc(r.label)}</div>`:""}</td><td>${WHAT(r)}${r.ok?"":' <span class="bad-t">failed</span>'}</td><td>${r.mode==="new"?"New session":"Same session"}</td><td class="r">${money(r.cost)}</td><td class="r">${tk((r.tokens.input||0)+(r.tokens.cache_creation||0)+(r.tokens.cache_read||0))}</td><td class="r">${tk(r.tokens.output)}</td><td class="r">${fm(r.duration_s||0)}</td></tr>`).join("")||'<tr><td colspan="8" class="mut">No runs yet.</td></tr>'}</tbody></table>
  <div class="upager"><button class="btn sm" id="uprev" ${u.offset?"":"disabled"}>Newer</button><button class="btn sm" id="unext" ${b<u.total_rows?"":"disabled"}>Older</button><span class="mut">Showing ${a} to ${b} of ${u.total_rows} runs</span></div>`;
  $("#uclose").onclick=()=>$("#umod").classList.remove("on");
  $("#uprev").onclick=()=>loadUsage(Math.max(0,S.uOff-15));$("#unext").onclick=()=>loadUsage(S.uOff+15);
}
/* open the item behind a usage row, even when it is not on the current list page */
async function jumpTo(kind,n,parent,tab){
  $("#umod").classList.remove("on");
  if(kind==="pr"&&!parent){
    parent=S.items.find(i=>i.related.some(p=>p.number===n))?.number||null;
    if(!parent){const r=await api(`/api/report?repo=${encodeURIComponent(repo())}&kind=pr&number=${n}`).catch(()=>null);parent=r?.meta?.parent_issue||null}
  }
  const issueN=kind==="issue"?n:parent;
  if(!issueN){window.open(`https://github.com/${repo()}/pull/${n}`,"_blank","noopener");return}
  let x=S.items.findIndex(i=>i.number===issueN);
  if(x<0){
    toast(`Opening issue #${issueN}…`);
    const it=await api(`/api/issue?repo=${encodeURIComponent(repo())}&kind=issue&number=${issueN}`).catch(e=>{toast(e.message);return null});
    if(!it)return;
    S.seq++;S.mode="issues";S.pin=true;S.items=[it];S.total=1;S.hasNext=false;S.page=0;S.cursors=[null];S.loading=false;S.sel=-1;renderList();x=0;
  }
  select(x,true);
  if(kind==="pr"){S.tab="prs";S.prView=n;loadChat("pr",n);loadFeedback(n);loadBranch(n)}else S.tab=tab||"analysis";
  renderDetail();
}
$("#queue").addEventListener("click",e=>{const b=e.target.closest(".qi[data-qk]");if(!b)return;$(".app").classList.remove("drawer");
  jumpTo(b.dataset.qk,+b.dataset.qn,+b.dataset.qp||null,b.dataset.qc==="1"&&b.dataset.qk==="issue"?"chat":null)});
$("#ubody").addEventListener("click",e=>{const r=e.target.closest(".urow");if(r)jumpTo(r.dataset.uk,+r.dataset.un,+r.dataset.up||null)});
$("#ubody").addEventListener("keydown",e=>{if(e.key==="Enter"){const r=e.target.closest(".urow");if(r)jumpTo(r.dataset.uk,+r.dataset.un,+r.dataset.up||null)}});
$("#spend").onclick=async()=>{await loadUsage(0);drawUsage();$("#umod").classList.add("on")};
$("#umod").onclick=e=>{if(e.target.id==="umod")$("#umod").classList.remove("on")};
