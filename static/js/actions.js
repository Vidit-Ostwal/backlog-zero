/* Everything that changes GitHub (always previewed and confirmed): close, review, labels, workflows, branch update. */
/* ----- GitHub actions (always previewed and confirmed) ----- */
function actionModal(o){
  return new Promise(resolve=>{
    const m=$("#gmod");
    $("#gbody").innerHTML=`<h3>${esc(o.title)}</h3><p class="mut" style="margin:0 0 12px;white-space:pre-wrap">${esc(o.intro)}</p>
    ${o.reasons?`<label class="mut" style="display:block;margin-bottom:4px">${esc(o.reasonLabel||"Reason")}</label><select id="greason">${o.reasons.map(r=>`<option value="${r[0]}" ${r[0]===o.reason?"selected":""}>${r[1]}</option>`).join("")}</select>`:""}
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
// steps: [[label while running, async function]]. The bar creeps through the current step and jumps when it finishes.
async function runSteps(key,steps,doneLabel){
  const n=steps.length;
  try{
    for(let i=0;i<n;i++){
      setAct(key,{state:"run",label:steps[i][0],pct:(i+.9)/n*100,t:"9s"});
      await steps[i][1]();
      setAct(key,{state:"run",label:steps[i][0],pct:(i+1)/n*100,t:".35s"});
      if(i<n-1)await sleep(150);
    }
    setAct(key,{state:"done",label:doneLabel,pct:100,t:".3s"});await sleep(1300);
  }catch(e){setAct(key,{state:"fail",label:"Did not finish",pct:ACTS[key]?.pct||0,t:".2s"});await sleep(1600);delete ACTS[key];renderDetail();throw e}
  delete ACTS[key];renderDetail();
}
const post=(path,body)=>api(path,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
async function closeIssue(it,R){
  const r=await actionModal({title:`Close issue #${it.number}`,intro:`This closes the issue on GitHub as ${S.user||"you"} and posts the comment below. Edit it first if you like.`,
    reasons:[["not_planned","Not planned"],["duplicate","Duplicate"],["completed","Completed"]],reason:R.close_reason&&R.close_reason!=="none"?R.close_reason:"not_planned",
    label:"Closing comment",optional:true,text:R.reply_draft||"",confirm:"Close issue"});
  if(!r)return;
  try{await runSteps(`issue:${it.number}:close`,[["Closing",async()=>{await post("/api/github/close-issue",{repo:repo(),number:it.number,reason:r.reason,comment:r.text})}]],"Issue closed");
    pollEvents();loadActions();
    const i=S.items.indexOf(it);if(i>=0){S.items.splice(i,1);S.total=Math.max(0,S.total-1);renderList();S.sel=-1;if(S.items.length)select(Math.min(i,S.items.length-1));else renderDetail()}
  }catch(e){toast(e.message)}
}
// A line for the confirmation windows when CI is not green. It warns; it does not block.
function ciWarn(n){const c=S.ci[n];if(!c||c.state==="success"||c.state==="none")return"";
  return "\n\nHeads up: "+(c.state==="failure"?`CI is failing (${c.failing.slice(0,3).join(", ")}).`:c.state==="waiting"?"CI has not run yet because its workflows wait for your approval.":"CI is still running.");}
