/* What-next buttons and the chat with the analysis session. */
/* ----- what next, and chat with the same session ----- */
const NOTEST_MSG="Try to build a minimal failing test for this. If a test does not make sense here, run the right tool to verify it (for example pip-audit for a dependency issue) and show me the output.";
const SUGG={issue:["Check that the failing test is valid","Try to reproduce it again","What would you check next?"],pr:["Does the issue's test really cover this?","Check an edge case you flagged","What would you ask the author?"]};
const NS_ICON={review_pr:"pr",validate_test:"check",investigate:"search",close:"x",reply:"comment",post_review:"flag",other:"play"};
const chatBusy=(kind,n)=>["queued","running"].includes(S.jobs[jk(kind,n)+"__chat"]?.status);
const sidOf=(kind,n)=>{const ts=kind==="issue"?S.viewTs[n]:null;return S.reports[kind+n+(ts?"@"+ts:"")]?.meta?.session_id};
function nextChips(kind,n,R){return((R&&R.next_steps)||[]).map((x,i)=>`<button class="nchip" data-ns="${kind}:${n}:${i}" title="${esc(x.message)}">${ic(NS_ICON[x.kind]||"play",14)}<span>${esc(x.label)}</span></button>`).join("")}
function nextHTML(kind,n,R){
  const st=(R&&R.next_steps)||[];if(!st.length)return"";
  return `<div class="next"><div class="nh">What next?</div><div class="nchips">${st.map((x,i)=>`<button class="nchip" data-ns="${kind}:${n}:${i}" title="${esc(x.message)}">${ic(NS_ICON[x.kind]||"play",14)}<span>${esc(x.label)}</span></button>`).join("")}</div></div>`;
}
function mdLite(t){
  return esc(t).replace(/```(?:\w+)?\n([\s\S]*?)```/g,(_,c)=>`<pre><code>${c}</code></pre>`).replace(/`([^`\n]+)`/g,"<code>$1</code>").replace(/\*\*([^*\n]+)\*\*/g,"<b>$1</b>");
}
function msgsHTML(kind,n){
  const sid=sidOf(kind,n),ms=((S.chat[kind+n]||{}).messages||[]).filter(m=>!m.sid||m.sid===sid);
  if(!ms.length)return `<div class="ch-empty">No messages yet. Pick a suggestion or tell Claude what to do.</div>`;
  return ms.map(m=>m.role==="user"?`<div class="msg user">${esc(m.text)}</div>`:m.role==="error"?`<div class="msg err">${esc(m.text)}</div>`
    :`<div class="msg bot">${mdLite(m.text)}<div class="mm">${m.cost!=null?money(m.cost)+", ":""}${m.turns?m.turns+" turns, ":""}${m.actions?m.actions+" actions, ":""}${m.seconds||0}s</div></div>`).join("");
}
function drawChat(kind,n){const b=$("#cb-"+kind+n);if(!b)return;b.innerHTML=msgsHTML(kind,n);b.scrollTop=b.scrollHeight}
function chatHTML(kind,n,R,meta,tall){
  if(!meta?.session_id)return `<div class="panel"><div class="ph" style="padding:20px"><b>Chat is not available</b>Analyze again to start a session you can talk to.</div></div>`;
  const id=kind+n,run=chatBusy(kind,n);
  const extra=((R&&R.next_steps)||[]).filter(x=>["validate_test","investigate","other","reply"].includes(x.kind)).map(x=>[x.label,x.message]);
  const sugg=[...extra,...SUGG[kind].map(t=>[t,t])].slice(0,4);
  return `<div class="chat${tall?" tall":""}" id="chat-${id}"><div class="ch-h"><b>Talk to Claude</b><span class="mut">This is the same session as the analysis</span><span class="sp"></span>
    <button class="btn sm" data-chat-update="${kind}:${n}" ${run?"disabled":""} title="Ask Claude to rewrite its report using what you discussed">Update the report</button>
    <button class="btn sm" data-chat-term="${kind}:${n}" title="Open this session in a new Terminal window">${ic("term",14)}Terminal</button></div>
    <div class="ch-body" id="cb-${id}">${msgsHTML(kind,n)}</div>
    ${run?`<div id="chat-live-${id}"></div>`:""}
    <div class="rules" id="rules-${id}">${rulesHTML(kind,n)}</div>
    <div class="ch-sugg">${sugg.map(([l,t])=>`<button class="nchip" data-sugg="${kind}:${n}" data-text="${esc(t)}" ${run?"disabled":""}><span>${esc(l)}</span></button>`).join("")}</div>
    <div class="ch-in"><textarea id="ci-${id}" rows="2" placeholder="Tell Claude what to do next. Enter sends, Shift+Enter adds a line.">${esc(S.draft[id]||"")}</textarea><button class="btn primary" data-send="${kind}:${n}" ${run?"disabled":""}>Send</button></div></div>`;
}
function prChat(p,pr){
  if(!pr)return"";const r2=S.reports["pr"+p.number],open=!!S.chatOpen["pr"+p.number];
  return `<div style="margin-top:14px">${nextHTML("pr",p.number,pr)}</div><div style="margin-top:2px"><button class="btn sm" data-chat-toggle="pr:${p.number}">${ic("comment",14)}${open?"Hide chat":"Chat about this PR"}</button></div>${open?chatHTML("pr",p.number,pr,r2?.meta):""}`;
}
async function loadChat(kind,n){
  const d=await api(`/api/chat?repo=${encodeURIComponent(repo())}&kind=${kind}&number=${n}`).catch(()=>null);
  if(d){S.chat[kind+n]=d;drawChat(kind,n);loadRules(kind,n)}
}
async function sendChat(kind,n,text){
  text=(text||"").trim();if(!text)return;
  if(chatBusy(kind,n)){toast("Claude is still replying");return}
  if(kind==="issue")S.tab="chat";
  try{await post("/api/chat",{repo:repo(),kind,number:n,message:text,ts:(kind==="issue"?S.viewTs[n]:"")||""});
    S.draft[kind+n]="";S.chatOpen[kind+n]=true;delete S.live[jk(kind,n)+"__chat"];
    const c=S.chat[kind+n]||(S.chat[kind+n]={messages:[]});c.messages.push({role:"user",text,sid:sidOf(kind,n)});
    await poll();renderDetail();drawChat(kind,n);$("#chat-"+kind+n)?.scrollIntoView({block:"nearest"});livePoll();
  }catch(e){toast(e.message)}
}
async function refreshReport(kind,n){
  delete S.live[jk(kind,n)];
  try{await post("/api/refresh",{repo:repo(),kind,number:n,ts:(kind==="issue"?S.viewTs[n]:"")||""});toast("Claude is updating the report");await poll();livePoll()}catch(e){toast(e.message)}
}
function nextStep(kind,n,i){
  const it=S.items[S.sel],R=kind==="issue"?S.reports["issue"+n+(S.viewTs[n]?"@"+S.viewTs[n]:"")]?.report:S.reports["pr"+n]?.report,x=R?.next_steps?.[i];
  if(!x||!it)return;
  if(x.kind==="review_pr"&&x.target&&kind==="issue"){S.tab="prs";S.prView=x.target;loadFeedback(x.target);loadBranch(x.target);analyze("pr",x.target,it.number);return}   // reviewed in the issue's own session
  if(x.kind==="close"&&kind==="issue"){closeIssue(it,R);return}
  if(x.kind==="post_review"&&kind==="pr"){document.querySelector("#decide")?.scrollIntoView({block:"center"});toast("Use the decision buttons at the bottom");return}
  sendChat(kind,n,x.message);
}
