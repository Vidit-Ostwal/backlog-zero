/* The bell at the top right: events, toasts, history. */
/* ----- notifications (top right) ----- */
const NOTE_ICON={ok:"check",error:"alert"};
let noteReady=false;S.notes=[];S.noteMax=0;S.readId=0;S.clearId=0;S.unreadAtOpen=0;
try{S.readId=+localStorage.readId||0;S.clearId=+localStorage.clearId||0}catch{}
const saveNotes=()=>{try{localStorage.readId=S.readId;localStorage.clearId=S.clearId}catch{}};
const unread=()=>noteGroups().filter(g=>g.fresh).length;
/* One group per issue/PR pair. A PR event is folded into its issue when that issue is on the page. */
function noteKey(e){
  let n=e.issue;
  if(!n&&e.pr){const it=S.items.find(i=>i.related.some(p=>p.number===e.pr));if(it)n=it.number}
  return n?`${e.repo||""}#i${n}`:e.pr?`${e.repo||""}#p${e.pr}`:"g:"+e.type;
}
function noteGroups(){
  const m=new Map();
  S.notes.filter(e=>e.id>S.clearId).forEach(e=>{
    const k=noteKey(e);let g=m.get(k);if(!g)m.set(k,g={key:k,events:[],fresh:0,err:false});
    g.events.push(e);if(e.id>S.readId){g.fresh++;if(e.status==="error")g.err=true}
  });
  return [...m.values()].map(g=>({...g,last:g.events[g.events.length-1]})).sort((a,b)=>b.last.id-a.last.id);
}
function noteHead(g){
  const e=g.last,n=e.issue||(e.pr&&(S.items.find(i=>i.related.some(p=>p.number===e.pr))||{}).number);
  if(n){const it=S.items.find(i=>i.number===n);return `#${n}${it?" "+it.title:""}`}
  return e.pr?`PR #${e.pr}`:e.title;
}
function drawBell(){const n=unread(),b=$("#nbadge");b.textContent=n>9?"9+":n;b.hidden=!n;$("#bell").setAttribute("aria-label",n?`Notifications, ${n} unread`:"Notifications")}
function drawNotes(){
  const gs=noteGroups();
  $("#nlist").innerHTML=gs.length?gs.map(g=>{
    const e=g.last,nw=g.events.filter(x=>x.id>S.unreadAtOpen).length,err=g.events.some(x=>x.id>S.unreadAtOpen&&x.status==="error")||(!nw&&e.status==="error");
    const grouped=g.events[0].issue||g.events[0].pr||e.issue||e.pr;
    return `<button class="ni ${nw?"new":""}" data-nkey="${esc(g.key)}"><span class="nico ${err?"n-err":"n-ok"}">${ic(err?"alert":"check",16)}</span><span class="ntb"><b>${esc(grouped?noteHead(g):e.title)}</b><span>${esc(grouped?e.title:e.detail||"")}</span>${grouped&&e.detail?`<span class="nd">${esc(e.detail)}</span>`:""}<span class="nw">${nw>1?`<em class="ncount">${nw} new updates</em> · `:""}${ago(e.ts.replace(" ","T"))} ago</span></span></button>`}).join("")
    :`<div class="nempty">Nothing yet. Finished reviews and the actions you approve show up here.</div>`;
}
const toastN={};
function popNote(e){
  const k=noteKey(e);toastN[k]=(toastN[k]||0)+1;
  const old=document.querySelector(`.nt[data-k="${CSS.escape(k)}"]`);if(old)old.remove();
  const el=document.createElement("div");el.dataset.k=k;el.className="nt "+(e.status==="error"?"n-err":"n-ok");el.setAttribute("role","status");
  el.innerHTML=`<span class="nico ${e.status==="error"?"n-err":"n-ok"}">${ic(NOTE_ICON[e.status]||"check",16)}</span><div class="ntb"><b>${esc(e.title)}${toastN[k]>1?` <em class="ncount">+${toastN[k]-1} more</em>`:""}</b>${e.detail?`<span>${esc(e.detail)}</span>`:""}</div><button class="ntx" aria-label="Dismiss">${ic("x",14)}</button>`;
  const kill=()=>{el.remove();toastN[k]=0};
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
// An error for the item that is open on screen already shows in its own banner: keep only the bell entry.
function openInDetail(e){
  if(e.status!=="error"||S.sel<0||(e.repo&&e.repo!==repo()))return false;
  const it=S.items[S.sel];if(!it||document.hidden)return false;
  return (e.issue&&e.issue===it.number)||(e.pr&&it.related.some(p=>p.number===e.pr));
}
async function pollEvents(){
  if(!noteReady)return;
  let d;try{d=await api(`/api/events?after=${S.noteMax}&limit=50`)}catch{return}
  if(!d.length)return;
  d.forEach(e=>{S.notes.push(e);S.noteMax=Math.max(S.noteMax,e.id)});S.notes=S.notes.slice(-80);
  d.forEach(e=>{if(!openInDetail(e))popNote(e)});drawBell();if($("#npanel").classList.contains("on")){S.readId=S.noteMax;saveNotes();drawNotes();drawBell()}
}
async function initEvents(){
  const d=await api("/api/events?after=0&limit=50").catch(()=>[]);
  S.notes=d;S.noteMax=d.length?d[d.length-1].id:0;
  if(!localStorage.readId){S.readId=S.noteMax;saveNotes()}   // the very first visit: older events count as read
  drawBell();noteReady=true;setInterval(pollEvents,2500);
}
$("#bell").onclick=e=>{e.stopPropagation();const p=$("#npanel");
  if(p.classList.toggle("on")){S.unreadAtOpen=S.readId;S.readId=S.noteMax;saveNotes();drawNotes();drawBell()}};
$("#npanel").onclick=e=>{e.stopPropagation();const b=e.target.closest("[data-nkey]");if(b){const g=noteGroups().find(x=>x.key===b.dataset.nkey);if(g)openNote(g.last)}};
$("#nclear").onclick=()=>{S.clearId=S.noteMax;saveNotes();drawNotes();drawBell()};
document.addEventListener("click",()=>$("#npanel").classList.remove("on"));
