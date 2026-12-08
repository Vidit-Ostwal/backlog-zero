/* PRs: the compact list, the review page, check tiles, existing review comments, newer commits. */
const MEAN_T={yes:["Yes","ok"],no:["No meaningful change","bad"],unclear:["Unclear","warn"]};
const MIN_T={yes:["Yes, minimal","ok"],mostly:["Mostly minimal","warn"],no:["Not minimal","bad"]};
const SOLVE_T={yes:["Fixes the issue","ok"],partially:["Fixes it partly","warn"],no:["Does not fix it","bad"],unknown:["Could not tell","mute"],not_applicable:["No linked issue","mute"]};
const SUFF_T={yes:["Tests are sufficient","ok"],partial:["Tests cover it partly","warn"],no:["Tests are not enough","bad"],none_added:["No tests added","bad"]};
const TST_T=v=>({yes:"Yes",no:"No",unknown:"Unknown",no_test:"No test",not_applicable:"n/a"})[v]||v;
function reviewHTML(pr,g){
  if(!pr)return"";
  return `<div class="assess"><b>Review:</b> ${esc(pr.summary)}${pr.tests?`\nTest fails on base: ${esc(pr.tests.fails_on_base)}. Passes on branch: ${esc(pr.tests.passes_on_branch)}.`:""} Review again for the full review.</div>`;
}
// CI on the PR's current commit: green, failing, still running, or not run because the workflows wait for approval.
const CI_T={success:["Green","ok","check"],failure:["Failing","bad","x"],pending:["Running","warn","alert"],waiting:["Waiting for approval","warn","alert"],none:["No checks","mute","minus"]};
const ciBdg=c=>c?bdg(...(c.state==="success"?[`CI green, ${c.passed} passed`,"ok"]:c.state==="failure"?[`CI failing: ${c.failing.length}`,"bad"]:c.state==="waiting"?["CI waiting for approval","warn"]:c.state==="pending"?["CI running","warn"]:["No CI checks","mute"])):"";
const lastAct=(action,n)=>[...S.actions].reverse().find(a=>a.kind==="pr"&&a.number===n&&a.action===action&&a.ok!==false);
function ciFoot(c){
  const on=!!S.ciAuto[repo()],h=c.history||[];
  return `<div class="lact"><button class="btn sm" data-ci="${S.prView}">Check again</button>
    ${CFG.approve_ci&&c.state==="waiting"?`<button class="btn sm ${on?"primary":""}" data-ciauto title="${on?"The app approves held workflows of reviewed PRs by itself. Click to turn it off.":"Let the app approve held workflows of reviewed PRs, so CI can run"}">Automatic approval: ${on?"on":"off"}</button>`:""}</div>
    ${c.note?`<div class="mut lnote">${esc(c.note)}</div>`:""}
`;
}
// What this app will do about held CI runs, so the review says it plainly either way.
const ciPolicy=(c,n)=>{const aw=lastAct("approve_workflows",n);
  return aw?`Workflow runs were approved from here on ${esc(aw.ts)}.`
    :CFG.approve_ci?(c?.state==="waiting"?"Approving this PR from here also approves these workflow runs.":"Approving this PR from here also approves any workflow runs GitHub holds.")
    :"This app is not allowed to approve workflow runs (TRIAGE_APPROVE_CI_WORKFLOWS is off). Approve them on GitHub when you are ready.";};
