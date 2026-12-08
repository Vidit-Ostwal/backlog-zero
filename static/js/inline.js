/* Request changes with comments on lines: Claude drafts them in the PR's review session, you edit them, then one review is posted.
   Lives under "Your decision" on a PR. Edits are kept in INL as you type, so a redraw never loses them. */
const INL={};          // PR number -> {draft, status, phase, started, error}
const inlRunning=n=>["queued","running"].includes(INL[n]?.status);
async function loadInline(n){
  try{const d=await api(`/api/inline-review?repo=${encodeURIComponent(repo())}&kind=pr&number=${n}`);
    const keep=INL[n]?.draft&&d.draft&&INL[n].draft.created===d.draft.created?INL[n].draft:d.draft;   // keep unsaved edits to the same draft
    INL[n]={...d,draft:keep}}catch{INL[n]=INL[n]||{}}
  drawInline(n);if(inlRunning(n))setTimeout(()=>loadInline(n),2000);
}
function drawInline(n){const el=$("#inl-"+n);if(el)el.outerHTML=inlineHTML(n)}
async function startInline(n){
  const x=INL[n];
  if(x?.draft&&!inlRunning(n)){$("#inl-"+n)?.scrollIntoView({behavior:"smooth",block:"start"});return}
  try{await post("/api/inline-review/draft",{repo:repo(),number:n});INL[n]={status:"running",started:Date.now()/1000,phase:"Starting"};renderDetail();
    $("#inl-"+n)?.scrollIntoView({behavior:"smooth",block:"nearest"});setTimeout(()=>loadInline(n),1500)}
  catch(e){toast(e.message,{kind:"error"})}
}
function inlineHTML(n){
  const x=INL[n];
  if(x===undefined){INL[n]={};loadInline(n);return `<div id="inl-${n}"></div>`}
  if(inlRunning(n)){const sec=x.started?Math.max(0,Date.now()/1000-x.started):0;
    return `<div id="inl-${n}" class="inl"><div class="inl-run"><span class="spin"></span><div><b>Drafting comments on lines</b><span class="mut">${esc(x.phase||"Working")} · ${fm(sec)}</span></div></div></div>`}
  if(x.status==="error"&&!x.draft)return `<div id="inl-${n}" class="inl"><div class="err retry"><span>The line comments could not be drafted: ${esc(x.error||"unknown error")}</span><button class="btn sm" data-inl="redraft:${n}">Try again</button></div></div>`;
  const d=x.draft;if(!d)return `<div id="inl-${n}"></div>`;
  const cs=d.comments||[],ok=cs.filter(c=>c.ok).length;
  const card=(c,i)=>`<div class="inl-c${c.ok?"":" loose"}">
      <div class="inl-ch"><code>${esc(c.path)}:${c.start_line?`${c.start_line}–`:""}${c.line}</code>${c.ok?"":`<span class="bdg warn">${esc(c.note||"Not on a changed line")} Goes into the review comment.</span>`}
        <button class="inl-x" data-inl="rm:${n}:${i}" title="Remove this comment" aria-label="Remove this comment">${ic("x",14)}</button></div>
      ${(c.snippet||[]).length?`<pre class="inl-code">${c.snippet.map(([l,t])=>`<span><i>${l}</i>${esc(t)}</span>`).join("\n")}</pre>`:c.code?`<pre class="inl-code"><span><i>${c.line}</i>${esc(c.code)}</span></pre>`:""}
      <textarea rows="3" data-inl-c="${n}:${i}" aria-label="Comment on ${esc(c.path)} line ${c.line}">${esc(c.body)}</textarea></div>`;
  return `<div id="inl-${n}" class="inl"><div class="inl-h"><b>Request changes: ${ok} comment${ok===1?"":"s"} on lines</b><span class="mut">Drafted ${esc(d.created||"")}. Edit or remove any of them; nothing is posted until you confirm.</span></div>
    <label class="mut inl-l" for="inl-body-${n}">Review comment</label><textarea id="inl-body-${n}" rows="4" data-inl-body="${n}">${esc(d.body||"")}</textarea>
    ${cs.length?cs.map(card).join(""):`<p class="mut">No line comments left. The review posts only the comment above.</p>`}
    <div class="inl-a">${abtn(`pr:${n}:request_changes`,"Post review requesting changes",`data-inl="post:${n}"`,"primary","Posts one review on GitHub with these comments on their lines")}
      <button class="btn" data-inl="redraft:${n}" title="Ask Claude for a new draft; your edits are lost">Draft again</button>
      <button class="btn" data-inl="discard:${n}">Discard</button></div></div>`;
}
async function postInline(n){
  const d=INL[n]?.draft;if(!d)return;
  const cs=(d.comments||[]).filter(c=>c.body.trim()),ok=cs.filter(c=>c.ok).length,loose=cs.length-ok;
  const r=await actionModal({title:`Request changes on PR #${n}`,noText:true,danger:true,confirm:"Request changes",
    intro:`This posts a review that requests changes on PR #${n} on GitHub as ${who()}, with ${ok} comment${ok===1?"":"s"} on lines${loose?` and ${loose} more in the review comment`:""}.${NOUNDO}`});
  if(!r)return;
  let res;
  const done=await runSteps(`pr:${n}:request_changes`,[["Posting the review",async()=>{res=await post("/api/github/review-inline",{repo:repo(),number:n,body:d.body,comments:cs,head:d.head});pollEvents()},"Review posted","the review"]],`Changes requested on PR #${n}`);
  if(done){INL[n]={};await loadActions();renderDetail()}
}
document.addEventListener("input",e=>{
  const t=e.target;
  if(t.dataset.inlBody){const d=INL[+t.dataset.inlBody]?.draft;if(d)d.body=t.value}
  else if(t.dataset.inlC){const [n,i]=t.dataset.inlC.split(":").map(Number),c=INL[n]?.draft?.comments?.[i];if(c)c.body=t.value}
});
document.addEventListener("click",async e=>{
  const t=e.target.closest("[data-inl]");if(!t)return;
  const [act,a,b]=t.dataset.inl.split(":"),n=+a;
  if(act==="rm"){INL[n].draft.comments.splice(+b,1);drawInline(n)}
  else if(act==="post")postInline(n);
  else if(act==="redraft"){if(INL[n]?.draft&&!confirm("Ask Claude for a new draft? Your edits to this one are lost."))return;
    await post("/api/inline-review/discard",{repo:repo(),number:n}).catch(()=>{});INL[n]={};startInline(n)}
  else if(act==="discard"){if(!confirm("Discard these line comments?"))return;
    await post("/api/inline-review/discard",{repo:repo(),number:n}).catch(()=>{});INL[n]={};renderDetail();toast("Line comments discarded",{kind:"ok"})}
});
