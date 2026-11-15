/* The bell at the top right: events, toasts, history. */
/* ----- notifications (top right) ----- */
const NOTE_ICON={ok:"check",error:"alert"};
let noteReady=false;S.notes=[];S.noteMax=0;S.readId=0;S.clearId=0;S.unreadAtOpen=0;
try{S.readId=+localStorage.readId||0;S.clearId=+localStorage.clearId||0}catch{}
const saveNotes=()=>{try{localStorage.readId=S.readId;localStorage.clearId=S.clearId}catch{}};
const unread=()=>S.notes.filter(e=>e.id>S.readId&&e.id>S.clearId).length;
function drawBell(){const n=unread(),b=$("#nbadge");b.textContent=n>9?"9+":n;b.hidden=!n;$("#bell").setAttribute("aria-label",n?`Notifications, ${n} unread`:"Notifications")}
function drawNotes(){
  const list=S.notes.filter(e=>e.id>S.clearId).slice().reverse();
  $("#nlist").innerHTML=list.length?list.map(e=>`<button class="ni ${e.id>S.unreadAtOpen?"new":""}" data-nid="${e.id}"><span class="nico ${e.status==="error"?"n-err":"n-ok"}">${ic(NOTE_ICON[e.status]||"check",16)}</span><span class="ntb"><b>${esc(e.title)}</b>${e.detail?`<span>${esc(e.detail)}</span>`:""}<span class="nw">${ago(e.ts.replace(" ","T"))} ago</span></span></button>`).join("")
    :`<div class="nempty">Nothing yet. Finished reviews and the actions you approve show up here.</div>`;
}
function popNote(e){
  const el=document.createElement("div");el.className="nt "+(e.status==="error"?"n-err":"n-ok");el.setAttribute("role","status");
  el.innerHTML=`<span class="nico ${e.status==="error"?"n-err":"n-ok"}">${ic(NOTE_ICON[e.status]||"check",16)}</span><div class="ntb"><b>${esc(e.title)}</b>${e.detail?`<span>${esc(e.detail)}</span>`:""}</div><button class="ntx" aria-label="Dismiss">${ic("x",14)}</button>`;
  const kill=()=>el.remove();
  el.querySelector(".ntx").onclick=ev=>{ev.stopPropagation();kill()};
  el.onclick=()=>{kill();openNote(e)};
  const box=$("#nt");box.appendChild(el);while(box.children.length>4)box.firstChild.remove();
  setTimeout(kill,e.status==="error"?10000:6000);
}
function openNote(e){
  $("#npanel").classList.remove("on");
  const web=()=>{if(e.url)window.open(e.url,"_blank","noopener")};
  if(e.repo&&e.repo!==repo())return web();
  let x=e.issue?S.items.findIndex(i=>i.number===e.issue):-1;
  if(x<0&&e.pr)x=S.items.findIndex(i=>i.related.some(p=>p.number===e.pr));
  if(x<0)return web();               // not on this page: open it on GitHub
  select(x,true);
  if(e.pr&&S.items[x].related.some(p=>p.number===e.pr)){S.tab="prs";S.prView=e.pr;loadChat("pr",e.pr);loadFeedback(e.pr);loadBranch(e.pr)}
  else S.tab=e.type==="chat"?"chat":"analysis";
  renderDetail();
}
async function pollEvents(){
  if(!noteReady)return;
  let d;try{d=await api(`/api/events?after=${S.noteMax}&limit=50`)}catch{return}
  if(!d.length)return;
  d.forEach(e=>{S.notes.push(e);S.noteMax=Math.max(S.noteMax,e.id)});S.notes=S.notes.slice(-80);
  d.slice(-3).forEach(popNote);drawBell();if($("#npanel").classList.contains("on")){S.readId=S.noteMax;saveNotes();drawNotes();drawBell()}
}
async function initEvents(){
  const d=await api("/api/events?after=0&limit=50").catch(()=>[]);
  S.notes=d;S.noteMax=d.length?d[d.length-1].id:0;
  if(!localStorage.readId){S.readId=S.noteMax;saveNotes()}   // the very first visit: older events count as read
  drawBell();noteReady=true;setInterval(pollEvents,2500);
}
$("#bell").onclick=e=>{e.stopPropagation();const p=$("#npanel");
  if(p.classList.toggle("on")){S.unreadAtOpen=S.readId;S.readId=S.noteMax;saveNotes();drawNotes();drawBell()}};
$("#npanel").onclick=e=>{e.stopPropagation();const b=e.target.closest("[data-nid]");if(b){const ev=S.notes.find(x=>x.id===+b.dataset.nid);if(ev)openNote(ev)}};
$("#nclear").onclick=()=>{S.clearId=S.noteMax;saveNotes();drawNotes();drawBell()};
document.addEventListener("click",()=>$("#npanel").classList.remove("on"));
