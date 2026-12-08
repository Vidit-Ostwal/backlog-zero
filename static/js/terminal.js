/* "Ask Claude": a drawer that slides in from the right with the chat with the issue's (or PR's) Claude session.
   It appears once there is a session to talk to. Messages, replies and what Claude is doing are shown here, not in the analysis.
   The chat itself is built in chat.js (one timeline, the working bubble, rules). */
S.termOpen=false;S.termHtml="";S.hist2=S.hist2||{};
// Which session the terminal talks to: the issue's. A PR reviewed in its own session (not the issue's) has its own.
function termTarget(){
  const it=S.items[S.sel];if(!it)return null;
  if(S.termFor&&it.related.some(p=>p.number===S.termFor)){const sp=sidOf("pr",S.termFor);if(sp&&sp!==sidOf("issue",it.number))return {kind:"pr",n:S.termFor}}   // "Dig deeper" on a PR
  if(S.tab==="prs"&&S.prView){const sp=sidOf("pr",S.prView);if(sp&&sp!==sidOf("issue",it.number))return {kind:"pr",n:S.prView}}
  return {kind:"issue",n:it.number};
}
const termReport=t=>{const ts=t.kind==="issue"?S.viewTs[t.n]:"";return S.reports[t.kind+t.n+(ts?"@"+ts:"")]||{}};
function termHead(t,r){
  const sid=r.meta?.session_id,run=chatBusy(t.kind,t.n),it=S.items[S.sel];
  const title=t.kind==="pr"?(it?.related.find(p=>p.number===t.n)?.title||""):(it?.title||"");
  return `<div class="tm-h"><span class="tm-av">${ic("comment",16)}</span><div class="tm-t"><b>Ask Claude</b><span class="tm-w" title="${esc(title)}">${t.kind==="pr"?"PR":"Issue"} #${t.n}${title?" \u00b7 "+esc(title):""}</span></div>
    <span class="sp"></span>
    <button class="tm-b" data-chat-update="${t.kind}:${t.n}" ${run?`disabled title="${WAIT_TIP}"`:`title="Claude rewrites its ${t.kind==="pr"?"review":"analysis"} using what you discussed here"`}>${ic("edit",14)}<span>Update ${t.kind==="pr"?"review":"analysis"}</span></button>
    <button class="tm-i" data-chat-term="${t.kind}:${t.n}" title="Continue this conversation in the Terminal app" aria-label="Continue in the Terminal app">${ic("term",16)}</button>
    <button class="tm-i" id="tmClose" aria-label="Close the chat" title="Close (Esc)">${ic("x",16)}</button></div>
    <div class="tm-s" id="tmSess">${sessChip(sid)}</div>`;
}
function renderTerm(){
  const el=$("#term"),tab=$("#termTab");if(!el||!tab)return;
  const it=S.items[S.sel],t=it&&termTarget(),r=t?termReport(t):{},ok=!!(t&&r.meta?.session_id&&detailOpen());
  if(!it||!detailOpen())S.termOpen=false;                       // leaving the issue slides it away
  tab.hidden=!ok;tab.classList.toggle("busy",!!(t&&chatBusy(t.kind,t.n)));
  const open=ok&&S.termOpen;
  el.classList.toggle("open",open);tab.classList.toggle("open",open);el.setAttribute("aria-hidden",String(!open));tab.setAttribute("aria-expanded",String(open));
  if(typeof syncRoute==="function"&&S.rk==="issue")syncRoute();   // #/issue/N/chat while it is open
  if(!open)return;
  const html=termHead(t,r)+chatHTML(t.kind,t.n,r.report,r.meta,true);
  const sig=html.replace(/<textarea[^>]*>[\s\S]*?<\/textarea>/,"");
  if(sig===S.termHtml&&el.firstChild)return;                     // nothing changed: do not disturb what is being typed
  S.termHtml=sig;
  const ta=el.querySelector("textarea"),had=ta&&document.activeElement===ta,pos=ta?ta.selectionStart:0;
  if(ta)S.draft[ta.id.slice(3)]=ta.value;
  el.innerHTML=html;
  const b=el.querySelector(".ch-body");if(b)b.scrollTop=b.scrollHeight;
  if(chatBusy(t.kind,t.n))drawLive(jk(t.kind,t.n)+"__chat");
  const nt=el.querySelector("textarea");growBox(nt);if(nt&&had){nt.focus();try{nt.setSelectionRange(pos,pos)}catch{}}
}
function openTerm(){
  const t=termTarget();if(!t||!termReport(t).meta?.session_id){toast(needSess(t?.kind||"issue"));return}
  S.termOpen=true;S.termHtml="";loadChat(t.kind,t.n);renderTerm();
  setTimeout(()=>$("#ci-"+t.kind+t.n)?.focus(),260);
}
function closeTerm(){S.termOpen=false;S.termFor=null;renderTerm();}
const toggleTerm=()=>S.termOpen?closeTerm():openTerm();

