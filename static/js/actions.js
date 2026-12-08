/* Everything that changes GitHub (always previewed and confirmed): close, review, labels, workflows, branch update. */
/* ----- GitHub actions (always previewed and confirmed) ----- */
function actionModal(o){
  return new Promise(resolve=>{
    const m=$("#gmod");
    $("#gbody").innerHTML=`<h3>${esc(o.title)}</h3><p class="mut" style="margin:0 0 12px;white-space:pre-wrap">${esc(o.intro)}</p>
    ${o.reasons?`<label class="mut" style="display:block;margin-bottom:4px">${esc(o.reasonLabel||"Reason")}</label><select id="greason">${o.reasons.map(r=>`<option value="${r[0]}" ${r[0]===o.reason?"selected":""}>${r[1]}</option>`).join("")}</select>`:""}
    ${o.noText?"":`<label class="mut" style="display:block;margin:12px 0 4px">${esc(o.label)}${o.optional?" (optional)":""}</label>
    <textarea id="gtext" rows="9">${esc(o.text||"")}</textarea>`}
    <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:14px"><button class="btn" id="gno">Cancel</button><button class="btn ${o.danger?"danger":"primary"}" id="gyes">${esc(o.confirm)}</button></div>`;
    m.classList.add("on");
    const done=v=>{m.classList.remove("on");resolve(v)};
    $("#gno").onclick=()=>done(null);
    $("#gyes").onclick=()=>{const t=$("#gtext")?.value||"";if(!o.optional&&!o.noText&&!t.trim()){toast(`Write the ${(o.label||"comment").toLowerCase()} first.`,{kind:"error"});return}done({text:t,reason:$("#greason")?.value})};
    if(o.confirmFor)$("#greason").onchange=e=>{$("#gyes").textContent=o.confirmFor[e.target.value]||o.confirm};
    m.onclick=e=>{if(e.target===m)done(null)};
    ($("#gtext")||$("#gyes")).focus();
  });
}
async function loadActions(){try{S.actions=await api(`/api/actions?repo=${encodeURIComponent(repo())}&kind=issue`)}catch{}}
/* ----- a human action shown as progress on its own button -----
   The button fills as each step finishes, shows the step it is on, and turns green when the last one is done. */
