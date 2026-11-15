/* Sidebar panels: local clone sync and local storage. */
/* ----- keeping the local clone in sync ----- */
async function loadSync(){
  try{const d=await api(`/api/sync-status?repo=${encodeURIComponent(repo())}&kind=issue`);
    const dot=$("#syDot"),t=$("#syTxt"),sub=$("#sySub"),b=$("#sync");
    if(!d.exists){dot.className="dot";t.textContent="No clone yet";sub.textContent="It is created on the first analysis";b.disabled=true;b.classList.remove("primary");return}
    b.disabled=false;
    if(!d.reachable){dot.className="dot";t.textContent="Offline";sub.textContent="Can't reach GitHub";b.classList.remove("primary");return}
    dot.className="dot "+(d.in_sync?"ok":"bad");
    t.textContent=d.in_sync?"Up to date":"Out of sync";
    sub.textContent=d.in_sync?`${d.branch} at ${d.local}`:d.behind!=null?`${d.branch} is ${d.behind} commit${d.behind===1?"":"s"} behind`:`${d.branch} is behind GitHub`;
    b.classList.toggle("primary",!d.in_sync)}catch{}
}
$("#sync").onclick=async()=>{
  const b=$("#sync");b.disabled=true;b.textContent="Syncing";
  try{const r=await api("/api/sync",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({repo:repo()})});
    pollEvents();
    load(false)}   // refresh the list so merged items drop out
  catch(e){toast(e.message)}finally{b.textContent="Sync";b.disabled=false;loadSync();loadStorage()}
};
/* ----- local storage ----- */
const gb=b=>b>=1e9?(b/1e9).toFixed(1)+" GB":Math.round(b/1e6)+" MB";
async function loadStorage(){
  try{const d=await api("/api/storage");$("#stTot").textContent=gb(d.total_bytes);
    const n=d.worktrees.length;$("#stSub").textContent=`Clone ${gb(d.clones_bytes)}, checkouts ${gb(d.worktrees_bytes)}`;$("#stSub").title=`${n} checkout${n===1?"":"s"} use ${gb(d.worktrees_bytes)}. The shared repo clone uses ${gb(d.clones_bytes)}.`}catch{}
}
$("#free").onclick=async()=>{
  if(!confirm("Remove all local checkouts that no running analysis is using?\n\nThey are rebuilt automatically when needed, for example by Continue this chat. A Terminal chat that is open will lose its folder. The shared repository clone stays."))return;
  const b=$("#free");b.disabled=true;
  try{const r=await api("/api/cleanup",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({all:true})});
    pollEvents()}
  catch(e){toast(e.message)}finally{b.disabled=false;loadStorage()}
};
