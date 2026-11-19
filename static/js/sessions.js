/* Open Claude sessions in the sidebar: how many, what each is called, when it closes, and a way to pick a conversation up again. */
const mmss=s=>`${Math.floor(s/60)}:${String(Math.floor(s%60)).padStart(2,"0")}`;
async function loadSessions(){
  const d=await api("/api/sessions").catch(()=>null);if(!d)return;
  S.sess={at:Date.now(),d};drawSessions();
}
/* On an issue: whether its Claude session is still open. A PR review started from it then asks that same session. */
function sessChip(sid){
  const x=sid&&S.sess&&S.sess.d.open.find(o=>o.sid===sid);if(!x)return "";
  const left=x.expires_in==null?null:Math.max(0,x.expires_in-(Date.now()-S.sess.at)/1000);
  return `<span class="sesschip" title="Claude is still open on this issue. Reviewing a PR from here asks this same session, so nothing is loaded again. It closes by itself after a few idle minutes; the conversation is kept."><span class="${x.state==="working"?"spin":"dot ok"}"></span>${x.state==="working"?"Claude is working":"Claude session open"+(left==null?"":` \u00b7 closes in ${mmss(left)}`)}</span>`}
function drawChip(){const c=$("#sessChip");if(!c)return;const it=S.items[S.sel],ts=it&&S.viewTs[it.number];
  c.innerHTML=it?sessChip(S.reports["issue"+it.number+(ts?"@"+ts:"")]?.meta?.session_id):""}
function drawSessions(){
  drawChip();
  const el=$("#lvSide"),c=$("#lvCount");if(!el||!S.sess)return;
  const {d,at}=S.sess,dt=(Date.now()-at)/1000,working=d.open.filter(x=>x.state==="working").length;
  c.textContent=d.open.length?`${d.open.length} of ${d.max}`:"";
  c.title=`${d.open.length} open Claude session${d.open.length===1?"":"s"}, at most ${d.max}. ${working} working.`;
  const row=x=>{const left=x.expires_in==null?null:Math.max(0,x.expires_in-dt);
    return `<div class="lvrow"><button class="qi lvopen" data-lvopen="${esc(x.repo)}:${x.kind}:${x.number}" title="Open ${esc(x.name)}">
      ${x.state==="working"?'<span class="spin"></span>':'<span class="dot ok"></span>'}<span class="lvn">${esc(x.name)}</span><span class="sp"></span>
      <span class="lvt" title="${x.state==="working"?"Working":"Closes in "+mmss(left)+", the conversation is kept"}">${x.state==="working"?"":mmss(left)}</span></button>
      <button class="xs" data-lvclose="${esc(x.sid)}" aria-label="Close ${esc(x.name)}" title="Close now. You can pick the conversation up again later.">${ic("x",12)}</button></div>`};
  const rec=x=>`<div class="lvrow"><button class="qi lvopen" data-lvopen="${esc(x.repo)}:${x.kind}:${x.number}" title="Open the chat. Your next message resumes the conversation."><span class="dot"></span><span class="lvn">${esc(x.name)}</span><span class="sp"></span></button></div>`;
  el.hidden=$("#lvHead").hidden=!(d.open.length||d.recent.length);
  $("#lvHead").title=`A chat stays open for ${mmss(d.idle_sec)} after its last reply, then closes by itself. The conversation is kept.`;
  el.innerHTML=d.open.map(row).join("")
    +(d.recent.length?`<div class="lvsub">${d.open.length?"Resume later":"Recent chats, resume"}</div>${d.recent.map(rec).join("")}`:"");
}
async function openSession(repoName,kind,n){
  if(repoName&&repoName!==repo()){$("#repo").value=repoName;S.mode="issues";S.planTag="";await load(true)}
  $(".app").classList.remove("drawer");
  if(kind==="pr")S.chatOpen["pr"+n]=true;
  jumpTo(kind,n,null,kind==="issue"?"chat":null,"Opened from a Claude session");
}
$("#lvSide")?.addEventListener("click",async e=>{
  const x=e.target.closest("[data-lvclose]");
  if(x){await post("/api/sessions/close",{sid:x.dataset.lvclose}).catch(err=>toast(err.message));loadSessions();return}
  const o=e.target.closest("[data-lvopen]");
  if(o){const i=o.dataset.lvopen.lastIndexOf(":"),j=o.dataset.lvopen.lastIndexOf(":",i-1);
    openSession(o.dataset.lvopen.slice(0,j),o.dataset.lvopen.slice(j+1,i),+o.dataset.lvopen.slice(i+1))}
});
