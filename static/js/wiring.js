/* Event handlers that connect the page: search, sort, paging, keyboard, theme, delegated clicks. */
/* ----- wiring ----- */
$("#repo").onchange=()=>{$("#repo").title=$("#repo").value;S.reports={};loadActions();loadSync();load(true)};
// Sort is remembered across visits (localStorage), the search for this browser session (sessionStorage).
try{const sv=localStorage.sort;if(sv&&[...$("#sort").options].some(o=>o.value===sv))$("#sort").value=sv;$("#q").value=sessionStorage.q||""}catch{}
let qt;$("#q").oninput=()=>{try{sessionStorage.q=$("#q").value}catch{}clearTimeout(qt);if(S.mode==="planner"){renderList();return}qt=setTimeout(()=>load(true),350)};
$("#sort").onchange=()=>{try{localStorage.sort=$("#sort").value}catch{}load(true)};
$("#tabIssues").onclick=()=>{if(S.mode!=="issues")showIssues()};$("#tabPlanner").onclick=()=>{if(S.mode!=="planner"||S.planTag)showPlanner("")};
try{S.size=+localStorage.pageSize||9}catch{}
$("#psize").value=S.size;$("#psize").onchange=()=>{S.size=+$("#psize").value;try{localStorage.pageSize=S.size}catch{}load(true)};
$("#next").onclick=()=>go(1);$("#prev").onclick=()=>go(-1);
$("#items").addEventListener("click",e=>{if(e.target.closest("#unpin")){load(true);return}const pt=e.target.closest("[data-pltag]");if(pt){showPlanner(pt.dataset.pltag);return}const ab=e.target.closest("[data-aside]");if(ab){e.stopPropagation();const it=S.items[+ab.dataset.aside];if(it)setAside(it);return}const r=e.target.closest(".item");if(r)select(+r.dataset.x)});
$("#items").addEventListener("keydown",e=>{if(e.key==="Enter"&&e.target.classList.contains("item"))select(+e.target.dataset.x)});
$("#help").onclick=()=>$("#hbox").classList.add("on");$("#hbox").onclick=()=>$("#hbox").classList.remove("on");
document.addEventListener("keydown",e=>{
  if(e.target.matches("input,select,textarea")){if(e.key==="Escape")e.target.blur();return}
  if(e.metaKey||e.ctrlKey||e.altKey)return;
  const k=e.key;
  if(k==="Escape"){if(anyOverlay())closeOverlays();else if(S.sel>=0&&detailOpen())showGrid();return}   // first Escape closes what is on top, the next leaves the issue
  if(anyOverlay())return;                      // nothing below a modal, panel or drawer reacts to keys
  const open=S.sel>=0&&detailOpen(),it=S.items[S.sel],last=S.items.findIndex(i=>i.number===S.last);
  if(k==="j")select(open?Math.min(S.sel+1,S.items.length-1):Math.min(last+1,S.items.length-1),true);
  else if(k==="k")select(open?Math.max(S.sel-1,0):last>0?last-1:0,true);
  else if(k==="a"&&open&&!(S.tab==="prs"&&S.prView)){if(!busy("issue",it.number))analyze("issue",it.number)}
  else if(k==="t"&&open&&it.related.length&&!(innerWidth>=1100)){S.tab=S.tab==="prs"?"analysis":"prs";if(S.tab==="prs")S.prView=null;renderDetail()}
  else if(k==="c"&&open)toggleTerm();
  else if(k==="o"&&open)window.open(it.url,"_blank","noopener");
  else if(k==="n"&&!detailOpen()&&!$("#next").disabled)go(1);else if(k==="p"&&!detailOpen()&&!$("#prev").disabled)go(-1);
  else if(k==="/"){e.preventDefault();$("#q").focus()}
  else if(k==="?")$("#hbox").classList.add("on");
});
const anyOverlay=()=>!!document.querySelector(".modal.on,.npanel.on,.helpbox.on,.app.drawer")||!$("#ob").hidden;
function closeOverlays(){if(typeof closeTerm==="function")closeTerm();["#imod","#umod","#rmod","#npanel","#hbox"].forEach(s=>$(s).classList.remove("on"));$(".app").classList.remove("drawer");if($("#gmod").classList.contains("on"))$("#gno")?.click()}
$("#theme").onclick=()=>{const d=document.documentElement,dark=(d.dataset.theme||(matchMedia("(prefers-color-scheme:dark)").matches?"dark":"light"))==="dark";d.dataset.theme=dark?"light":"dark";try{localStorage.theme=d.dataset.theme}catch{}};
try{if(localStorage.theme)document.documentElement.dataset.theme=localStorage.theme}catch{}