function ciRow(c,n){
  if(!c)return null;const t=CI_T[c.state];
  const list=(a,l)=>a.length?`<div class="lsub"><b>${l}</b></div><ul>${a.map(x=>`<li>${esc(x)}</li>`).join("")}</ul>`:"";
  const lead=c.state==="success"?`All ${c.passed} check${c.passed===1?"":"s"} passed on <code>${esc(c.head.slice(0,9))}</code>.`
    :c.state==="waiting"?"GitHub holds these workflows until a maintainer approves them.":c.state==="none"?"This commit has no checks.":`Checked on <code>${esc(c.head.slice(0,9))}</code>.`;
  const val=c.state==="failure"?`Failing: ${c.failing.slice(0,2).join(", ")}`:c.state==="waiting"?(CFG.approve_ci?"Not run, approved with your decision":"Not run, held by GitHub"):t[0];
  return {name:"CI",cls:t[1],ic:t[2],val,body:`${lead}${list(c.failing,"Failing")}${list(c.pending,"Still running")}${c.state==="waiting"?list(c.waiting,"Waiting for approval"):""}${ciFoot(c)}`};
}
// The checks as one ledger: every row is a result and one line of evidence that opens in place.
function ledgerRows(pr,g,ci,n){
  const m=pr.minimal,s=pr.solves_issue,t=pr.issue_test,r=pr.test_review,own=pr.tests,nm=pr.meaningful_change?.verdict==="no";
  const proves=t.ran==="yes"&&t.fails_on_base==="yes"&&t.passes_on_branch==="yes";
  const cls=c=>c==="mute"?"":c,li=a=>a.length?`<ul>${a.map(x=>`<li>${mdLite(x)}</li>`).join("")}</ul>`:"";
  const rows=[
   g&&!g.passes&&{name:"Size",cls:"bad",ic:"x",val:`Over the limit, ${pm(g)}`,
     body:`<b>${pm(g)}</b> in ${g.files} main file${g.files===1?"":"s"}, limit ${g.limit}. Not counted: ${g.excluded.tests} test lines, ${g.excluded.docs} docs lines.${pr.gate_downgraded?" The verdict was lowered because of this gate.":""}${(g.files_list||[]).length?`<ul class="fl">${g.files_list.map(f=>`<li><code>${esc(f.path)}</code> <span class="add">+${f.additions}</span> <span class="del">\u2212${f.deletions}</span></li>`).join("")}</ul>`:""}`},
   {name:"Change",cls:nm?"bad":cls((MIN_T[m.verdict]||[0,"mute"])[1]),ic:nm?"x":m.verdict==="yes"?"check":m.verdict==="no"?"x":"alert",
     val:nm?"No meaningful change":({yes:"Minimal",mostly:"Mostly minimal",no:"Not minimal"})[m.verdict]||m.verdict,
     body:`${nm?mdLite(pr.meaningful_change.note||""):""}${m.note?mdLite(m.note):""}${li(m.unrelated_changes)}`},
   {name:"Fixes it",cls:cls((SOLVE_T[s.verdict]||[0,"mute"])[1]),ic:s.verdict==="yes"?"check":s.verdict==="no"?"x":"alert",
     val:({yes:proves?"Yes, its test proves it":"Yes",partially:"Partly",no:"No",unknown:"Could not tell",not_applicable:"No linked issue"})[s.verdict]||s.verdict,
     body:`${mdLite(s.evidence)}<div class="lsub"><b>The issue's test</b> ${t.ran==="yes"?`${bdg("Fails on main: "+TST_T(t.fails_on_base),t.fails_on_base==="yes"?"ok":"warn")} ${bdg("Passes on PR: "+TST_T(t.passes_on_branch),t.passes_on_branch==="yes"?"ok":"bad")}`:bdg("Not run","warn")}</div>${mdLite(t.evidence||"")}`},
   {name:"Tests",cls:cls((SUFF_T[r.sufficient]||[0,"mute"])[1]),ic:r.sufficient==="yes"?"check":r.sufficient==="partial"?"alert":"x",
     val:({yes:"Enough",partial:"Partly enough",no:"Not enough",none_added:"None added"})[r.sufficient]||r.sufficient,
     body:`${mdLite(r.note)}${r.gaps.length?`<div class="lsub"><b>Missing</b></div>${li(r.gaps)}`:""}${r.added.length?`<details class="lnote"><summary>${r.added.length} test${r.added.length>1?"s":""} added or changed</summary><ul>${r.added.map(x=>`<li>${esc(x)}</li>`).join("")}</ul></details>`:""}`},
   (pr.prior_feedback?.unaddressed||[]).length&&{name:"Earlier feedback",cls:"warn",ic:"alert",val:`${pr.prior_feedback.unaddressed.length} not addressed`,body:`${mdLite(pr.prior_feedback.summary||"")}${li(pr.prior_feedback.unaddressed)}`},
   ciRow(ci,n)];
  return rows.filter(Boolean);
}
function ledgerHTML(rows){
  return `<div class="ledger">${rows.map(r=>{
    const head=`<span class="lg">${ic(r.ic,13)}</span><span class="ln">${r.name}</span><span class="lv">${esc(r.val)}</span>`;
    return (r.body||"").replace(/<[^>]*>/g,"").trim()?`<details class="lr ${r.cls}"><summary>${head}</summary><div class="lb">${r.body}</div></details>`:`<div class="lr ${r.cls}"><div class="lh">${head}</div></div>`}).join("")}</div>`;
}
const moved=(p,r2)=>!!(r2?.meta?.head_sha&&p.head&&r2.meta.head_sha!==p.head);
const DEC={APPROVED:["Approved","ok"],CHANGES_REQUESTED:["Changes requested","bad"],REVIEW_REQUIRED:["Review required","warn"]};
const FBS={APPROVED:["Approved","ok"],CHANGES_REQUESTED:["Changes requested","bad"],COMMENTED:["Commented","mute"],DISMISSED:["Dismissed","mute"]};
const mergeBdg=p=>p.merge_state==="BEHIND"?bdg("Behind "+(S.branch[p.number]?.base||"main"),"warn"):p.merge_state==="DIRTY"?bdg("Has conflicts","bad"):"";
function branchBdg(p){const b=S.branch[p.number];if(!b)return mergeBdg(p);
  if(b.merge_state==="DIRTY"||b.mergeable==="CONFLICTING")return bdg(`Conflicts with ${b.base}`,"bad");
  if(b.behind>0)return bdg(`Behind ${b.base} by ${b.behind} commit${b.behind===1?"":"s"}`,"warn");
  return ""}
