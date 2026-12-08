/* What-next buttons and the chat with the analysis session. */
/* ----- what next, and chat with the same session ----- */
const NOTEST_MSG="Try to build a minimal failing test for this. If a test does not make sense here, run the right tool to verify it (for example pip-audit for a dependency issue) and show me the output.";
const SUGG={issue:["Check that the failing test is valid","Try to reproduce it again","What would you check next?"],pr:["Does the issue's test really cover this?","Check an edge case you flagged","What would you ask the author?"]};
const NS_ICON={review_pr:"pr",validate_test:"check",investigate:"search",close:"x",reply:"comment",post_review:"flag",other:"play"};
const chatBusy=(kind,n)=>["queued","running"].includes(S.jobs[jk(kind,n)+"__chat"]?.status);
const chatWord=(kind,n)=>S.jobs[jk(kind,n)+"__chat"]?.status==="queued"?"Queued":"Replying\u2026";
const WAIT_TIP="Claude is still replying. You can send again when it finishes.";
const needSess=kind=>kind==="pr"?"Review the PR first, then you can chat about it.":"Analyze the issue first, then you can chat about it.";
const lastUserText=(kind,n)=>[...((S.chat[kind+n]||{}).messages||[])].reverse().find(m=>m.role==="user")?.text||"";
const sidOf=(kind,n)=>{const ts=kind==="issue"?S.viewTs[n]:null;return S.reports[kind+n+(ts?"@"+ts:"")]?.meta?.session_id};
function nextChips(kind,n,R,skip){return((R&&R.next_steps)||[]).map((x,i)=>(kind==="pr"&&x.kind==="post_review")||(skip||[]).includes(x.kind)?"":`<button class="nchip" data-ns="${kind}:${n}:${i}" title="${esc(x.message)}">${ic(NS_ICON[x.kind]||"play",14)}<span>${esc(x.label)}</span></button>`).join("")}
function nextHTML(kind,n,R){
  const st=(R&&R.next_steps)||[];if(!st.length)return"";
  return `<div class="next"><div class="nh">What next?</div><div class="nchips">${st.map((x,i)=>`<button class="nchip" data-ns="${kind}:${n}:${i}" title="${esc(x.message)}">${ic(NS_ICON[x.kind]||"play",14)}<span>${esc(x.label)}</span></button>`).join("")}</div></div>`;
}
/* A small markdown reader for Claude's replies: headings, lists, links, bold, italic, inline code and fenced code blocks (with a Copy button). Everything is escaped first. */
function mdLite(t){
  const keep=[];const hold=h=>{keep.push(h);return `\u0000${keep.length-1}\u0000`};
  let s=esc(t).replace(/```([\w+-]*)[^\S\n]*\n?([\s\S]*?)```/g,(_,l,c)=>hold(`<div class="cb"><div class="cb-h"><span>${l||"code"}</span><button class="cpy" data-copy-code title="Copy this code">${ic("copy",13)}<span>Copy</span></button></div><pre><code>${c.replace(/\n$/,"")}</code></pre></div>`))
    .replace(/`([^`\n]+)`/g,(_,c)=>hold(`<code>${c}</code>`));
  const inl=x=>x.replace(/\*\*([^*\n]+)\*\*/g,"<b>$1</b>").replace(/(^|[^*\w])\*([^*\s][^*\n]*?)\*(?![*\w])/g,"$1<i>$2</i>")
    .replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g,'<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');
  const out=[];let para=[],list=null;
  const flush=()=>{if(para.length){out.push("<p>"+para.map(inl).join("<br>")+"</p>");para=[]}if(list){out.push(`<${list.t}>${list.i.map(x=>"<li>"+inl(x)+"</li>").join("")}</${list.t}>`);list=null}};
  for(const line of s.split("\n")){
    let m;
    if(!line.trim()){flush()}
    else if(/^\u0000\d+\u0000$/.test(line.trim())){flush();out.push(line.trim())}
    else if((m=line.match(/^\s{0,3}#{1,6}\s+(.*)$/))){flush();out.push(`<h5>${inl(m[1])}</h5>`)}
    else if((m=line.match(/^\s*([-*])\s+(.*)$/))||(m=line.match(/^\s*(\d+)[.)]\s+(.*)$/))){const t=/\d/.test(m[1])?"ol":"ul";if(para.length||(list&&list.t!==t))flush();(list=list||{t,i:[]}).i.push(m[2])}
    else{if(list)flush();para.push(line)}
  }
  flush();
  return out.join("").replace(/\u0000(\d+)\u0000/g,(_,i)=>keep[+i]);
}
// Copy a message or a code block.
document.addEventListener("click",e=>{
  const b=e.target.closest("[data-copy-msg],[data-copy-code]");if(!b)return;
  const txt=b.hasAttribute("data-copy-code")?b.closest(".cb")?.querySelector("code")?.textContent:b.dataset.copyMsg;
  if(txt==null)return;
  navigator.clipboard.writeText(txt).then(()=>{const l=b.querySelector("span");if(l){const o=l.textContent;l.textContent="Copied";setTimeout(()=>{l.textContent=o},1200)}else toast("Copied",{kind:"ok"})},()=>toast("Could not copy",{kind:"error"}));
});
/* One timeline for one Claude session: the issue analysis, each PR review run in that session, and the conversation, in order. */
const nowStr=()=>{const d=new Date(),p=x=>String(x).padStart(2,"0");return `${d.getFullYear()}-${p(d.getMonth()+1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`};
const EV_TXT={new:"Issue analyzed",resume:"Issue analyzed again",refresh:"Report updated from the chat"};
const tlAt=x=>(x||"").slice(5,16);
function timeline(kind,n){
  const it=S.items[S.sel],sid=sidOf(kind,n),cur=kind+n,out=[];
  if(!it)return out;
  const prs=it.related.map(p=>p.number);
  if(sid){
    (S.hist["issue"+it.number]||[]).filter(h=>h.session_id===sid&&h.analyzed_at).forEach(h=>out.push({at:h.analyzed_at,ev:"issue",n:it.number,h}));
    prs.forEach(pn=>(S.hist["pr"+pn]||[]).filter(h=>h.session_id===sid&&h.analyzed_at).forEach(h=>out.push({at:h.analyzed_at,ev:"pr",n:pn,h})));
  }
  // The same session can be talked to from the issue and from its PR, so both transcripts belong in one view.
  [["issue"+it.number,"Issue #"+it.number],...prs.map(pn=>["pr"+pn,"PR #"+pn])].forEach(([key,label])=>{
    let last="";((S.chat[key]||{}).messages||[]).filter(m=>m.sid?m.sid===sid:key===cur).forEach(m=>{const at=m.ts||last;last=at;out.push({at,msg:m,from:key===cur?"":label})})});
  return out.map((o,i)=>({...o,i})).sort((x,y)=>x.at<y.at?-1:x.at>y.at?1:(!!y.ev-!!x.ev)||x.i-y.i);
}
function evHTML(o){
  const h=o.h,v=h.verdict,meta=`${tlAt(h.analyzed_at)}${h.cost!=null?", "+money(h.cost):""}`;
  const chip=v?`<span class="vchip ${v}">${vt(v,o.ev)}</span>`:"";
  return o.ev==="issue"
    ?`<button class="tl-ev" data-tl="issue:${o.n}" title="Open the analysis">${ic("bug",14)}<b>${EV_TXT[h.mode]||"Issue analyzed"}</b>${chip}<span class="mut">${meta}</span></button>`
    :`<button class="tl-ev" data-openpr="${o.n}" title="Open the review of PR #${o.n}">${ic("pr",14)}<b>PR #${o.n} ${h.mode==="refresh"?"report updated":"reviewed"}</b>${chip}<span class="mut">${meta}</span></button>`;
}
function msgHTML(m,from,at){
  const tag=from?`<span class="tl-from">In ${esc(from)}</span>`:"",when=at?`<span class="mt" title="${esc(at)}">${esc(tlAt(at).slice(6))}</span>`:"";
  const cp=`<button class="cpy mcp" data-copy-msg="${esc(m.text)}" title="Copy this message" aria-label="Copy this message">${ic("copy",13)}</button>`;
  const cost=[m.cost!=null?money(m.cost):"",m.turns?m.turns+" turns":"",m.actions?m.actions+" actions":""].filter(Boolean).join(", ");
  return m.role==="user"?`<div class="msg user">${tag}<div class="ut">${esc(m.text)}</div>${when?`<div class="mm">${when}</div>`:""}</div>`
    :m.role==="error"?`<div class="msg err">${ic("alert",14)}<span>${esc(m.text)}</span></div>`
    :`<div class="msg bot"><div class="who"><span class="av">C</span><b>Claude</b>${tag}</div>${cp}<div class="md">${mdLite(m.text)}</div><div class="mm" ${cost?`title="${esc(cost)}"`:""}>${when?when+" \u00b7 ":""}${m.seconds?fm(m.seconds):""}</div></div>`;
}
// What Claude already knows in this session, said once at the top, so a first question needs no setup.
function ctxHTML(kind,n){
  const it=S.items[S.sel],sid=sidOf(kind,n);if(!it)return"";
  const prs=it.related.filter(p=>sidOf("pr",p.number)===sid&&!(kind==="pr"&&p.number===n)).map(p=>"#"+p.number);
  const what=kind==="pr"?`its review of PR #${n}`:`its analysis of issue #${n}`;
  return `<div class="ch-ctx">${ic("bookmark",14)}<span>Claude remembers ${what}${prs.length?` and its review of PR ${prs.join(", ")}`:""}. Ask follow-ups, have it run a test, or try an idea in the code. Nothing is posted to GitHub from here.</span></div>`;
}
function startHTML(kind,n,R){
  return `<div class="ch-start"><b>What do you want to know?</b><div class="ch-cards">${suggList(kind,R).map(([l,t])=>`<button class="ch-card" data-sugg="${kind}:${n}" data-text="${esc(t)}" title="${esc(t)}">${ic("comment",14)}<span>${esc(l)}</span></button>`).join("")}</div></div>`;
}
function suggList(kind,R){
  const extra=((R&&R.next_steps)||[]).filter(x=>["validate_test","investigate","other","reply"].includes(x.kind)).map(x=>[x.label,x.message]);
  return [...extra,...SUGG[kind].map(t=>[t,t])].slice(0,4);
}
function msgsHTML(kind,n){
  const tl=timeline(kind,n),j=S.jobs[jk(kind,n)+"__chat"],msgs=(S.chat[kind+n]||{}).messages||[],run=chatBusy(kind,n);
  // A reply that failed shows in the transcript with a way to try again, unless the saved chat already says so.
  const fail=j?.status==="error"&&msgs.length&&msgs[msgs.length-1].role!=="error"&&lastUserText(kind,n)?`<div class="msg err">${ic("alert",14)}<span>Claude could not reply: ${esc(j.error||"the session failed")}</span><button class="btn sm" data-chat-retry="${kind}:${n}">Retry</button></div>`:"";
  const talked=tl.some(o=>o.msg),R=(kind==="issue"?S.reports["issue"+n+(S.viewTs[n]?"@"+S.viewTs[n]:"")]:S.reports["pr"+n])?.report;
  return ctxHTML(kind,n)+tl.map(o=>o.ev?evHTML(o):msgHTML(o.msg,o.from,o.at)).join("")+(talked||run?"":startHTML(kind,n,R))+fail
    +(run?`<div id="chat-live-${kind}${n}" class="ch-live"></div>`:"");
}
// The analysis and the PR reviews live in other files than the chat, so fetch them for this issue (at most every 10 seconds).
let tlAtLoad={};
async function loadTimeline(it){
  if(!it||Date.now()-(tlAtLoad[it.number]||0)<10000)return;tlAtLoad[it.number]=Date.now();
  await Promise.all([getHist("issue",it.number),...it.related.map(p=>getHist("pr",p.number)),
    ...it.related.map(async p=>{const d=await api(`/api/chat?repo=${encodeURIComponent(repo())}&kind=pr&number=${p.number}`).catch(()=>null);if(d)S.chat["pr"+p.number]=d})]);
  if(S.items[S.sel]===it)document.querySelectorAll(".ch-body").forEach(c=>{const m=c.id.match(/^cb-(issue|pr)(\d+)$/);if(m)drawChat(m[1],+m[2])});
}
function drawChat(kind,n){const b=$("#cb-"+kind+n);if(!b)return;b.innerHTML=msgsHTML(kind,n);if(chatBusy(kind,n))drawLive(jk(kind,n)+"__chat");b.scrollTop=b.scrollHeight}
function chatHTML(kind,n,R,meta){
  if(!meta?.session_id)return `<div class="ch-none"><b>Chat is not available yet</b><span>${needSess(kind)}</span></div>`;
  const id=kind+n,run=chatBusy(kind,n),talked=timeline(kind,n).some(o=>o.msg);loadTimeline(S.items[S.sel]);
  const chips=talked&&!run?`<div class="ch-sugg">${suggList(kind,R).slice(0,3).map(([l,t])=>`<button class="nchip" data-sugg="${kind}:${n}" data-text="${esc(t)}" title="${esc(t)}"><span>${esc(l)}</span></button>`).join("")}</div>`:"";
  return `<div class="chat" id="chat-${id}">
    <div class="ch-body" id="cb-${id}">${msgsHTML(kind,n)}</div>
    <div class="rules" id="rules-${id}">${rulesHTML(kind,n)}</div>
    ${chips}
    <div class="ch-in${run?" busy":""}"><textarea id="ci-${id}" rows="1" placeholder="${run?"Claude is replying. Type your next message meanwhile\u2026":`Ask Claude about ${kind==="pr"?"PR":"issue"} #${n}\u2026`}" aria-label="Message to Claude">${esc(S.draft[id]||"")}</textarea>
      <button class="ch-send" data-send="${kind}:${n}" ${run?`disabled title="${WAIT_TIP}"`:'title="Send (Enter)"'} aria-label="Send">${run?'<span class="spin"></span>':ic("send",16)}</button></div>
    <div class="ch-hint"><span><kbd>Enter</kbd> to send \u00b7 <kbd>Shift</kbd>+<kbd>Enter</kbd> for a new line \u00b7 <kbd>\u2191</kbd> for your last message</span></div></div>`;
}
async function loadChat(kind,n){
  const d=await api(`/api/chat?repo=${encodeURIComponent(repo())}&kind=${kind}&number=${n}`).catch(()=>null);
  if(d){S.chat[kind+n]=d;drawChat(kind,n);loadRules(kind,n)}
}
async function sendChat(kind,n,text){
  text=(text||"").trim();if(!text)return;
  if(chatBusy(kind,n))return;   // the Send button is disabled and says why
  S.termOpen=true;   // the reply shows in the terminal
  // Clear the box at once (the DOM value too: the terminal re-render saves it back into the draft); restore it if sending fails.
  const box=()=>document.querySelectorAll("#ci-"+kind+n),prev=S.draft[kind+n];
  S.draft[kind+n]="";box().forEach(t=>{t.value=""});
  try{await post("/api/chat",{repo:repo(),kind,number:n,message:text,ts:(kind==="issue"?S.viewTs[n]:"")||""});
    S.chatOpen[kind+n]=true;delete S.live[jk(kind,n)+"__chat"];
    const c=S.chat[kind+n]||(S.chat[kind+n]={messages:[]});c.messages.push({role:"user",text,sid:sidOf(kind,n),ts:nowStr()});
    await poll();renderDetail();drawChat(kind,n);$("#chat-"+kind+n)?.scrollIntoView({block:"nearest"});livePoll();
  }catch(e){S.draft[kind+n]=prev||text;box().forEach(t=>{if(!t.value)t.value=S.draft[kind+n]});toast(e.message,{kind:"error"})}
}
async function refreshReport(kind,n){
  delete S.live[jk(kind,n)];
  (S.upd||(S.upd={}))[jk(kind,n)]=1;   // a report update has no step log: the live panel says what it is doing
  try{await post("/api/refresh",{repo:repo(),kind,number:n,ts:(kind==="issue"?S.viewTs[n]:"")||""});toast("Claude is updating the report");await poll();livePoll()}catch(e){delete S.upd[jk(kind,n)];toast(e.message,{kind:"error"})}
}
function nextStep(kind,n,i){
  const it=S.items[S.sel],R=kind==="issue"?S.reports["issue"+n+(S.viewTs[n]?"@"+S.viewTs[n]:"")]?.report:S.reports["pr"+n]?.report,x=R?.next_steps?.[i];
  if(!x||!it)return;
  if(x.kind==="review_pr"&&x.target&&kind==="issue"){S.tab="prs";S.prView=x.target;loadFeedback(x.target);loadBranch(x.target);analyze("pr",x.target,it.number);return}   // reviewed in the issue's own session
  if(x.kind==="close"&&kind==="issue"){closeIssue(it,R);return}
  if(x.kind==="post_review"&&kind==="pr"){document.querySelector("#decide")?.scrollIntoView({block:"center"});toast("Use the decision buttons at the bottom");return}
  sendChat(kind,n,x.message);
}

// Retry a reply that failed: send the last thing you asked again.
document.addEventListener("click",e=>{const b=e.target.closest("[data-chat-retry]");if(!b)return;
  const [k,n]=b.dataset.chatRetry.split(":");delete S.jobs[jk(k,+n)+"__chat"];sendChat(k,+n,lastUserText(k,+n))});