$("#detail").addEventListener("click",e=>{
  const t=e.target.closest("[data-tl],[data-ns],[data-send],[data-sugg],[data-chat-update],[data-chat-term],[data-chat-toggle],[data-term],[data-openpr],[data-prback],[data-upd],[data-decide],[data-ci],[data-ciauto],[data-addlabel],[data-closepr],[data-conflict],[data-dismiss],[data-rules],[data-rulesopen],[data-rulesrm]");if(!t)return;
  const d=t.dataset,sp=v=>{const a=v.split(":");return [a[0],+a[1],+a[2]]};
  if(d.tl){S.tab="analysis";S.prView=null;renderDetail();$("#detail").scrollTo(0,0)}
  else if(d.ns){const [k,n,i]=sp(d.ns);nextStep(k,n,i)}
  else if(d.send){const [k,n]=sp(d.send);sendChat(k,n,$("#ci-"+k+n)?.value)}
  else if(d.sugg){const [k,n]=sp(d.sugg);sendChat(k,n,d.text)}
  else if(d.chatUpdate){const [k,n]=sp(d.chatUpdate);refreshReport(k,n)}
  else if(d.chatTerm){const [k,n]=sp(d.chatTerm);resumeChat(k,n,k==="issue"?S.viewTs[n]:"")}
  else if(d.openpr){S.tab="prs";S.prView=+d.openpr;loadChat("pr",+d.openpr);loadFeedback(+d.openpr);loadBranch(+d.openpr);loadCI(+d.openpr);loadCIAuto();renderDetail();$("#detail").scrollTo(0,0)}
  else if(d.prback){S.prView=null;renderDetail()}
  else if(d.upd){const a=d.upd.split(":");updateBranch(a[0],+a[1])}
  else if(d.ciauto!==undefined){toggleCIAuto()}
  else if(d.ci){loadCI(+d.ci);toast("Checking CI")}
  else if(d.decide){const a=d.decide.split(":");decide(a[0],+a[1])}
  else if(d.dismiss){dismissBanner(d.dismiss)}
  else if(d.rules){const a=d.rules.split(":");rulesAction(a[0],a[1],+a[2])}
  else if(d.rulesopen){openRules()}
  else if(d.rulesrm){const a=d.rulesrm.split(":");post("/api/rules/remove",{target:a[0],index:+a[1]}).then(l=>{S.ruleList=l;drawRulesSide();openRules()}).catch(e=>toast(e.message))}
  else if(d.closepr){closePr(+d.closepr)}
  else if(d.conflict){sendConflictNote(+d.conflict)}
  else if(d.addlabel){const a=d.addlabel.split(":");addLabel(a[0],+a[1],a.slice(2).join(":"))}
  else if(d.term){openTerm()}
  else if(d.chatToggle){const [k,n]=sp(d.chatToggle);S.chatOpen[k+n]=!S.chatOpen[k+n];if(S.chatOpen[k+n])loadChat(k,n);renderDetail()}
});
$("#detail").addEventListener("input",e=>{const t=e.target;if(t.matches("textarea[id^=ci-]"))S.draft[t.id.slice(3)]=t.value});
$("#detail").addEventListener("keydown",e=>{const t=e.target;
  if(t.matches("textarea[id^=ci-]")&&e.key==="Enter"&&!e.shiftKey&&!e.isComposing){e.preventDefault();const m=t.id.slice(3).match(/^(issue|pr)(\d+)$/);sendChat(m[1],+m[2],t.value)}});

$("#rmod").onclick=e=>{if(e.target.id==="rmod")$("#rmod").classList.remove("on")};

$("#rsic").innerHTML=ic("repo");$("#rlic").innerHTML=ic("list");$("#rulesBtn").onclick=()=>openRules();
$("#resetup").onclick=async()=>{const n=await OB.reopen();if(!n)return;if(n!==repo()){$("#repo").value=n;S.reports={};loadActions();loadSync()}await load(true);OB.close()};
document.addEventListener("click",e=>{$$("details.more[open]").forEach(m=>{if(!m.contains(e.target)||e.target.closest(".menu button"))m.open=false})});