// Keep it in step with the screen: every re-render of the detail also refreshes the terminal.
{const _rd=renderDetail;renderDetail=function(...a){
  if(S.tab==="chat"){S.tab="analysis";S.termOpen=true}          // old routes and links to the chat tab open the terminal
  const r=_rd.apply(this,a);renderTerm();return r}}

// Clicks inside the terminal: the same chat actions the detail pane handles.
$("#term").addEventListener("click",e=>{
  if(e.target.closest("#tmClose")){closeTerm();return}
  const t=e.target.closest("[data-ns],[data-send],[data-sugg],[data-chat-update],[data-chat-term],[data-tl],[data-openpr],[data-rules],[data-rulesopen],[data-rulesrm],[data-chat-retry]");if(!t)return;
  const d=t.dataset,sp=v=>{const a=v.split(":");return [a[0],+a[1],+a[2]]};
  if(d.ns){const [k,n,i]=sp(d.ns);nextStep(k,n,i)}
  else if(d.send){const [k,n]=sp(d.send);sendChat(k,n,$("#ci-"+k+n)?.value)}
  else if(d.sugg){const [k,n]=sp(d.sugg);sendChat(k,n,d.text)}
  else if(d.chatUpdate){const [k,n]=sp(d.chatUpdate);refreshReport(k,n)}
  else if(d.chatTerm){const [k,n]=sp(d.chatTerm);resumeChat(k,n,k==="issue"?S.viewTs[n]:"")}
  else if(d.tl){closeTerm();S.tab="analysis";S.prView=null;renderDetail();$("#detail").scrollTo(0,0)}
  else if(d.openpr){closeTerm();S.tab="prs";S.prView=+d.openpr;loadChat("pr",+d.openpr);loadFeedback(+d.openpr);loadBranch(+d.openpr);loadCI(+d.openpr);loadCIAuto();renderDetail();$("#detail").scrollTo(0,0)}
  else if(d.rules){const a=d.rules.split(":");rulesAction(a[0],a[1],+a[2])}
  else if(d.rulesopen){openRules()}
  else if(d.rulesrm){const a=d.rulesrm.split(":");post("/api/rules/remove",{target:a[0],index:+a[1]}).then(l=>{S.ruleList=l;drawRulesSide();openRules()}).catch(err=>toast(err.message,{kind:"error"}))}
});
// The message box grows with what you type, up to about eight lines.
const growBox=t=>{if(!t)return;t.style.height="auto";t.style.height=Math.min(t.scrollHeight,180)+"px"};
$("#term").addEventListener("input",e=>{const t=e.target;if(t.matches("textarea[id^=ci-]")){S.draft[t.id.slice(3)]=t.value;growBox(t)}});
// Enter sends; Shift+Enter adds a line; ↑ on an empty box brings back what you sent before.
$("#term").addEventListener("keydown",e=>{
  const t=e.target;if(!t.matches("textarea[id^=ci-]"))return;
  const m=t.id.slice(3).match(/^(issue|pr)(\d+)$/);if(!m)return;
  if(e.key==="Enter"&&!e.shiftKey&&!e.isComposing){e.preventDefault();const k=m[1],n=+m[2],v=t.value.trim();if(v){(S.hist2[k+n]=S.hist2[k+n]||[]).push(v);S.hi=-1}sendChat(k,n,t.value);return}
  if(e.key==="ArrowUp"&&!t.value.includes("\n")&&(t.selectionStart===0||!t.value)){const h=S.hist2[m[1]+m[2]]||[];if(!h.length)return;S.hi=Math.min((S.hi??-1)+1,h.length-1);t.value=h[h.length-1-S.hi];S.draft[t.id.slice(3)]=t.value;growBox(t);e.preventDefault()}
  else if(e.key==="ArrowDown"&&S.hi>=0){const h=S.hist2[m[1]+m[2]]||[];S.hi--;t.value=S.hi>=0?h[h.length-1-S.hi]:"";S.draft[t.id.slice(3)]=t.value;e.preventDefault()}
});
$("#termTab").onclick=toggleTerm;
// Escape slides it away first (a modal or panel on top still goes first).
document.addEventListener("keydown",e=>{
  if(e.key!=="Escape"||!S.termOpen||document.querySelector(".modal.on,.helpbox.on,.npanel.on"))return;
  e.preventDefault();e.stopImmediatePropagation();closeTerm()},true);
// The session chip in the header counts down while it is open.
setInterval(()=>{const c=$("#tmSess");if(c&&S.sess&&S.termOpen){const t=termTarget();if(t)c.innerHTML=sessChip(sidOf(t.kind,t.n))}},2000);
