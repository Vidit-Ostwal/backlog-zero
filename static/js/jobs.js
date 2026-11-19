/* Starting analyses and polling the running jobs. */
/* ----- analysis ----- */
async function analyze(kind,number,sessionFrom){
  delete S.live[jk(kind,number)];
  const body={repo:repo(),kind,number};if(sessionFrom)body.session_from=sessionFrom;
  (S.lastReq||(S.lastReq={}))[jk(kind,number)]=sessionFrom||null;   // so Retry runs the same action again
  if(kind==="pr"&&S.items[S.sel])body.issue=S.items[S.sel].number;
  await api("/api/analyze",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)}).catch(e=>toast(e.message,{kind:"error"}));
  await poll();livePoll();
}
async function poll(){
  const prev=S.jobs;try{S.jobs=await api("/api/jobs")}catch{return}
  const pre=repo().replace("/","__")+"__";let changed=false;
  for(const k in S.jobs){
    if(!k.startsWith(pre))continue;
    const a=prev[k]?.status,c=S.jobs[k].status;if(a!==c)changed=true;
    const cm=k.match(/__(issue|pr)(\d+)__chat$/);
    if(cm){if(["queued","running"].includes(a)&&!["queued","running"].includes(c)){await loadChat(cm[1],+cm[2]);loadUsage()}continue}
    if(["queued","running"].includes(a)&&c==="done"){
      const m=k.match(/__(issue|pr)(\d+)$/),kind=m[1],n=+m[2];
      delete S.reports[kind+n];const r=await getReport(kind,n);loadUsage();loadStorage();loadSync();delete S.viewTs[kind==="issue"?n:kind+n];getHist(kind,n).then(()=>S.items[S.sel]&&renderDetail());
      if(kind==="issue"){const it=S.items.find(i=>i.number===n);if(it){it.verdict=r.report?.verdict;it.brief=briefOf(r.report);if(S.items[S.sel]===it&&!S.batch)startAuto(it)}}
      else{S.items.forEach(i=>i.related.forEach(p=>{if(p.number===n)p.verdict=r.report?.verdict}));delete S.fb[n];loadFeedback(n);loadCI(n)}
    }
  }
  queue();if(S.batch)syncPager();
  if(changed&&!S.loading){renderList();if(S.sel>=0)renderDetail()}
}
/* "Analyze page": one confirmation, then the button counts the batch down ("Analyzing 3 of 9"). */
function batchState(){
  const b=S.batch;if(!b)return null;
  b.ids.forEach(n=>{if(busy("issue",n))b.seen.add(n)});
  const done=b.ids.filter(n=>b.seen.has(n)&&!busy("issue",n)).length;
  if(b.sent&&(done===b.ids.length||!b.ids.some(n=>busy("issue",n)))){S.batch=null;return null}
  return {done,total:b.ids.length};
}
$("#batch").onclick=async()=>{if(S.batch)return;const todo=S.items.filter(i=>!i.verdict&&!busy("issue",i.number)).map(i=>i.number);
  if(!todo.length||!confirm(`Start ${todo.length} Claude sessions? ${S.usage?.by_kind?.issue?.runs?`Roughly ${money(S.usage.by_kind.issue.cost/S.usage.by_kind.issue.runs*todo.length)} based on your past runs. `:""}Each has a spending cap, and two run at a time.`))return;
  cancelAuto();S.batch={ids:todo,seen:new Set(),sent:false};syncPager();
  await Promise.all(todo.map(n=>analyze("issue",n)));S.batch&&(S.batch.sent=true);syncPager()};