async function postReview(n,action){
  const pr=S.reports["pr"+n]?.report||{};
  const L={approve:["Approve","Approve PR #"+n],request_changes:["Request changes","Request changes on PR #"+n]}[action];
  const r=await actionModal({title:L[1],intro:`This posts a GitHub review on PR #${n} as ${S.user||"you"}. It can't be undone from here. Edit the text first if you like.${action==="approve"?ciWarn(n):""}`,
    label:"Review comment",optional:action==="approve",text:pr.review_comment||"",confirm:L[0]});
  if(!r)return;
  try{await runSteps(`pr:${n}:${action}`,[[action==="approve"?"Approving":"Requesting changes",async()=>{await post("/api/github/review",{repo:repo(),number:n,action,body:r.text});pollEvents()}]],action==="approve"?"Approved":"Changes requested");
    await loadActions();renderDetail()}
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
  try{await runSteps(`pr:${n}:wf`,[["Approving runs",async()=>{await post("/api/github/approve-workflows",{repo:repo(),number:n,head:w.head});pollEvents()}]],"Runs approved");
    await loadActions();await loadWorkflows(S.items[S.sel]);loadCI(n)}
  catch(e){toast(e.message)}
}
async function closePr(n){
  const pr=S.reports["pr"+n]?.report||{};
  const r=await actionModal({title:`Close PR #${n} without merging`,intro:`This closes the PR on GitHub as ${S.user||"you"} and posts the comment below. Edit it first if you like.`,
    label:"Closing comment",optional:true,text:pr.review_comment||"",confirm:"Close PR"});
  if(!r)return;
  try{await runSteps(`pr:${n}:close`,[["Closing",async()=>{await post("/api/github/close-pr",{repo:repo(),number:n,comment:r.text});pollEvents()}]],"PR closed");await loadActions();renderDetail()}catch(e){toast(e.message)}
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
  return `<div class="sugl"><div class="nh">Suggested labels</div>${list.map(x=>`<div class="sugi"><span class="bdg human">${esc(x.label)}</span><span class="sugr">${mdLite(x.reason)}</span>${abtn(`${kind}:${n}:label:${x.label}`,"Add label",`data-addlabel="${kind}:${n}:${esc(x.label)}"`,"sm")}</div>`).join("")}</div>`;
}
async function addLabel(kind,n,label){
  const it=S.items[S.sel],R=kind==="issue"?S.reports["issue"+n+(S.viewTs[n]?"@"+S.viewTs[n]:"")]?.report:S.reports["pr"+n]?.report;
  const why=(R?.suggested_labels||[]).find(x=>x.label===label)?.reason||"",what=kind==="pr"?"PR":"issue";
  const r=await actionModal({title:`Add the label \u201c${label}\u201d to ${what} #${n}`,noText:true,confirm:"Add label",
    intro:`This adds the label to the ${what} on GitHub as ${S.user||"you"}.${why?`\n\nWhy: ${why}`:""}`});
  if(!r)return;
  try{await runSteps(`${kind}:${n}:label:${label}`,[["Adding",async()=>{await post("/api/github/label",{repo:repo(),kind,number:n,labels:[label]})}]],"Label added");pollEvents();await loadActions();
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
async function decide(finish,n){
  const it=S.items[S.sel],p=it?.related.find(x=>x.number===n),pr=S.reports["pr"+n]?.report||{},bi=S.branch[n];if(!p)return;
  const behind=canUpdate(bi),steps=planSteps(p,finish),merging=finish!=="approve";
  const r=await actionModal({title:`${finish==="approve"?"Approve":finish==="auto"?"Approve and enable auto-merge for":"Approve and merge"} PR #${n}`,
    confirm:finish==="approve"?"Approve":finish==="auto"?"Approve and enable auto-merge":"Approve and merge",label:"Approval comment",optional:true,text:pr.review_comment||"",
    reasons:merging?[["squash","Squash and merge"],["merge","Create a merge commit"],["rebase","Rebase and merge"]]:null,reason:"squash",reasonLabel:"How to merge",
    intro:`As ${S.user||"you"}, in this order:\n${steps.map((x,i)=>`${i+1}. ${x[1]}`).join("\n")}\n\nIt stops at the first step that fails, and nothing after it is sent.${ciWarn(n)}`});
  if(!r)return;
  let head=bi?.head||p.head;
  const todo=[];
  if(behind)todo.push([`Rebasing on ${bi.base}`,async()=>{
    await post("/api/github/update-branch",{repo:repo(),number:n,method:"rebase",head});pollEvents();
    let moved=false;
    for(let i=0;i<12&&!moved;i++){await sleep(2500);const nb=await loadBranch(n);moved=!!nb&&nb.head!==head;if(moved)head=nb.head}
    await refreshRelated(it);loadCI(n);
    if(!moved)throw new Error("GitHub is still updating the branch, so nothing was approved. Try again once it finishes.");
    await sleep(3000)}]);
  if(CFG.approve_ci&&(behind||S.wf[n]?.runs?.length))todo.push(["Approving workflow runs",async()=>{
    await loadWorkflows(it);const w=S.wf[n];
    if(w?.runs?.length){await post("/api/github/approve-workflows",{repo:repo(),number:n,head:w.head});pollEvents();loadCI(n)}}]);
  todo.push(["Approving",async()=>{await post("/api/github/review",{repo:repo(),number:n,action:"approve",body:r.text});pollEvents()}]);
  if(merging)todo.push([finish==="auto"?"Enabling auto-merge":"Merging",async()=>{await post("/api/github/merge",{repo:repo(),number:n,method:r.reason,head,auto:finish==="auto"});pollEvents()}]);
  try{
    await runSteps(`pr:${n}:${finish}`,todo,finish==="approve"?"Approved":finish==="auto"?"Auto-merge enabled":"Approved and merged");
    await loadActions();await refreshRelated(it);renderDetail()
  }catch(e){await loadActions();renderDetail();toast(e.message)}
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

/* ----- the planner: issues you set aside by hand (kept on this machine, nothing is written to GitHub) ----- */
const PLAN_TAG={no_action:"Requires no action",later:"Planned for later"};
async function showPlanner(tag){
  if(tag!==undefined)S.planTag=tag;
  const seq=++S.seq;S.mode="planner";S.sel=-1;S.pin=false;S.loading=true;$("#items").innerHTML=Array(4).fill('<div class="skel"></div>').join("");syncPager();
  await loadPlanner();
  const ents=Object.entries(planOf()).filter(([,e])=>!S.planTag||e.tag===S.planTag).sort((a,b)=>b[1].ts.localeCompare(a[1].ts));
  const got=await Promise.all(ents.map(([n])=>api(`/api/issue?repo=${encodeURIComponent(repo())}&kind=issue&number=${n}`).catch(()=>null)));
  if(seq!==S.seq)return;
  Object.assign(S,{items:got.filter(Boolean),total:got.filter(Boolean).length,hasNext:false,page:0,cursors:[null],loading:false});
  renderList();if(innerWidth>820&&S.items.length)select(0);else renderDetail();
}
function showIssues(){S.mode="issues";S.planTag="";load(true)}
// The sidebar section: what is parked, by tag. A click opens the planner on that tag.
function drawPlanSide(){
  const e=Object.values(planOf()),el=$("#plSide");if(!el)return;
  el.innerHTML=e.length?Object.entries(PLAN_TAG).map(([k,l])=>{const n=e.filter(x=>x.tag===k).length;
    return n?`<button class="qi plrow" data-pltag="${k}" aria-pressed="${S.mode==="planner"&&S.planTag===k}"><span>${l}</span><span class="sp"></span><span class="ct">${n}</span></button>`:""}).join(""):'<div class="qempty">Nothing set aside</div>';
}
async function setAside(it){
  const cur=planOf()[it.number];
  if(cur){await savePlan(it,"","");toast("Moved back to your issues");return}
  const r=await actionModal({title:`Set aside issue #${it.number}`,intro:"It leaves your issue list and waits in Planned for later until you move it back. Only you see this: nothing changes on GitHub.",
    reasons:[["no_action","Requires no action"],["later","Planned for later"]],reason:"no_action",reasonLabel:"Why",label:"Note",optional:true,text:"",confirm:"Set aside"});
  if(!r)return;
  try{await runSteps(`issue:${it.number}:aside`,[["Setting aside",async()=>{await post("/api/planner",{repo:repo(),number:it.number,tag:r.reason,note:r.text})}]],"Set aside")}catch(e){toast(e.message);return}
  await savePlan(it,r.reason,r.text);toast("Set aside in Planned for later");
}
async function savePlan(it,tag,note){
  try{const d=await post("/api/planner",{repo:repo(),number:it.number,tag,note});S.plan[repo()]=d.entries;$("#plCount").textContent=Object.keys(d.entries).length||"";drawPlanSide()}catch(e){toast(e.message);return}
  const i=S.items.indexOf(it);
  const leaves=S.mode==="planner"?!tag:!!tag;   // it moves to the other tab
  if(leaves&&i>=0){S.items.splice(i,1);if(S.mode==="issues")S.total=Math.max(0,S.total-1);S.sel=-1;renderList();if(S.items.length)select(Math.min(i,S.items.length-1));else renderDetail()}
  else{renderList();renderDetail()}
}