const ACTS={};
const actGroup=k=>k.split(":").slice(0,2).join(":");
function abtn(key,label,attrs="",cls="",title=""){
  const a=ACTS[key],other=!a&&Object.keys(ACTS).some(k=>k!==key&&actGroup(k)===actGroup(key));
  const inner=a?`${a.state==="run"?'<span class="spin"></span>':ic(a.state==="done"?"check":"x",14)}<span class="al">${esc(a.label)}</span>`:`<span class="al">${esc(label)}</span>`;
  return `<button class="btn actb ${cls}${a?" "+a.state:""}" data-act="${esc(key)}" style="--p:${a?a.pct:0}%;--t:${a?a.t:".4s"}" ${attrs} ${other||a?.state==="run"?"disabled":""} ${title?`title="${esc(title)}"`:""}>${inner}</button>`;
}
function setAct(key,a){
  ACTS[key]=a;
  $$("[data-act]").forEach(el=>{
    if(el.dataset.act===key){
      el.classList.remove("run","done","fail");el.classList.add(a.state);el.style.setProperty("--t",a.t);el.style.setProperty("--p",a.pct+"%");
      el.innerHTML=`${a.state==="run"?'<span class="spin"></span>':ic(a.state==="done"?"check":"x",14)}<span class="al">${esc(a.label)}</span>`;el.disabled=a.state==="run";
    }else if(actGroup(el.dataset.act)===actGroup(key))el.disabled=true;   // one action at a time per item
  });
}
// steps: [[label while running, async function, done wording, noun for an error message]]. The bar creeps through the current step and jumps when it finishes.
// Resolves true when every step finished (green button + a toast saying doneLabel), false after an error toast that says what was and was not sent.
const cap=t=>t.charAt(0).toUpperCase()+t.slice(1);
async function runSteps(key,steps,doneLabel){
  const n=steps.length,done=[];let i=0;
  try{
    for(;i<n;i++){
      setAct(key,{state:"run",label:steps[i][0],pct:(i+.9)/n*100,t:"9s"});
      await steps[i][1]();done.push(steps[i][2]||steps[i][0]);
      setAct(key,{state:"run",label:steps[i][0],pct:(i+1)/n*100,t:".35s"});
      if(i<n-1)await sleep(150);
    }
    setAct(key,{state:"done",label:doneLabel,pct:100,t:".3s"});toast(doneLabel,{kind:"ok"});await sleep(1300);
  }catch(e){
    const rest=steps.slice(i+1).map(x=>x[3]||x[0].toLowerCase()),sent=e&&e.sent;
    if(sent)done.push(steps[i][2]||steps[i][0]);
    const m=(e&&e.message)||"Something went wrong.";
    toast(done.length?`${cap(done.join(", "))}${sent?". ":`, but ${steps[i][3]||steps[i][0].toLowerCase()} failed: `}${m}${rest.length?` Not sent: ${rest.join(", ")}.`:""}`:`Nothing was sent: ${m}`,{kind:"error"});
    setAct(key,{state:"fail",label:"Did not finish",pct:ACTS[key]?.pct||0,t:".2s"});await sleep(1600);delete ACTS[key];renderDetail();return false}
  delete ACTS[key];renderDetail();return true;
}
// Same idea for buttons that are not progress buttons: text while it runs, back to normal after.
function busyBtn(sel,text){const b=$(sel);if(!b)return()=>{};const h=b.innerHTML;b.disabled=true;b.textContent=text;return()=>{if(b.isConnected){b.innerHTML=h;b.disabled=false}}}
const who=()=>S.user||"you",NOUNDO=" This can't be undone from here.";
const retireIt=(it,msg)=>typeof retireDone==="function"?retireDone(it,msg):retire(it);
const post=(path,body)=>api(path,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
// The close button says what it does: GitHub shows "completed" and "not planned" closes differently.
const CLOSE_ACT={completed:"Mark as completed",duplicate:"Close as duplicate",not_planned:"Close as not planned"};
const CLOSE_DONE={completed:"marked as completed",duplicate:"closed as a duplicate",not_planned:"closed as not planned"};
async function closeIssue(it,R,reason){
  reason=reason||closeReason(R);
  const r=await actionModal({title:`Close issue #${it.number}`,intro:`This closes issue #${it.number} on GitHub as ${who()} and posts the comment below.${NOUNDO} Edit the comment first if you like.`,danger:true,
    reasons:[["not_planned","Not planned"],["duplicate","Duplicate"],["completed","Completed"]],reason,
    label:"Closing comment",optional:false,text:closeText(it,R,reason),confirm:CLOSE_ACT[reason],confirmFor:CLOSE_ACT});
  if(!r)return;
  const msg=`Issue #${it.number} ${CLOSE_DONE[r.reason]||"closed"}`;
  const ok=await runSteps(`issue:${it.number}:close`,[["Closing",async()=>{await post("/api/github/close-issue",{repo:repo(),number:it.number,reason:r.reason,comment:r.text})},"Issue closed","closing the issue"]],msg);
  if(!ok)return;
  pollEvents();loadActions();retireIt(it,msg);
}
// A line for the confirmation windows when CI is not green. It warns; it does not block.
function ciWarn(n){const c=S.ci[n];if(!c||c.state==="success"||c.state==="none")return"";
  return "\n\nHeads up: "+(c.state==="failure"?`CI is failing (${c.failing.slice(0,3).join(", ")}).`:c.state==="waiting"?"CI has not run yet because its workflows wait for your approval.":"CI is still running.");}
async function postReview(n,action,plain){
  if(action==="request_changes"&&!plain&&S.reports["pr"+n]?.meta?.session_id)return startInline(n);   // reviewed: comments on lines, drafted by Claude
  const pr=S.reports["pr"+n]?.report||{},ap=action==="approve";
  const L={approve:["Approve","Approve PR #"+n],request_changes:["Request changes","Request changes on PR #"+n]}[action];
  const r=await actionModal({title:L[1],intro:`This posts ${ap?"an approving":"a change-requesting"} review on PR #${n} on GitHub as ${who()}.${NOUNDO}${ap?ciWarn(n):""}\n\nEdit the review comment first if you like.`,danger:!ap,
    label:"Review comment",optional:ap,text:pr.review_comment||"",confirm:L[0]});
  if(!r)return;
  const ok=await runSteps(`pr:${n}:${action}`,[[ap?"Approving":"Requesting changes",async()=>{await post("/api/github/review",{repo:repo(),number:n,action,body:r.text});pollEvents()},ap?"Approved":"Changes requested","the review"]],ap?`PR #${n} approved`:`Changes requested on PR #${n}`);
  if(ok){await loadActions();renderDetail()}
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
  const r=await actionModal({title:`Approve workflow runs for PR #${n}`,noText:true,confirm:"Approve workflow runs",
    intro:`This approves ${w.runs.length} workflow run${w.runs.length>1?"s":""} (${names.join(", ")}) on commit ${w.head.slice(0,9)} on GitHub as ${who()}.${NOUNDO} The PR author's code will execute in CI, so approve only after you have looked at the changes.${warns.length?"\n\nHeads up: "+warns.join(" "):""}`});
  if(!r)return;
  const ok=await runSteps(`pr:${n}:wf`,[["Approving runs",async()=>{await post("/api/github/approve-workflows",{repo:repo(),number:n,head:w.head});pollEvents()},"Workflow runs approved","approving the workflow runs"]],`Workflow runs approved on PR #${n}`);
  if(ok){await loadActions();await loadWorkflows(S.items[S.sel]);loadCI(n)}
}
async function closePr(n){
  const pr=S.reports["pr"+n]?.report||{};
  const r=await actionModal({title:`Close PR #${n} without merging`,intro:`This closes PR #${n} on GitHub as ${who()} and posts the comment below.${NOUNDO} Edit the comment first if you like.`,danger:true,
    label:"Closing comment",optional:true,text:pr.review_comment||"",confirm:"Close PR"});
  if(!r)return;
  const ok=await runSteps(`pr:${n}:close`,[["Closing",async()=>{await post("/api/github/close-pr",{repo:repo(),number:n,comment:r.text});pollEvents()},"PR closed","closing the PR"]],`PR #${n} closed`);
  if(ok){await loadActions();renderDetail()}
}
async function sendConflictNote(n){
  const rb=S.reports["pr"+n]?.meta?.rebase;if(!rb||!rb.comment)return;
  const r=await actionModal({title:`Comment on PR #${n} about the conflict`,label:"Comment to the author",text:rb.comment,confirm:"Post comment",
    intro:`This posts a comment on PR #${n} on GitHub as ${who()}. It does not approve or request changes. Edit the comment first if you like.`});
  if(!r)return;
  const back=busyBtn(`[data-conflict="${n}"]`,"Posting\u2026");
  const ok=await runSteps(`pr:${n}:note`,[["Posting",async()=>{await post("/api/github/review",{repo:repo(),number:n,action:"comment",body:r.text});pollEvents()},"Comment posted","posting the comment"]],`Comment posted on PR #${n}`);
  back();if(ok){await loadActions();renderDetail()}
}

/* ----- suggested labels (an action the maintainer confirms) ----- */
function labelsHTML(kind,n,R,current){
  const done=new Set(S.actions.filter(a=>a.action==="label"&&a.kind===kind&&a.number===n).flatMap(a=>a.labels||[])),have=new Set(current||[]);
  const list=((R&&R.suggested_labels)||[]).filter(x=>!have.has(x.label)&&!done.has(x.label));
  if(!list.length)return"";
  return `<div class="sugl"><div class="nh">Suggested labels</div>${list.map(x=>`<div class="sugi"><span class="bdg human">${esc(x.label)}</span><span class="sugr">${mdLite(x.reason)}</span>${abtn(`${kind}:${n}:label:${x.label}`,"Add label",`data-addlabel="${kind}:${n}:${esc(x.label)}"`,"sm")}</div>`).join("")}</div>`;
}
async function addLabel(kind,n,label){
  const it=S.items[S.sel],R=kind==="issue"?S.reports["issue"+n+(S.viewTs[n]?"@"+S.viewTs[n]:"")]?.report:S.reports["pr"+n]?.report;
  const why=(R?.suggested_labels||[]).find(x=>x.label===label)?.reason||"",what=kind==="pr"?"PR":"issue";
  const r=await actionModal({title:`Add label \u201c${label}\u201d to ${what} #${n}`,noText:true,confirm:"Add label",
    intro:`This adds the label to ${what} #${n} on GitHub as ${who()}.${why?`\n\nWhy: ${why}`:""}`});
  if(!r)return;
  const ok=await runSteps(`${kind}:${n}:label:${label}`,[["Adding",async()=>{await post("/api/github/label",{repo:repo(),kind,number:n,labels:[label]})},"Label added","adding the label"]],`Label \u201c${label}\u201d added to ${what} #${n}`);
  if(!ok)return;
  pollEvents();await loadActions();
  if(kind==="issue"&&it&&it.number===n&&!it.labels.includes(label)){it.labels.push(label);renderList()}
  renderDetail()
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
    intro:`This lets the app approve CI workflows on GitHub as ${who()} for ${repo()}. Pull requests from first-time contributors cannot run CI until a maintainer approves it. With this on, the app approves those workflows itself, so it can tell you whether CI is green, and it checks again every few minutes.\n\nApproving runs the author's code in GitHub Actions, so it only does that when all of these hold:\n- the PR was reviewed here, and the commit has not changed since\n- the review does not recommend closing\n- the PR is under the size gate\n- the PR does not change files under .github/\n\nEach approval is written to the audit log and shown in the bell. You can turn this off at any time.`});
    if(!r)return}
  else{const r=await actionModal({title:"Turn off automatic CI approval",noText:true,confirm:"Turn off",
    intro:`This stops the app approving CI workflows on GitHub as ${who()} for ${repo()}. Pull requests from first-time contributors will wait for you to approve their CI by hand, and the app will no longer tell you whether CI is green for them.`});
    if(!r)return}
  let failed=false;
  S.ciAuto[repo()]=(await post("/api/ci-auto",{repo:repo(),enabled:on}).catch(e=>{failed=true;toast(`Nothing was changed: ${e.message}`,{kind:"error"});return{enabled:!on}})).enabled;
  if(!failed)toast(S.ciAuto[repo()]?"Automatic CI approval is on":"Automatic CI approval is off",{kind:"ok"});renderDetail();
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
// One decision, all its steps: bring the branch up to date, let CI run, approve, then merge or turn on auto-merge.
// finish: "approve" (just approve), "auto" (approve, GitHub merges when checks pass), "now" (approve and merge).
const canUpdate=bi=>!!bi&&bi.can_modify&&bi.behind>0&&bi.merge_state!=="DIRTY"&&bi.mergeable!=="CONFLICTING";
function planSteps(p,finish){   // [short line for the page, full line for the confirmation]
  const bi=S.branch[p.number],held=S.wf[p.number]?.runs?.length||0,behind=canUpdate(bi);
  return [behind&&[`Rebase on ${bi.base} (${bi.behind} behind)`,`Rebase the branch on ${bi.base} (${bi.behind} commit${bi.behind===1?"":"s"} behind). This force-pushes the author's commits.`],
    CFG.approve_ci&&(held||behind)&&(held?[`Approve ${held} held workflow run${held===1?"":"s"}`,`Approve ${held} held workflow run${held===1?"":"s"} so CI can start.`]:["Approve the workflow runs, if GitHub holds any","Approve the workflow runs if GitHub holds them for the new commit."]),
    ["Approve the PR","Approve the PR with the comment below."],
    finish==="auto"&&["Enable auto-merge","Turn on auto-merge. GitHub merges it once the required checks pass. You do not wait for CI here."],
    finish==="now"&&["Merge","Merge it now."]].filter(Boolean);
}
/* Merging a PR that says "Fixes #N" makes GitHub close the issue a few seconds later. Watch for that, then hand the issue to retireDone (it never switches screens by itself).
   after a merge now: every 3s for 25s. After enabling auto-merge: every 20s for up to 10 minutes. Stops quietly when the issue leaves the list. */
