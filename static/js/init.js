/* Start up. */
(async function init(){
  const c=await api("/api/config");CFG=c;document.title=c.app_name;$("#brandName").textContent=c.app_name;$(".brand").title="Home \u00b7 "+c.app_tagline;let saved;try{saved=localStorage.repo}catch{}
  let st=null;try{st=await api("/api/setup/status")}catch{}
  $("#repo").value=saved||(st&&st.repo)||c.default_repo;$("#repo").title=$("#repo").value;
  // First run (or a missing sign-in): the welcome and setup flow, which returns the chosen repository. Otherwise a short splash.
  let chosen=null;if(st)try{chosen=await OB.run(st)}catch(e){console.error(e)}
  if(chosen){$("#repo").value=chosen;$("#repo").title=chosen}
  api("/api/auth").then(a=>{S.user=a.user||"";$("#adot").className="dot "+(a.ok?"ok":"bad");$("#atxt").textContent=a.ok?`Signed in as ${a.user}`:"Not signed in. Run gh auth login";$("#atxt").title=$("#atxt").textContent}).catch(()=>{});
  setInterval(poll,3000);setInterval(livePoll,1500);initEvents();loadActions();loadUsage();setInterval(loadUsage,30000);loadStorage();setInterval(loadStorage,60000);loadSync();setInterval(loadSync,60000);loadRuleList();loadSessions();setInterval(loadSessions,3000);setInterval(drawSessions,1000);await load(true);OB.close();
})();
