/* Sidebar panels: local clone sync and local storage. */
/* ----- keeping the local clone in sync ----- */
async function loadSync(){
  try{const d=await api(`/api/sync-status?repo=${encodeURIComponent(repo())}&kind=issue`);S.syn=d;
    const dot=$("#syDot"),t=$("#syTxt"),sub=$("#sySub"),b=$("#sync");
    if(!d.exists){dot.className="dot";t.textContent="No clone yet";sub.textContent="It is created on the first analysis";b.disabled=true;b.title="There is no local clone yet. It is created on the first analysis.";b.classList.remove("primary");return}
    b.disabled=false;b.title="";b.textContent="Sync";
    if(!d.reachable){dot.className="dot";t.textContent="Offline";sub.textContent="Can't reach GitHub";b.textContent="Retry";b.title="Check GitHub again";b.classList.remove("primary");return}
    dot.className="dot "+(d.in_sync?"ok":"bad");
    t.textContent=d.in_sync?"Up to date":"Out of sync";
    sub.textContent=d.in_sync?`${d.branch} at ${d.local}`:d.behind!=null?`${d.branch} is ${d.behind} commit${d.behind===1?"":"s"} behind`:`${d.branch} is behind GitHub`;
    b.classList.toggle("primary",!d.in_sync)}catch{}finally{drawLocal()}
}
$("#sync").onclick=async()=>{
  const b=$("#sync"),was=b.textContent;b.disabled=true;b.textContent="Syncing\u2026";
  try{await api("/api/sync",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({repo:repo()})});
    pollEvents();
    load(false);   // refresh the list so merged items drop out
    toast("Local copy up to date",{kind:"ok"})}
  catch(e){toast(`Sync failed: ${e.message}`,{kind:"error"})}finally{b.textContent=was==="Syncing\u2026"?"Sync":was;b.disabled=false;loadSync();loadStorage()}
};
/* ----- one line for the clone and its disk use; it opens by itself only when something needs attention ----- */
function drawLocal(){
  const d=S.syn,box=$("#localBox");if(!box)return;
  const state=!d?"Checking":!d.exists?"No clone yet":!d.reachable?"Offline":d.in_sync?"Up to date":"Out of sync";
  const big=S.stb>5e9,attn=(d&&d.exists&&d.reachable&&!d.in_sync)||big;
  $("#locTxt").textContent=`${state}${S.stb!=null?" \u00b7 "+gb(S.stb):""}`;
  $("#locDot").className="dot "+(attn?"bad":d&&d.exists&&d.reachable?"ok":"");
  if(attn&&!box.dataset.auto){box.dataset.auto=1;box.open=true}
}
/* ----- local storage ----- */
const gb=b=>b>=1e9?(b/1e9).toFixed(1)+" GB":Math.round(b/1e6)+" MB";
async function loadStorage(){
  try{const d=await api("/api/storage");S.stb=d.total_bytes;drawLocal();$("#stTot").textContent=gb(d.total_bytes);
    const n=d.worktrees.length;$("#stSub").textContent=`Clone ${gb(d.clones_bytes)}, checkouts ${gb(d.worktrees_bytes)}`;$("#stSub").title=`${n} checkout${n===1?"":"s"} use ${gb(d.worktrees_bytes)}. The shared repo clone uses ${gb(d.clones_bytes)}.`}catch{}
}
$("#free").onclick=async()=>{
  const r=await actionModal({title:"Free up local disk space",noText:true,confirm:"Free up",danger:true,
    intro:`This removes all local checkouts that no running analysis is using, on this machine as ${S.user||"you"}. Nothing changes on GitHub.\n\nThey are rebuilt automatically when needed, for example by Continue this chat. A Terminal chat that is open will lose its folder. The shared repository clone stays. This can't be undone from here.`});
  if(!r)return;
  const b=$("#free"),was=b.textContent,before=S.stb;b.disabled=true;b.textContent="Freeing\u2026";
  try{await api("/api/cleanup",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({all:true})});
    pollEvents();await loadStorage();
    const freed=before!=null&&S.stb!=null?before-S.stb:null;
    toast(freed>0?`Freed ${gb(freed)} of local disk space`:"Nothing to free: no unused checkouts",{kind:"ok"})}
  catch(e){toast(`Nothing was removed: ${e.message}`,{kind:"error"})}finally{b.textContent=was;b.disabled=false;loadStorage()}
};