const WATCH={};
async function watchClosed(it,mode){
  if(WATCH[it.number])return;WATCH[it.number]=1;
  const auto=mode==="auto",every=auto?20000:3000,tries=auto?30:8;
  try{for(let i=0;i<tries;i++){
    await sleep(i||auto?every:1500);
    if(!S.items.includes(it))return;
    const d=await api(`/api/issue?repo=${encodeURIComponent(repo())}&kind=issue&number=${it.number}`).catch(()=>null);
    if(!S.items.includes(it))return;
    if(d&&d.state==="CLOSED"){retireIt(it,`Issue #${it.number} was closed by the merge`);return}
  }}finally{delete WATCH[it.number]}
}
async function decide(finish,n){
  const it=S.items[S.sel],p=it?.related.find(x=>x.number===n),pr=S.reports["pr"+n]?.report||{},bi=S.branch[n];if(!p)return;
  const behind=canUpdate(bi),steps=planSteps(p,finish),merging=finish!=="approve";
  const r=await actionModal({title:finish==="approve"?`Approve PR #${n}`:finish==="auto"?`Approve PR #${n} and enable auto-merge`:`Approve and merge PR #${n}`,danger:behind,
    confirm:finish==="approve"?"Approve":finish==="auto"?"Approve and enable auto-merge":"Approve and merge",label:"Approval comment",optional:true,text:pr.review_comment||"",
    reasons:merging?[["squash","Squash and merge"],["merge","Create a merge commit"],["rebase","Rebase and merge"]]:null,reason:"squash",reasonLabel:"How to merge",
    intro:`This does the following on GitHub as ${who()}, in this order:\n${steps.map((x,i)=>`${i+1}. ${x[1]}`).join("\n")}\n\nIt stops at the first step that fails, and nothing after it is sent.${NOUNDO}${ciWarn(n)}`});
  if(!r)return;
  let head=bi?.head||p.head;
  const todo=[];
  if(behind)todo.push([`Rebasing on ${bi.base}`,async()=>{
    await post("/api/github/update-branch",{repo:repo(),number:n,method:"rebase",head});pollEvents();
    let moved=false;
    for(let i=0;i<12&&!moved;i++){await sleep(2500);const nb=await loadBranch(n);moved=!!nb&&nb.head!==head;if(moved)head=nb.head}
    await refreshRelated(it);loadCI(n);
    if(!moved)throw Object.assign(new Error("GitHub is still updating the branch, so nothing was approved. Try again once it finishes."),{sent:true});
    await sleep(3000)},"rebased on "+bi.base,"the rebase"]);
  if(CFG.approve_ci&&(behind||S.wf[n]?.runs?.length))todo.push(["Approving workflow runs",async()=>{
    await loadWorkflows(it);const w=S.wf[n];
    if(w?.runs?.length){await post("/api/github/approve-workflows",{repo:repo(),number:n,head:w.head});pollEvents();loadCI(n)}},"workflow runs approved","approving the workflow runs"]);
  todo.push(["Approving",async()=>{await post("/api/github/review",{repo:repo(),number:n,action:"approve",body:r.text});pollEvents()},"approved","the approval"]);
  if(merging)todo.push([finish==="auto"?"Enabling auto-merge":"Merging",async()=>{await post("/api/github/merge",{repo:repo(),number:n,method:r.reason,head,auto:finish==="auto"});pollEvents()},finish==="auto"?"auto-merge enabled":"merged",finish==="auto"?"enabling auto-merge":"the merge"]);
  const ok=await runSteps(`pr:${n}:${finish}`,todo,finish==="approve"?`PR #${n} approved`:finish==="auto"?`Auto-merge enabled on PR #${n}`:`PR #${n} approved and merged`);
  await loadActions();if(ok)await refreshRelated(it);renderDetail();
  if(ok&&merging)watchClosed(it,finish);
}
async function updateBranch(method,n){
  const it=S.items[S.sel],p=it?.related.find(x=>x.number===n),bi=S.branch[n];if(!p||!bi)return;
  const rb=method==="rebase",plural=bi.behind===1?"":"s",key=`pr:${n}:upd`;
  const r=await actionModal({title:`${rb?"Rebase":"Update"} PR #${n} ${rb?"on":"with"} ${bi.base}`,noText:true,confirm:rb?"Rebase branch":"Update branch",danger:rb,
    intro:`This ${rb?"rebases":"updates"} the author's branch on GitHub as ${who()}.${rb?NOUNDO:""} It is ${bi.behind} commit${plural} behind ${bi.base}.\n\n`
      +(rb?`Rebase rewrites the author's commits with a force push. Their commit ids change, so their local copy must be reset. GitHub refuses it if there are conflicts.`
           :`Update adds one merge commit from ${bi.base} to the branch. The author has to pull it before pushing more.`)
      +(bi.fork?"\n\nThis PR comes from a fork, and the author allowed maintainers to edit it.":"")
      +`\n\nIt is at commit ${bi.head.slice(0,9)} now. Earlier reviews and CI results will be out of date afterwards.`});
  if(!r)return;
  const back=busyBtn(`[data-upd$=":${n}"]`,rb?"Rebasing\u2026":"Updating\u2026");
  const ok=await runSteps(key,[[rb?"Rebasing":"Updating",async()=>{
    await post("/api/github/update-branch",{repo:repo(),number:n,method,head:bi.head});pollEvents();
    let moved=false;   // GitHub updates in the background: wait up to ~25s
    for(let i=0;i<10&&!moved;i++){{const bb=$(`[data-upd$=":${n}"]`);if(bb)bb.textContent=`Waiting for GitHub (${Math.round(i*2.5)}s)\u2026`}await sleep(2500);const nb=await loadBranch(n);moved=!!nb&&nb.head!==bi.head}
    if(!moved)throw Object.assign(new Error("GitHub has not finished yet. Check the PR again in a minute."),{sent:true});
    await refreshRelated(it);loadCI(n)},rb?"rebase sent":"update sent",rb?"the rebase":"the update"]],rb?`PR #${n} rebased on ${bi.base}`:`PR #${n} updated with ${bi.base}`);
  back();loadActions();
}

