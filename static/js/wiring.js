/* Event handlers that connect the page: search, sort, paging, keyboard, theme, delegated clicks. */
/* ----- wiring ----- */
$("#repo").onchange=()=>{$("#repo").title=$("#repo").value;S.reports={};loadActions();loadSync();load(true)};
let qt;$("#q").oninput=()=>{clearTimeout(qt);qt=setTimeout(()=>load(true),350)};
$("#sort").onchange=()=>load(true);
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
  if(k==="Escape"){const ov=document.querySelector(".modal.on,.npanel.on,.helpbox.on,.app.drawer");$("#imod").classList.remove("on");$("#npanel").classList.remove("on");$(".app").classList.remove("drawer");$("#umod").classList.remove("on");$("#hbox").classList.remove("on");$("#detail").classList.remove("open");if(!ov&&S.sel>=0)showGrid()}
  else if(k==="j")select(Math.min(S.sel+1,S.items.length-1),true);
  else if(k==="k")select(Math.max(S.sel-1,0),true);
  else if(k==="a"&&S.sel>=0){const i=S.items[S.sel];if(!busy("issue",i.number))analyze("issue",i.number)}
  else if(k==="t"&&S.sel>=0){S.tab=S.tab==="analysis"?"prs":"analysis";renderDetail()}
  else if(k==="o"&&S.sel>=0)window.open(S.items[S.sel].url,"_blank","noopener");
  else if(k==="n")go(1);else if(k==="p")go(-1);
  else if(k==="/"){e.preventDefault();$("#q").focus()}
  else if(k==="?")$("#hbox").classList.add("on");
});
$("#theme").onclick=()=>{const d=document.documentElement,dark=(d.dataset.theme||(matchMedia("(prefers-color-scheme:dark)").matches?"dark":"light"))==="dark";d.dataset.theme=dark?"light":"dark";try{localStorage.theme=d.dataset.theme}catch{}};
try{if(localStorage.theme)document.documentElement.dataset.theme=localStorage.theme}catch{}

$("#detail").addEventListener("click",e=>{
  const t=e.target.closest("[data-tl],[data-ns],[data-send],[data-sugg],[data-chat-update],[data-chat-term],[data-chat-toggle],[data-openpr],[data-prback],[data-upd],[data-decide],[data-ci],[data-ciauto],[data-addlabel],[data-closepr],[data-conflict],[data-dismiss],[data-rules],[data-rulesopen],[data-rulesrm]");if(!t)return;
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
$("#home").onclick=()=>{$(".app").classList.remove("drawer");if(S.mode!=="issues")showIssues();else if(S.pin)load(true);else showGrid()};
