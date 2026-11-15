/* Start up. */
(async function init(){
  const c=await api("/api/config");CFG=c;document.title=c.app_name;$("#brandName").textContent=c.app_name;$(".brand").title=c.app_tagline;let saved;try{saved=localStorage.repo}catch{}$("#repo").value=saved||c.default_repo;
  api("/api/auth").then(a=>{S.user=a.user||"";$("#adot").className="dot "+(a.ok?"ok":"bad");$("#atxt").textContent=a.ok?`Signed in as ${a.user}`:"Not signed in. Run gh auth login"}).catch(()=>{});
  setInterval(poll,3000);setInterval(livePoll,1500);initEvents();loadActions();loadUsage();setInterval(loadUsage,30000);loadStorage();setInterval(loadStorage,60000);loadSync();setInterval(loadSync,60000);loadRuleList();loadSessions();setInterval(loadSessions,3000);setInterval(drawSessions,1000);load(true);
})();