/* ----- the planner: issues you set aside by hand (kept on this machine, nothing is written to GitHub) ----- */
const PLAN_TAG={no_action:"Requires no action",later:"Planned for later"};
async function showPlanner(tag){
  if(tag!==undefined)S.planTag=tag;
  const seq=++S.seq;S.mode="planner";S.sel=-1;S.pin=false;S.loading=true;$("#items").innerHTML=Array(4).fill('<div class="skel"></div>').join("");syncPager();
  await loadPlanner();
  const ents=Object.entries(planOf()).filter(([,e])=>!S.planTag||e.tag===S.planTag).sort((a,b)=>b[1].ts.localeCompare(a[1].ts));
  const got=await Promise.all(ents.map(([n])=>api(`/api/issue?repo=${encodeURIComponent(repo())}&kind=issue&number=${n}`).catch(()=>null)));
  if(seq!==S.seq)return;
  // Issues closed on GitHub since they were set aside leave the planner for good (a failed fetch keeps its entry).
  const gone=got.filter(i=>i&&i.state&&i.state!=="OPEN"),open=got.filter(i=>i&&!gone.includes(i));
  for(const i of gone)await planWrite(i,"","").catch(()=>{});
  if(seq!==S.seq)return;
  Object.assign(S,{items:open,total:open.length,hasNext:false,page:0,cursors:[null],loading:false});
  renderList();showGrid();
}
function showIssues(){S.mode="issues";S.planTag="";load(true)}
const planWrite=async(it,tag,note)=>{const d=await post("/api/planner",{repo:repo(),number:it.number,tag,note});S.plan[repo()]=d.entries;$("#plCount").textContent=Object.keys(d.entries).length||""};
const asideOpen=it=>S.sel>=0&&S.items[S.sel]===it;
const redoList=()=>S.mode==="planner"?showPlanner():load(false);
async function setAside(it){
  const cur=planOf()[it.number],n=it.number,inDetail=asideOpen(it);
  if(cur){   // move back; Undo (from the grid) sets it aside again with the same tag and note
    try{await planWrite(it,"","")}catch(e){toast(`Nothing was changed: ${e.message}`,{kind:"error"});return}
    leavePlan(it,"",`Issue #${n} moved back to your issues`,inDetail?null:{label:"Undo",fn:async()=>{try{await planWrite(it,cur.tag,cur.note);toast(`Issue #${n} set aside again`,{kind:"ok"});redoList()}catch(e){toast(`Nothing was changed: ${e.message}`,{kind:"error"})}}});return}
  const r=await actionModal({title:`Set aside issue #${n}`,intro:`This sets issue #${n} aside for ${who()} on this machine. It leaves your issue list and waits in Planned for later until you move it back. Nothing changes on GitHub.`,
    reasons:[["no_action","Requires no action"],["later","Planned for later"]],reason:"no_action",reasonLabel:"Why",label:"Note",optional:true,text:"",confirm:"Set aside"});
  if(!r)return;
  const undo={label:"Undo",fn:async()=>{try{await planWrite(it,"","");toast(`Issue #${n} moved back to your issues`,{kind:"ok"});redoList()}catch(e){toast(`Nothing was changed: ${e.message}`,{kind:"error"})}}};
  if(inDetail){   // the detail is open: show progress on its button
    const ok=await runSteps(`issue:${n}:aside`,[["Setting aside",()=>planWrite(it,r.reason,r.text),"Set aside","setting it aside"]],`Issue #${n} set aside`);
    if(ok)leavePlan(it,r.reason,`Issue #${n} set aside`,null);
  }else{          // from a card on the grid there is no visible progress bar: answer at once
    try{await planWrite(it,r.reason,r.text)}catch(e){toast(`Nothing was changed: ${e.message}`,{kind:"error"});return}
    leavePlan(it,r.reason,`Issue #${n} set aside in ${PLAN_TAG[r.reason]||"Planned for later"}`,undo);
  }
}
// After the plan entry is written: the card leaves the grid when it moves to the other tab.
function leavePlan(it,tag,msg,undo){
  const leaves=S.mode==="planner"?!tag:!!tag;
  if(leaves&&S.items.includes(it)){retireIt(it,msg);if(undo)toast(msg,{kind:"ok",action:undo})}   // retireDone toasts too; ours (with Undo) goes last
  else{renderList();renderDetail();if(!asideOpen(it))toast(msg,{kind:"ok",action:undo||undefined})}
}
