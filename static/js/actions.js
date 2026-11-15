/* Everything that changes GitHub (always previewed and confirmed): close, review, labels, workflows, branch update. */
/* ----- GitHub actions (always previewed and confirmed) ----- */
function actionModal(o){
  return new Promise(resolve=>{
    const m=$("#gmod");
    $("#gbody").innerHTML=`<h3>${esc(o.title)}</h3><p class="mut" style="margin:0 0 12px;white-space:pre-wrap">${esc(o.intro)}</p>
    ${o.reasons?`<label class="mut" style="display:block;margin-bottom:4px">Reason</label><select id="greason">${o.reasons.map(r=>`<option value="${r[0]}" ${r[0]===o.reason?"selected":""}>${r[1]}</option>`).join("")}</select>`:""}
    ${o.noText?"":`<label class="mut" style="display:block;margin:12px 0 4px">${esc(o.label)}${o.optional?" (optional)":""}</label>
    <textarea id="gtext" rows="9">${esc(o.text||"")}</textarea>`}
    <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:14px"><button class="btn" id="gno">Cancel</button><button class="btn primary" id="gyes">${esc(o.confirm)}</button></div>`;
    m.classList.add("on");
    const done=v=>{m.classList.remove("on");resolve(v)};
    $("#gno").onclick=()=>done(null);
    $("#gyes").onclick=()=>{const t=$("#gtext")?.value||"";if(!o.optional&&!o.noText&&!t.trim()){toast("Write a comment first");return}done({text:t,reason:$("#greason")?.value})};
    m.onclick=e=>{if(e.target===m)done(null)};
    ($("#gtext")||$("#gyes")).focus();
  });
}
async function loadActions(){try{S.actions=await api(`/api/actions?repo=${encodeURIComponent(repo())}&kind=issue`)}catch{}}
const post=(path,body)=>api(path,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
async function closeIssue(it,R){
  const r=await actionModal({title:`Close issue #${it.number}`,intro:`This closes the issue on GitHub as ${S.user||"you"} and posts the comment below. Edit it first if you like.`,
    reasons:[["not_planned","Not planned"],["duplicate","Duplicate"],["completed","Completed"]],reason:R.close_reason&&R.close_reason!=="none"?R.close_reason:"not_planned",
    label:"Closing comment",optional:true,text:R.reply_draft||"",confirm:"Close issue"});
  if(!r)return;
  try{await post("/api/github/close-issue",{repo:repo(),number:it.number,reason:r.reason,comment:r.text});
    pollEvents();loadActions();
    const i=S.items.indexOf(it);if(i>=0){S.items.splice(i,1);S.total=Math.max(0,S.total-1);renderList();S.sel=-1;if(S.items.length)select(Math.min(i,S.items.length-1));else renderDetail()}
  }catch(e){toast(e.message)}
}
// A line for the confirmation windows when CI is not green. It warns; it does not block.
function ciWarn(n){const c=S.ci[n];if(!c||c.state==="success"||c.state==="none")return"";
  return "\n\nHeads up: "+(c.state==="failure"?`CI is failing (${c.failing.slice(0,3).join(", ")}).`:c.state==="waiting"?"CI has not run yet because its workflows wait for your approval.":"CI is still running.");}
async function postReview(n,action){
  const pr=S.reports["pr"+n]?.report;if(!pr)return;
  const L={approve:["Approve","Approve PR #"+n],request_changes:["Request changes","Request changes on PR #"+n]}[action];
  const r=await actionModal({title:L[1],intro:`This posts a GitHub review on PR #${n} as ${S.user||"you"}. It can't be undone from here. Edit the text first if you like.${action==="approve"?ciWarn(n):""}`,
    label:"Review comment",optional:action==="approve",text:pr.review_comment||"",confirm:L[0]});
  if(!r)return;
  try{await post("/api/github/review",{repo:repo(),number:n,action,body:r.text});pollEvents();await loadActions();renderDetail()}
  catch(e){toast(e.message)}
}
async function loadWorkflows(it){
  await Promise.all(it.related.filter(p=>p.state==="OPEN").map(async p=>{
    S.wf[p.number]=await api(`/api/workflows?repo=${encodeURIComponent(repo())}&kind=pr&number=${p.number}`).catch(()=>null)}));
  if(S.items[S.sel]===it)renderDetail();
}
async function approveWorkflows(n){
  const p=S.items[S.sel]?.related.find(x=>x.number===n),w=S.wf[n];if(!p||!w)return;
  const names=[...new Set(w.runs.map(r=>r.name))],rep=S.reports["pr"+n],warns=[];
  if(!rep?.report)warns.push("You have not analyzed this PR yet.");else if(moved(p,rep))warns.push("The PR has new commits since the last review.");
  if(p.gate&&!p.gate.passes)warns.push(`It is over the ${p.gate.limit}-line size gate.`);
  const r=await actionModal({title:`Approve and run workflows for PR #${n}`,noText:true,confirm:"Approve and run",
    intro:`This lets GitHub run ${w.runs.length} workflow run${w.runs.length>1?"s":""} (${names.join(", ")}) on commit ${w.head.slice(0,9)} as ${S.user||"you"}. The PR author's code will execute in CI, so approve only after you have looked at the changes.${warns.length?"\n\nHeads up: "+warns.join(" "):""}`});
  if(!r)return;
  try{const d=await post("/api/github/approve-workflows",{repo:repo(),number:n,head:w.head});
    pollEvents();await loadActions();await loadWorkflows(S.items[S.sel]);loadCI(n)}
  catch(e){toast(e.message)}
}
async function closePr(n){
  const pr=S.reports["pr"+n]?.report;if(!pr)return;
  const r=await actionModal({title:`Close PR #${n} without merging`,intro:`This closes the PR on GitHub as ${S.user||"you"} and posts the comment below. Edit it first if you like.`,
    label:"Closing comment",optional:true,text:pr.review_comment||"",confirm:"Close PR"});
  if(!r)return;
  try{await post("/api/github/close-pr",{repo:repo(),number:n,comment:r.text});pollEvents();await loadActions();renderDetail()}catch(e){toast(e.message)}
}
async function sendConflictNote(n){
  const rb=S.reports["pr"+n]?.meta?.rebase;if(!rb||!rb.comment)return;
  const r=await actionModal({title:`Tell the author of PR #${n} about the conflict`,label:"Comment",text:rb.comment,confirm:"Post comment",
    intro:`This posts a comment on the PR on GitHub as ${S.user||"you"}. It does not approve or request changes. Edit it first if you like.`});
  if(!r)return;
  try{await post("/api/github/review",{repo:repo(),number:n,action:"comment",body:r.text});pollEvents();await loadActions();renderDetail()}catch(e){toast(e.message)}
}

/* ----- suggested labels (an action the maintainer confirms) ----- */
function labelsHTML(kind,n,R,current){
  const done=new Set(S.actions.filter(a=>a.action==="label"&&a.kind===kind&&a.number===n).flatMap(a=>a.labels||[])),have=new Set(current||[]);
  const list=((R&&R.suggested_labels)||[]).filter(x=>!have.has(x.label)&&!done.has(x.label));
  if(!list.length)return"";
  return `<div class="sugl"><div class="nh">Suggested labels</div>${list.map(x=>`<div class="sugi"><span class="bdg human">${esc(x.label)}</span><span class="sugr">${mdLite(x.reason)}</span><button class="btn sm" data-addlabel="${kind}:${n}:${esc(x.label)}">Add label</button></div>`).join("")}</div>`;
}
async function addLabel(kind,n,label){
  const it=S.items[S.sel],R=kind==="issue"?S.reports["issue"+n+(S.viewTs[n]?"@"+S.viewTs[n]:"")]?.report:S.reports["pr"+n]?.report;
  const why=(R?.suggested_labels||[]).find(x=>x.label===label)?.reason||"",what=kind==="pr"?"PR":"issue";
  const r=await actionModal({title:`Add the label \u201c${label}\u201d to ${what} #${n}`,noText:true,confirm:"Add label",
    intro:`This adds the label to the ${what} on GitHub as ${S.user||"you"}.${why?`\n\nWhy: ${why}`:""}`});
  if(!r)return;
  try{await post("/api/github/label",{repo:repo(),kind,number:n,labels:[label]});pollEvents();await loadActions();
    if(kind==="issue"&&it&&it.number===n&&!it.labels.includes(label)){it.labels.push(label);renderList()}
    renderDetail()}catch(e){toast(e.message)}
}

/* ----- update a PR's branch with its base branch ----- */
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function loadPrStates(){   // review decision and "behind main" badges arrive after the list, so they can never break it
  const nums=[...new Set(S.items.flatMap(i=>i.related.filter(p=>p.state==="OPEN").map(p=>p.number)))];
  if(!nums.length)return;
  const seq=S.seq,d=await api(`/api/pr-states?repo=${encodeURIComponent(repo())}&numbers=${nums.join(",")}`).catch(()=>null);
  if(!d||seq!==S.seq)return;
  S.items.forEach(i=>i.related.forEach(p=>{const x=d[p.number];if(x){p.decision=x.decision;p.merge_state=x.merge_state}}));
  if(S.sel>=0)renderDetail();
}
async function loadCI(n){
  clearTimeout(S.ciTimer[n]);
  S.ci[n]=await api(`/api/pr-ci?repo=${encodeURIComponent(repo())}&kind=pr&number=${n}`).catch(()=>null);
  if(S.prView===n)renderDetail();
  // keep looking while the CI of the open PR is still running
  if(S.prView===n&&S.ci[n]?.state==="pending")S.ciTimer[n]=setTimeout(()=>S.prView===n&&loadCI(n),30000);
  return S.ci[n];
}
async function loadCIAuto(){S.ciAuto[repo()]=(await api(`/api/ci-auto?repo=${encodeURIComponent(repo())}&kind=pr&number=0`).catch(()=>({}))).enabled||false}
async function toggleCIAuto(){
  const on=!S.ciAuto[repo()];
  if(on){const r=await actionModal({title:`Let ${CFG.app_name||"this app"} approve CI for ${repo()}`,noText:true,confirm:"Turn on",
    intro:`Pull requests from first-time contributors cannot run CI until a maintainer approves it. With this on, the app approves those workflows itself, so it can tell you whether CI is green, and it checks again every few minutes.\n\nApproving runs the author's code in GitHub Actions, so it only does that when all of these hold:\n- the PR was reviewed here, and the commit has not changed since\n- the review does not recommend closing\n- the PR is under the size gate\n- the PR does not change files under .github/\n\nEach approval is written to the audit log and shown in the bell. You can turn this off at any time.`});
    if(!r)return}
  S.ciAuto[repo()]=(await post("/api/ci-auto",{repo:repo(),enabled:on}).catch(e=>{toast(e.message);return{enabled:!on}})).enabled;
  toast(S.ciAuto[repo()]?"Automatic CI approval is on":"Automatic CI approval is off");renderDetail();
  if(S.ciAuto[repo()])setTimeout(()=>S.items[S.sel]&&S.prView&&loadCI(S.prView),8000);
}
async function loadBranch(n){
  S.branch[n]=await api(`/api/pr-branch?repo=${encodeURIComponent(repo())}&kind=pr&number=${n}`).catch(()=>null);
  if(S.prView===n)renderDetail();return S.branch[n];
}
async function refreshRelated(it){
  const r=await api(`/api/issue-related?repo=${encodeURIComponent(repo())}&kind=issue&number=${it.number}`).catch(()=>null);
  if(r){it.related=r;if(S.items[S.sel]===it){renderDetail();loadSince(it)}}
}
// Bring the branch up to date, wait for GitHub to finish, then approve. Stops before approving if the update fails.
async function updateAndApprove(method,n){
  const it=S.items[S.sel],p=it?.related.find(x=>x.number===n),bi=S.branch[n],pr=S.reports["pr"+n]?.report;if(!p||!bi||!pr)return;
  const rb=method==="rebase";
  const r=await actionModal({title:`${rb?"Rebase on":"Update with"} ${bi.base} and approve PR #${n}`,confirm:rb?"Rebase and approve":"Update and approve",label:"Approval comment",optional:true,text:pr.review_comment||"",
    intro:`Two steps, as ${S.user||"you"}:\n1. ${rb?`Rebase the branch on ${bi.base}. This rewrites the author's commits with a force push, so their local copy must be reset.`:`Merge ${bi.base} into the branch. This adds one merge commit that the author has to pull.`}${bi.fork?" The PR comes from a fork and the author allowed maintainers to edit it.":""}\n2. Approve the PR once GitHub has finished.\n\nThe branch is ${bi.behind} commit${bi.behind===1?"":"s"} behind and is at ${bi.head.slice(0,9)} now. If the update fails, nothing is approved.${ciWarn(n)}`});
  if(!r)return;
  try{await post("/api/github/update-branch",{repo:repo(),number:n,method,head:bi.head});pollEvents();
    let moved=false;
    for(let i=0;i<12&&!moved;i++){await sleep(2500);const nb=await loadBranch(n);moved=!!nb&&nb.head!==bi.head}
    await refreshRelated(it);loadCI(n);
    if(!moved){toast("GitHub is still updating the branch, so the approval was not sent. Approve once it finishes.");return}
    await post("/api/github/review",{repo:repo(),number:n,action:"approve",body:r.text});pollEvents();await loadActions();renderDetail();toast("Branch updated and PR approved")
  }catch(e){toast(e.message)}
}
async function updateBranch(method,n){
  const it=S.items[S.sel],p=it?.related.find(x=>x.number===n),bi=S.branch[n];if(!p||!bi)return;
  const rb=method==="rebase",plural=bi.behind===1?"":"s";
  const r=await actionModal({title:`${rb?"Rebase":"Update"} PR #${n} ${rb?"on":"with"} ${bi.base}`,noText:true,confirm:rb?"Rebase the branch":"Update the branch",
    intro:`This changes the author's branch on GitHub as ${S.user||"you"}. It is ${bi.behind} commit${plural} behind ${bi.base}.\n\n`
      +(rb?`Rebase rewrites the author's commits with a force push. Their commit ids change, so their local copy must be reset. GitHub refuses it if there are conflicts.`
           :`Update adds one merge commit from ${bi.base} to the branch. The author has to pull it before pushing more.`)
      +(bi.fork?"\n\nThis PR comes from a fork, and the author allowed maintainers to edit it.":"")
      +`\n\nIt is at commit ${bi.head.slice(0,9)} now. Earlier reviews and CI results will be out of date afterwards.`});
  if(!r)return;
  try{await post("/api/github/update-branch",{repo:repo(),number:n,method,head:bi.head});pollEvents();loadActions();
    for(let i=0;i<10;i++){await sleep(2500);const nb=await loadBranch(n);if(nb&&nb.head!==bi.head){await refreshRelated(it);loadCI(n);break}}   // GitHub updates in the background
  }catch(e){toast(e.message)}
}