const decBdg=d=>d&&DEC[d]&&d!=="REVIEW_REQUIRED"?bdg(...DEC[d]):"";
async function loadFeedback(n){
  S.fb[n]=await api(`/api/pr-feedback?repo=${encodeURIComponent(repo())}&kind=pr&number=${n}`).catch(()=>null);
  if(S.prView===n)renderDetail();
}
const fbItem=x=>`<div class="fbc"><div class="fbh"><b>${esc(x.login)}</b>${x.bot?bdg("bot","mute"):""}${x.state?bdg(...(FBS[x.state]||[x.state,"mute"])):""}<span class="mut">${ago(x.at)} ago${x.commit?`, on ${esc(x.commit)}`:""}</span></div>${x.body?`<div class="fbb">${mdLite(x.body.slice(0,600))}${x.body.length>600?" …":""}</div>`:""}</div>`;
function feedbackHTML(p){
  const fb=S.fb[p.number];
  if(fb===undefined)return `<div class="note">Loading the existing review comments…</div>`;
  if(!fb)return `<div class="note">Could not load the existing review comments.</div>`;
  const c=fb.counts,total=c.reviews+c.threads+c.comments;
  if(!total)return "";
  const ppl=a=>a.filter(x=>!x.bot),bots=a=>a.filter(x=>x.bot);
  const thread=t=>`<div class="fbt"><div class="fbh" style="padding-top:8px"><code>${esc(t.path)}${t.line?":"+t.line:""}</code>${t.resolved?bdg("Resolved","ok"):bdg("Open","warn")}${t.outdated?bdg("Outdated","mute"):""}</div>${t.comments.map(fbItem).join("")}</div>`;
  const hT=fb.threads.filter(t=>t.comments.some(x=>!x.bot)),bT=fb.threads.filter(t=>!t.comments.some(x=>!x.bot));
  const nb=bots(fb.reviews).length+bT.length+bots(fb.comments).length;
  const body=`<div class="badges">${decBdg(fb.decision)}${bdg(`${c.reviews} review${c.reviews===1?"":"s"}`,"mute")}${bdg(`${c.open_threads} open thread${c.open_threads===1?"":"s"} of ${c.threads}`,c.open_threads?"warn":"ok")}${bdg(`${c.comments} comment${c.comments===1?"":"s"}`,"mute")}</div>
    ${ppl(fb.reviews).map(fbItem).join("")}${hT.map(thread).join("")}${ppl(fb.comments).map(fbItem).join("")}
    ${nb?`<details class="rvc"><summary>Automated reviewers (${nb})</summary>${bots(fb.reviews).map(fbItem).join("")}${bT.map(thread).join("")}${bots(fb.comments).map(fbItem).join("")}</details>`:""}`;
  return det("fb"+p.number,`Existing review comments (${total})`,body,c.open_human_threads>0||fb.decision==="CHANGES_REQUESTED");
}
function latestHTML(p,r2){
  const c=p.latest;if(!c)return"";
  const reviewed=r2?.meta?.head_sha&&p.head&&r2.meta.head_sha===p.head;
  return `<div class="mut" style="margin-top:6px;font-size:12.5px">Latest commit <code>${esc(c.sha)}</code> ${esc(c.subject)}, ${esc(c.author||"unknown")}, ${ago(c.date)} ago${reviewed?" (this is the commit that was reviewed)":""}</div>`;
}
/* A review compares two commits: the PR's head and the tip of its base branch. Show which, and warn when either has moved. */
function commitChanges(p,r2){
  const m=r2?.meta,b=S.branch[p.number];if(!m||!b)return null;
  const rv={head:m.head_sha||"",base:m.rebase?.base_sha||(m.main_sha||"").slice(0,9),name:m.rebase?.base||b.base};
  const prMoved=!!(rv.head&&b.head&&rv.head!==b.head),baseMoved=!!(rv.base&&b.base_sha&&b.base_sha.slice(0,9)!==rv.base.slice(0,9));
  return {rv,cur:b,prMoved,baseMoved};
}
function comparedHTML(p,r2){
  const c=commitChanges(p,r2),m=r2?.meta;if(!m?.head_sha)return"";
  const rv=c?.rv||{head:m.head_sha,base:m.rebase?.base_sha||(m.main_sha||"").slice(0,9),name:m.rebase?.base||"main"};
  return `<div class="mut" style="margin-top:6px;font-size:12.5px">This review compared PR commit <code>${esc(rv.head.slice(0,9))}</code>${rv.base?` with ${esc(rv.name)} commit <code>${esc(rv.base)}</code>`:""}.</div>`;
}
// Past reviews of this PR, newest first: date, verdict, which session, and a way to open each one (like the issue's past analyses).
function prHistHTML(p,cur){
  const hs=S.hist["pr"+p.number]||[];if(hs.length<2)return"";
  return det("hist"+p.number,`Past reviews (${hs.length})`,hs.map((x,i)=>`<div class="hrow"><span>${esc(x.analyzed_at||x.ts)}</span>${x.verdict?`<span class="vchip ${x.verdict}">${vt(x.verdict,"pr")}</span>`:""}<span class="mut">${histMode(x,"pr")}, ${money(x.cost)}</span><span class="sp"></span>${(cur?cur===x.ts:i===0)?'<span class="mut">Showing</span>':`<button class="btn sm" data-viewpr="${p.number}@${x.ts}">View</button>`}</div>`).join(""),false);
}
async function viewPastPr(n,ts){S.viewTs["pr"+n]=ts;await getReport("pr",n,ts);renderDetail()}
// The PR's own labels and review history are not in the issue's data: fetch them once when its page opens.
const PRX={};
function ensurePr(p){
  const n=p.number;S.prLabels=S.prLabels||{};
  if(S.prLabels[n]===undefined&&!PRX["l"+n]){PRX["l"+n]=1;loadPrLabels(p)}
  if(S.hist["pr"+n]===undefined&&!PRX["h"+n]){PRX["h"+n]=1;getHist("pr",n).then(()=>S.prView===n&&renderDetail())}
}
async function loadPrLabels(p){
  let l=null;
  try{const d=await api(`/api/list?repo=${encodeURIComponent(repo())}&kind=pr&q=${encodeURIComponent('"'+p.title.replace(/["\\]/g," ")+'" in:title')}&size=20`);
    const x=(d.items||[]).find(y=>y.number===p.number);if(x)l=x.labels||[]}catch{}
  S.prLabels[p.number]=l;if(S.prView===p.number)renderDetail();
}
const prLabels=n=>(S.prLabels||{})[n]||[];
// Dismissed for these exact commits: it comes back if the PR or its base branch moves again.
const bannerKey=(p,c)=>`${repo()}#${p.number}:${c.cur.head}:${c.cur.base_sha||""}`;
const bannerOff=k=>{if(S.bannerOff[k]!==undefined)return S.bannerOff[k];try{return S.bannerOff[k]=!!localStorage["bo:"+k]}catch{return false}};
function dismissBanner(k){S.bannerOff[k]=true;try{localStorage["bo:"+k]="1"}catch{}renderDetail()}
function changedBanner(p,r2){
  const c=commitChanges(p,r2);if(!c||(!c.prMoved&&!c.baseMoved)||p.state!=="OPEN"||busy("pr",p.number)||bannerOff(bannerKey(p,c)))return"";
  const parts=[];
  if(c.prMoved)parts.push(sinceInner(p,r2)||`The PR has new commits (reviewed <code>${esc(c.rv.head.slice(0,9))}</code>, now <code>${esc(c.cur.head.slice(0,9))}</code>).`);
  if(c.baseMoved)parts.push(`${esc(c.cur.base)} has moved (reviewed <code>${esc(c.rv.base)}</code>, now <code>${esc(c.cur.base_sha.slice(0,9))}</code>).`);
  const hasSess=!!S.reports["issue"+S.items[S.sel]?.number]?.meta?.session_id;
  return `<div class="oldban" style="margin-top:12px"><button class="xbtn" data-dismiss="${esc(bannerKey(p,c))}" aria-label="Hide this notice" title="Hide this notice. It comes back if the commits change again.">${ic("x",14)}</button><div><b>The commits this review compared have changed.</b> ${parts.join(" ")} Review again so the review matches the latest code.
    <div class="vact"><button class="btn primary" data-pr="${p.number}"${hasSess?` data-same="1" title="Reviews again in the issue's Claude session (faster)"`:""}>${ic("play",14)}Review again</button>${hasSess?`<button class="btn" data-pr="${p.number}" title="Starts a fresh Claude session with no memory of the issue">Review again in a new session</button>`:""}</div></div></div>`;
}
function rebaseBanner(p,r2){   // what the app did before the review: the branch state against the latest base branch
  const r=r2?.meta?.rebase;if(!r)return"";
  if(r.status==="conflict")return `<div class="oldban" style="margin-top:12px"><div><b>Merge conflict with ${esc(r.base)}.</b> The branch could not be rebased onto the latest ${esc(r.base)} (${esc(r.base_sha)}), so it was reviewed as submitted. Conflicting files: ${r.files.map(f=>`<code>${esc(f)}</code>`).join(", ")}.
    <div class="assess" style="margin-top:8px;white-space:pre-wrap">${esc(r.comment||"")}</div>
    ${p.state==="OPEN"&&r.comment?`<div class="vact"><button class="btn primary" data-conflict="${p.number}" title="Posts the comment above on the PR. It does not approve or request changes.">Post comment to the author</button></div>`:""}</div></div>`;
  return "";   // the other outcomes are shown under "Review details"
}
function sinceInner(p,r2){
  if(!moved(p,r2))return"";                       // only when a review has been run and the PR moved on
  const d=S.since[p.number],old=r2.meta.head_sha.slice(0,9),m=r2.meta.gate,g=p.gate;
  const delta=m&&m.added!=null&&g&&g.added!=null?` Main code was ${pm(m)} at the review, now ${pm(g)}.`:"";
  const body=!d?`Checking what changed since ${old}.`
    :d.status==="rewritten"?`The branch history was rewritten since the review (reviewed ${old}, now ${d.head}), probably a force push.`
    :`${d.count} newer commit${d.count===1?"":"s"} since the review (reviewed ${old}, now ${d.head}).${d.only_merges?" They only merge the base branch, so the review may still hold.":""}${delta}`;
  const list=d&&d.commits&&d.commits.length?`<ul class="cl">${d.commits.map(c=>`<li><code>${esc(c.sha)}</code> ${esc(c.subject)} <span style="opacity:.75">${esc(c.author||"")}, ${ago(c.date)} ago</span></li>`).join("")}</ul>`:"";
  return body+list;
}
async function loadSince(it){
  await Promise.all(it.related.filter(p=>p.state==="OPEN").map(async p=>{
    const r2=S.reports["pr"+p.number];if(!moved(p,r2)){delete S.since[p.number];return}
    if(S.since[p.number]&&S.since[p.number].head===p.head.slice(0,9))return;
    S.since[p.number]=await api(`/api/pr-since?repo=${encodeURIComponent(repo())}&kind=pr&number=${p.number}&since=${r2.meta.head_sha}`).catch(()=>null)}));
  if(S.items[S.sel]===it)renderDetail();
}
function filesHTML(p){
  const g=p.gate;if(!g||!(g.files_list||[]).length)return"";
  return det("pf"+p.number,`Main files changed: ${pm(g)} in ${g.files} file${g.files===1?"":"s"}`,`<ul class="fl">${g.files_list.map(f=>`<li><code>${esc(f.path)}</code> <span class="add">+${f.additions}</span> <span class="del">\u2212${f.deletions}</span></li>`).join("")}${g.files>g.files_list.length?`<li class="mut">and ${g.files-g.files_list.length} more</li>`:""}</ul><div class="mut" style="margin-top:4px">Not counted: ${g.excluded.tests} test lines, ${g.excluded.docs} docs lines.</div>`,false);
}
function wfBanner(p){
  const w=S.wf[p.number];if(!w||!w.runs||!w.runs.length||p.state!=="OPEN")return"";
  const names=[...new Set(w.runs.map(r=>r.name))];
  return `<div class="wf"><span><b>${w.runs.length} workflow run${w.runs.length>1?"s are":" is"} waiting for approval.</b> ${esc(names.join(", "))}</span>${CFG.approve_ci?`<button class="btn sm" data-wf="${p.number}" title="Let GitHub run this PR's CI">Approve and run workflows</button>`:`<span class="mut">Approve them on GitHub</span>`}</div>`;
}
const ACT={close_pr:"closed",update_branch:"updated the branch of",approve_workflows:"approved the workflows of",approve:"approved",comment:"commented on",request_changes:"requested changes on",close:"closed",merge:"merged",auto_merge:"turned on auto-merge for"};
const lastAction=(kind,n)=>[...S.actions].reverse().find(a=>a.kind===kind&&a.number===n);
const stOf=p=>p.isDraft&&p.state==="OPEN"?"draft":p.state.toLowerCase();
const stLabel=st=>st==="draft"?"Draft":st[0].toUpperCase()+st.slice(1);
const relOf=p=>p.relation==="fixes"?"Says it fixes this issue":p.relation==="linked"?"Linked to this issue":"Mentions this issue";
function prRow(p){
  const st=stOf(p),b=busy("pr",p.number),r2=b?null:S.reports["pr"+p.number],pr=r2?.report,v=b?null:pr?.verdict||p.verdict,kk=jk("pr",p.number),jerr=S.jobs[kk]?.status==="error";
  const w=S.wf[p.number],nwf=w&&w.runs&&w.runs.length&&p.state==="OPEN"?w.runs.length:0;
  return `<div class="prwrap"><div class="prrow" data-openpr="${p.number}" tabindex="0" role="button" aria-label="Open the review of PR ${p.number}">
    <span class="pi ${p.state==="OPEN"?"pr-open":p.state==="MERGED"?"pr-merged":"pr-closed"}">${ic("pr",18)}</span>
    <div style="min-width:0"><h4>${esc(p.title)}</h4>
      <div class="pm"><span>#${p.number}</span><span class="state ${st}">${stLabel(st)}</span><span>${esc(p.author)}</span>${p.relation==="fixes"?"":`<span>${relOf(p)}</span>`}</div>
      <div class="pb2">${p.gate?gateBdg(p.gate):""}${decBdg(p.decision)}${r2?.meta?.rebase?.status==="conflict"?bdg("Conflicts with "+r2.meta.rebase.base,"bad"):""}${pr?.meaningful_change?.verdict==="no"?bdg("No meaningful change","warn"):""}${mergeBdg(p)}${v?`<span class="vchip ${v}">${vt(v,"pr")}</span>`:b?"":'<span class="mut">Not reviewed</span>'}${moved(p,r2)?bdg("New commits since this review","warn"):""}${nwf?bdg(`${nwf} workflow runs waiting`,"warn"):""}${b?`<span class="spin"></span><span class="mut">${S.jobs[kk]?.status==="queued"?"Queued":"Reviewing"}</span>`:""}</div></div>
    <a class="ghico sm" href="${esc(p.url)}" target="_blank" rel="noopener" title="Open PR #${p.number} on GitHub" aria-label="Open PR #${p.number} on GitHub" onclick="event.stopPropagation()">${ic("ext",16)}</a>
    <button class="btn sm ${pr?"":"primary"}" data-openpr="${p.number}">${pr?"Open review":"Review"}</button></div>
    ${b||jerr?`<div id="live-pr${p.number}" style="padding:0 16px 12px"></div>`:""}</div>`;
}
// The actions come last, after everything there is to read: read first, then decide. Approving never waits for CI:
// it releases held workflow runs, approves, and (if you choose) turns on auto-merge so GitHub merges when checks pass.
// Your decision as the same flowchart as on an issue: Claude's call, then four branches with their options below.
const PR_BR=[["approve","check","Approve"],["changes","edit","Request changes"],["chat","comment","Dig deeper"],["close","x","Close PR"]];
function decisionHTML(p,pr,open,done,bi){
  if(!open)return"";
  const n=p.number,rec=pr?.review_action,fail=p.gate&&!p.gate.passes,stale=moved(p,S.reports["pr"+n]);
  const held=S.wf[n]?.runs?.length||0,behind=canUpdate(bi),prep=behind||held>0;
  const off=fail||stale?"disabled":"",why=stale?"The PR has new commits since this review. Review it again first.":fail?"Over the size gate, so approving is disabled":"";
  const nowOff=off||prep?"disabled":"",nowWhy=why||(prep?"The branch needs updating or CI has not run yet, so enable auto-merge instead":"Approve and merge right now");
  const sess=!!S.reports["pr"+n]?.meta?.session_id,inl=INL[n]?.draft||inlRunning(n);
  const sug=!pr?"":pr.verdict==="close"?"close":rec==="approve"?"approve":rec==="request_changes"?"changes":"";
  const cur=S.fopen["decpr:"+n]||(inl?"changes":sug||"approve");
  const chatN=((S.chat["pr"+n]||{}).messages||[]).filter(m=>m.role==="user").length;
  const sub={approve:why?(stale?"Review again first":"Over the size gate"):"Merge when CI passes",changes:inl?"Draft in progress":sess?"Comments on lines":"One comment",
    chat:!sess?"Review it first":chatN?`${chatN} question${chatN===1?"":"s"} asked`:"Ask Claude",close:"Without merging"};
  const node=([k,icn,t])=>`<button class="dnode${k===cur?" on":""}${k===sug?" sug":""}" data-dbrpr="${n}:${k}" aria-expanded="${k===cur}" ${k==="chat"&&!sess?"disabled":""}>
    ${k===sug?'<span class="dtag">Suggested</span>':""}<span class="dni">${ic(icn,16)}</span><b>${t}</b><span class="mut">${esc(sub[k])}</span></button>`;
  const opt=(attrs,icn,t,d,dis)=>`<button class="dch" ${attrs} ${dis?"disabled":""}>${ic(icn,14)}<span class="dch-t"><b>${t}</b><span class="mut">${esc(d)}</span></span></button>`;
  let opts="";
  if(cur==="approve")opts=`${abtn(`pr:${n}:auto`,"Approve and enable auto-merge",`data-decide="auto:${n}" ${off}`,"primary",why||"Approve now. GitHub merges it once the required checks pass; you do not wait for CI.")}
      ${abtn(`pr:${n}:now`,"Approve and merge now",`data-decide="now:${n}" ${nowOff}`,"",nowWhy)}
      ${abtn(`pr:${n}:approve`,"Approve only",`data-decide="approve:${n}" ${off}`,"",why||"Approve on GitHub and leave the merge to someone else")}
      ${held>0&&CFG.approve_ci?abtn(`pr:${n}:wf`,"Approve and run workflows",`data-wf="${n}"`,"","Lets CI run on this PR without approving it"):""}
      ${why||nowOff?`<p class="mut dhint">${esc(why||nowWhy)}</p>`:""}
      <details class="dsheet"><summary class="dsh">What approve and enable auto-merge does</summary><ol>${planSteps(p,"auto").map(x=>`<li>${esc(x[0])}</li>`).join("")}</ol>
      <p class="mut">${ciPolicy(S.ci[n],n)}</p></details>`;
  else if(cur==="changes")opts=(inl?"":(sess?opt(`data-rv="request_changes" data-p="${n}"`,"edit","Draft comments on lines","Claude points at the exact lines to change; you edit them before posting"):"")
      +opt(`data-rvplain="${n}"`,"comment","Write one review comment",pr?.review_comment?"Starts from Claude's review comment; you edit it first":"You write the comment")
      +`<p class="mut dhint">You see and can edit everything before it is posted.</p>`)+inlineHTML(n);
  else if(cur==="chat"){const ch=nextChips("pr",n,pr,["review_pr","close","post_review"]);
    opts=opt(`data-decchatpr="${n}"`,"comment","Open the chat","Ask follow-up questions in this PR's Claude session")+(ch?`<div class="dnext"><span class="mut">Or ask Claude to:</span>${ch}</div>`:"")}
  else opts=opt(`data-closepr="${n}"`,"x","Close without merging","You see and can edit the closing comment before it is posted");
  return `<section class="decide" id="decide"><h3>Your decision</h3>
    ${pr?`<div class="vban ${pr.verdict} drec"><span class="bi">${ic(VI[pr.verdict]||"flag",16)}</span><div><b>Claude suggests: ${esc(vt(pr.verdict,"pr"))}</b><p>${mdIn(pr.verdict_reason)}</p></div></div>`
      :`<p class="mut" style="margin:-6px 0 12px">Claude has not reviewed this PR. You can decide without a review: the comment boxes start empty, and nothing is checked for you.</p>`}
    <div class="dflow"><div class="dtrunk"></div><div class="dbranches" style="--n:${PR_BR.length}">${PR_BR.map(node).join("")}</div>
    <div class="dchs" data-for="${cur}">${opts}</div></div>
    ${done?`<p class="ddone">You ${ACT[done.action]||done.action} this on ${esc(done.ts)}.</p>`:""}</section>`;
}
const rulingMeta=(p,r2)=>`${decBdg(p.decision)}${branchBdg(p)}`;
// The review buttons: one verb ("Review"), and a clear choice of session when the issue has one.
const SAME_TIP="Reviews it inside the issue's Claude session. It already knows the root cause and the failing test, so it is faster.",NEW_TIP="Starts a fresh Claude session with no memory of the issue.";
function reviewBtns(p,pr,hasSess,b,open){
  if(!open)return"";const n=p.number;
  if(b)return `<button class="btn" disabled title="Claude is already ${S.jobs[jk("pr",n)]?.status==="queued"?"queued to review":"reviewing"} this PR."><span class="spin"></span>${S.jobs[jk("pr",n)]?.status==="queued"?"Queued":"Reviewing"}</button>`;
  if(pr)return `<button class="btn" data-pr="${n}"${hasSess?` data-same="1"`:""} title="${hasSess?SAME_TIP:NEW_TIP}">${ic("play",14)}Review again</button>`;
  return hasSess?`<button class="btn primary" data-pr="${n}" data-same="1" title="${SAME_TIP}">${ic("play",14)}Review in the issue's session (faster)</button><button class="btn" data-pr="${n}" title="${NEW_TIP}">${ic("play",14)}Review in a new session</button>`
    :`<button class="btn primary" data-pr="${n}" title="${NEW_TIP}">${ic("play",14)}Review PR #${n}</button><button class="btn" disabled title="${NEED_ISSUE}">${ic("play",14)}Review in the issue's session (faster)</button><span class="mut hint">${NEED_ISSUE}</span>`;
}
const NEED_ISSUE="Analyze the issue first to review a PR inside its session.";
function prReviewHTML(it,p){
  ensurePr(p);
  const st=stOf(p),b=busy("pr",p.number),ts=S.viewTs["pr"+p.number],r2=b?null:S.reports["pr"+p.number+(ts?"@"+ts:"")],pr=r2?.report,kk=jk("pr",p.number),jerr=S.jobs[kk]?.status==="error";  // a running review hides the previous report
  const ir=S.reports["issue"+it.number],hasSess=!!ir?.meta?.session_id,open=p.state==="OPEN",done=lastAction("pr",p.number);
  const acts=reviewBtns(p,pr,hasSess,b,open);
  // After a review the rest lives in the same menu as on an issue: copy as markdown, a second way to review, Terminal.
  const more=pr&&!b?`<details class="more" id="more"><summary class="btn" aria-label="More actions" title="More actions">\u22ef</summary><div class="menu"><button data-cppr="${p.number}">${ic("copy",14)}Copy as markdown</button>${hasSess&&open?`<button data-pr="${p.number}" title="${NEW_TIP}">${ic("play",14)}Review again in a new session</button>`:""}${r2?.meta?.session_id?`<button data-rc="${p.number}" title="Open this Claude session in a new Terminal window">${ic("term",14)}Open in Terminal</button>`:""}</div></details>`:"";
  const bi=S.branch[p.number],reviewed=!!pr?.minimal,sid=r2?.meta?.session_id,par=r2?.meta?.mode==="resume"?r2.meta.parent_issue:null,labs=prLabels(p.number);
  let h=`<button class="btn sm" data-prback="1" style="margin-bottom:12px">Back to related PRs</button>
  <div class="dhead"><div class="dtop"><a class="ghico" href="${esc(p.url)}" target="_blank" rel="noopener" title="Open PR #${p.number} on GitHub" aria-label="Open PR #${p.number} on GitHub">${ic("ext",16)}</a><h2>${esc(p.title)}</h2>
    <div class="meta"><span>#${p.number}</span><span class="state ${st}">${stLabel(st)}</span><span>by ${esc(p.author)}</span>${p.relation==="fixes"?"":`<span>${relOf(p)}</span>`}${par?`<span>Reviewed in issue #${par}'s session</span>`:""}${sid&&sid===ir?.meta?.session_id?`<span id="sessChipPr" data-sid="${esc(sid)}">${sessChip(sid)}</span>`:""}</div>
    ${labs.length?`<div class="labels">${labs.map(l=>`<span class="chip">${esc(l)}</span>`).join("")}</div>`:""}
    ${reviewed?"":`<div class="badges" style="margin:10px 0 0">${p.gate?gateBdg(p.gate):""}${rulingMeta(p,r2)}${open?ciBdg(S.ci[p.number]):""}</div>`}</div>
    <div class="bar">${acts}${more}</div>
    ${ts?`<div class="oldban">Viewing the review from ${esc(r2?.meta?.analyzed_at||"an earlier run")}. <button class="btn sm" data-latestpr="${p.number}">Back to latest</button></div>`:""}
    ${jerr?`<div class="err retry"><span>${esc(S.jobs[kk].error)}</span><button class="btn sm" data-retry="pr:${p.number}">Retry</button></div>`:""}</div>
  ${b||jerr?`<div id="live-pr${p.number}"></div>`:""}${ts?"":changedBanner(p,r2)}${rebaseBanner(p,r2)}${b?wfBanner(p):""}`;
  if(!pr)return h+`<div class="panel" style="margin-top:12px"><div class="ph"><b>${b?"Claude is reviewing this PR":"Not reviewed yet"}</b>${b?"Follow along in the live panel above.":"Review it to check that the change is minimal, fixes the issue, passes the issue's test, and has enough tests. Or decide below without a review."}</div></div>${feedbackHTML(p)}${filesHTML(p)}${b||ts?"":decisionHTML(p,null,open,done,bi)}`;
  if(!reviewed)return h+`<div class="panel" style="margin-top:12px"><div class="pb">${reviewHTML(pr,p.gate)}</div></div>${feedbackHTML(p)}${ts?"":decisionHTML(p,null,open,done,bi)}${r2?.meta?costHTML(r2.meta,"pr"):""}`;
  const risks=pr.risks||[];
  h+=`<section class="ruling ${pr.verdict}" style="margin-top:12px">
    <div class="rl-top"><div class="rl-v"><span class="rl-i">${ic(VI[pr.verdict],18)}</span><h3>${vt(pr.verdict,"pr")}</h3>${pr.confidence&&pr.confidence!=="high"?`<span>${esc(pr.confidence[0].toUpperCase()+pr.confidence.slice(1))} confidence.</span>`:""}</div>
      <p class="rl-why">${mdLite(pr.verdict_reason)}</p><p class="rl-sum">${mdLite(pr.summary)}</p>
      ${nextChips("pr",p.number,pr)?`<div class="vact dnext"><span class="mut">Or ask Claude to:</span>${nextChips("pr",p.number,pr)}</div>`:""}</div>
    ${ledgerHTML(ledgerRows(pr,p.gate,S.ci[p.number],p.number))}
    <div class="rl-meta">${rulingMeta(p,r2)}</div></section>
  ${labelsHTML("pr",p.number,pr,labs)}
  ${feedbackHTML(p)}
  ${det("pi"+p.number,risks.length?`Impact and risks (${risks.length})`:"Impact",`<p>${mdLite(pr.impact||"")}</p>${risks.length?`<ul>${risks.map(x=>`<li>${mdLite(x)}</li>`).join("")}</ul>`:""}`,false)}
  ${p.gate&&p.gate.passes?filesHTML(p):""}
  ${det("rd"+p.number,"Review details",reviewMetaHTML(p,r2),false)}
  ${r2?.meta?.session_id?`<div class="talk"><button class="btn sm" data-term="1">${ic("comment",14)}Talk to Claude about this PR</button></div>`:`<p class="mut talk">${needSess("pr")}</p>`}
  ${prHistHTML(p,ts)}${ts?"":decisionHTML(p,pr,open,done,bi)}${costHTML(r2.meta,"pr")}`;
  return h;
}
// What a review was based on: commits compared and branch state.
function reviewMetaHTML(p,r2){
  const r=r2?.meta?.rebase,t=r&&({up_to_date:`Reviewed on the latest ${r.base} (${r.base_sha}).`,rebased:`Reviewed after a local rebase onto the latest ${r.base} (${r.base_sha}), ${r.behind} commit${r.behind===1?"":"s"} newer than the PR was. Nothing was pushed.`,error:`The branch could not be rebased onto ${r.base}, so it was reviewed as submitted.`})[r.status];
  return `${latestHTML(p,r2)}${comparedHTML(p,r2)}${t?`<div class="mut" style="margin-top:6px;font-size:12.5px">${t}</div>`:""}`;
}
// Wide screens: the selected PR's review next to the issue, with a switcher when several PRs are linked.
function splitPrHTML(it){
  const p=it.related.find(x=>x.number===S.prView)||it.related[0];
  if(S.prView!==p.number){S.prView=p.number;loadChat("pr",p.number);loadFeedback(p.number);loadBranch(p.number);loadCI(p.number);loadCIAuto()}
  const sw=it.related.length>1?`<div class="prsw" role="tablist" aria-label="Related PRs">${it.related.map(x=>`<button class="btn sm" role="tab" data-openpr="${x.number}" aria-selected="${x.number===p.number}">${ic("pr",14)}#${x.number}<span class="state ${stOf(x)}">${stLabel(stOf(x))}</span></button>`).join("")}</div>`:"";
  return sw+prReviewHTML(it,p).replace(/<button class="btn sm" data-prback="1"[^>]*>[^<]*<\/button>/,"");
}
function prsHTML(it){
  if(!it.related.length)return `<div class="panel"><div class="ph"><b>No related PRs</b>Nobody has opened a PR that mentions or fixes this issue yet.</div></div>`;
  if(S.prView){const p=it.related.find(x=>x.number===S.prView);if(p)return prReviewHTML(it,p);S.prView=null}
  const hasSess=!!S.reports["issue"+it.number]?.meta?.session_id;
  return `${hasSess?"":`<div class="note">${NEED_ISSUE}</div>`}<div class="panel">${it.related.map(prRow).join("")}</div>`;
}

// Copy a PR review as markdown, from the same menu place as on an issue.
document.addEventListener("click",e=>{const b=e.target.closest("[data-cppr]");if(!b)return;
  const n=+b.dataset.cppr,ts=S.viewTs["pr"+n],R=S.reports["pr"+n+(ts?"@"+ts:"")]?.report,p=S.items[S.sel]?.related.find(x=>x.number===n);
  if(R&&p)navigator.clipboard.writeText(mdPr(p,R,p.gate)).then(()=>toast("Copied"))});
// The open-session chip in the PR header changes as the session opens, works and closes.
setInterval(()=>{const c=$("#sessChipPr");if(c&&S.sess)c.innerHTML=sessChip(c.dataset.sid)},4000);