// Home: the logo takes you back to the issue grid from anywhere (an open issue, Planned for later, a single pinned issue).
$("#hmic").innerHTML=ic("home",16);
// One behaviour: the plain Issues grid, search and tag filter cleared, sort and page size kept, panels closed, auto-run cancelled.
function goHome(){
  closeOverlays();cancelAuto();
  if(S.mode==="issues"&&!S.pin&&!$("#q").value){showGrid();return}
  $("#q").value="";try{sessionStorage.q=""}catch{}S.planTag="";S.mode="issues";S.pin=false;showGrid();load(true);
}
$("#home").onclick=$("#homeNav").onclick=goHome;
// Narrow screens: the open issue covers the topbar, so it carries its own Home and sidebar buttons (see ux-nav.css).
$("#dnHome").innerHTML=ic("home",16)+"Home";$("#dnSide").innerHTML=ic("menu",16);
$("#dnHome").onclick=goHome;$("#dnSide").onclick=()=>$("#tside").click();$("#dnPin").onclick=goHome;

/* ----- the address bar: #/ grid, #/planned[/tag], #/issue/<n>[/chat|/prs|/pr/<m>] ----- */
function routeHash(){
  if(S.sel>=0&&detailOpen()){const it=S.items[S.sel];if(!it)return "#/";
    return `#/issue/${it.number}`+(S.tab==="prs"?(S.prView?`/pr/${S.prView}`:"/prs"):S.termOpen?"/chat":"")}
  return S.mode==="planner"?"#/planned"+(S.planTag?"/"+S.planTag:""):"#/";
}
function syncRoute(){
  const h=routeHash(),kind=h.startsWith("#/issue")?"issue":h.startsWith("#/planned")?"planned":"grid",prev=S.rk;S.rk=kind;
  if(typeof updateTitle==="function")updateTitle();
  if(S.boot||S.rt||h===location.hash)return;
  const push=kind==="issue"?prev!=="issue":prev!=="issue"&&kind!==prev;   // Back from an issue or a planner switch returns where you were
  history[push?"pushState":"replaceState"](null,"",location.pathname+location.search+h);
}
function updateTitle(){
  const app=(typeof CFG!=="undefined"&&CFG.app_name)||"Backlog Zero",it=S.sel>=0&&detailOpen()?S.items[S.sel]:null;
  document.title=(it?`#${it.number} ${it.title}`:S.mode==="planner"?(S.planTag?PLAN_TAG[S.planTag]:"Planned for later"):S.pin&&S.items[0]?`Issue #${S.items[0].number}`:S.loading&&!S.total?"Open issues":`${S.total.toLocaleString()} open issues`)+" \u00b7 "+app;
  const pb=$("#dnPin");if(pb)pb.hidden=!S.pin;
}
// every render of the detail (tab switches, PR views) keeps the hash in step
{const _rd=renderDetail;renderDetail=function(){const r=_rd.apply(this,arguments);syncRoute();return r}}
{const _sp=showPlanner;showPlanner=function(tag){S.last=null;S.gscroll=null;return _sp.call(this,tag)}}
async function applyRoute(h){
  const m=(h||"").match(/^#\/(planned|issue)(?:\/(.*))?$/);
  if(!m){if(S.mode!=="issues"||S.pin){S.planTag="";S.mode="issues";S.pin=false;showGrid();load(true)}else showGrid();return}
  if(m[1]==="planned"){const tag=PLAN_TAG[m[2]]?m[2]:"";if(S.mode!=="planner"||S.planTag!==tag){showGrid();await showPlanner(tag)}else showGrid();return}
  const p=m[2].split("/"),n=+p[0];if(!n)return showGrid();
  const tab=p[1]==="chat"?"chat":p[1]==="prs"||p[1]==="pr"?"prs":null,pr=p[1]==="pr"?+p[2]:0;
  const x=S.items.findIndex(i=>i.number===n);
  if(pr)return jumpTo("pr",pr,n);
  if(x>=0)select(x,true,{tab});else jumpTo("issue",n,null,tab);
}
window.addEventListener("popstate",async()=>{S.rt=true;try{await applyRoute(location.hash)}finally{S.rt=false}});

document.addEventListener("click",e=>{if(e.target.closest("#autoCancel"))cancelAuto(true)});
