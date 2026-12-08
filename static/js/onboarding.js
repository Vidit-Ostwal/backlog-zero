/* First-run setup: welcome animation (the backlog falls to zero), connect GitHub and Claude, pick a repository.
   OB.run(status) resolves with the chosen repository and leaves a loading screen up; OB.close() removes it. */
const OB=(()=>{
  const root=$("#ob"),REDUCED=matchMedia("(prefers-reduced-motion: reduce)").matches;
  const TITLES=["Crash on empty input","Docs link is broken","Flaky test in CI","Memory leak in worker","Typo in README","Add retry option","Timeout ignored","Wrong error message","Race condition on save","Support Python 3.13","Dark mode contrast","Duplicate of #482","Cannot reproduce","Slow cold start","Unicode path fails","Update dependency","Config not reloaded","Missing type hints","Hangs on Windows","Request: export CSV"];
  const COLORS=["","b","w","h"];
  let st=null,pollT=null,raf=0,cancelable=false,done=null;
  const sleep=ms=>new Promise(r=>setTimeout(r,ms));
  const logo=`<img src="/static/logo.svg" alt="" width="24" height="24">`;
  const copy=async t=>{try{await navigator.clipboard.writeText(t);toast("Copied")}catch{toast("Select the text and copy it")}};
  const stop=()=>{clearInterval(pollT);pollT=null;cancelAnimationFrame(raf)};

  /* ---------- welcome ---------- */
  function welcome(){
    return new Promise(resolve=>{
      const N=36,T=REDUCED?1:3300;
      root.className="ob";root.hidden=false;
      root.innerHTML=`<div class="ob-stage" id="obStage"><div class="ob-rain" id="obRain"></div>
        <div class="ob-hero"><div class="ob-ring"><svg viewBox="0 0 64 64" aria-hidden="true"><circle class="bg" cx="32" cy="32" r="31"/><circle class="rim" cx="32" cy="32" r="24.5" pathLength="1"/><path class="tick" d="M20.5 33.5l8.2 8.2L44.5 23.5" pathLength="1"/></svg><span class="ob-num" id="obNum">${N}</span></div>
        <h1 class="ob-name" aria-label="${esc(CFG.app_name)}">${esc(CFG.app_name).split(" ").map((w,i)=>`<span style="--i:${i}">${w}</span>`).join("")}</h1>
        <p class="ob-tag">${esc(CFG.app_tagline||"")}</p>
        <button class="btn primary ob-start" id="obStart">Get started</button></div>
        <button class="ghost ob-skip" id="obSkip">Skip</button></div>`;
      const rain=$("#obRain"),num=$("#obNum"),chips=[];
      // Place the issues around the edges, away from the middle where the counter sits.
      for(let i=0;i<N;i++){
        let x,y,tries=0;do{x=3+Math.random()*80;y=4+Math.random()*88;tries++}while(x>22&&x<68&&y>18&&y<82&&tries<30);
        const c=document.createElement("div");c.className="ob-chip "+COLORS[i%COLORS.length];
        c.style.cssText=`left:${x}%;top:${y}%;--r0:${(Math.random()*8-4).toFixed(1)}deg;--r1:${(Math.random()*90-45).toFixed(0)}deg;--dx:${(Math.random()*120-60).toFixed(0)}px;--fd:${(.9+Math.random()*.6).toFixed(2)}s;--d0:${(Math.random()*.6).toFixed(2)}s`;
        c.innerHTML=`<i></i><b>#${1200+Math.floor(Math.random()*900)}</b>${esc(TITLES[i%TITLES.length])}`;
        rain.appendChild(c);chips.push(c);
      }
      let finished=false;
      const finish=()=>{
        if(finished)return;finished=true;cancelAnimationFrame(raf);
        chips.forEach(c=>c.classList.add("fall"));num.textContent="0";
        root.classList.add("go","zero");
        setTimeout(()=>root.classList.add("done"),REDUCED?0:650);
      };
      const go=()=>{root.classList.add("go");
        const t0=performance.now()+700;   // the ring draws first, then the issues start to fall
        const tick=now=>{
          const p=Math.min(1,Math.max(0,(now-t0)/T)),e=p<.5?2*p*p:1-Math.pow(-2*p+2,2)/2;
          const left=Math.round(N*(1-e));num.textContent=left;
          chips.forEach((c,i)=>{if(i>=left&&!c.classList.contains("fall"))c.classList.add("fall")});
          if(p>=1)return finish();raf=requestAnimationFrame(tick)};
        raf=requestAnimationFrame(tick)};
      if(REDUCED)finish();else setTimeout(go,300);
      $("#obSkip").onclick=finish;
      $("#obStart").onclick=()=>{$("#obStage").classList.add("gone");setTimeout(resolve,REDUCED?0:350)};
      root.onkeydown=e=>{if(e.key==="Enter"&&finished)$("#obStart").click();else if(e.key==="Escape")finish()};
      $("#obStart").focus({preventScroll:true});
    });
  }

  /* A short version of the same intro for a user who is already set up. */
  async function splash(){
    root.className="ob";root.hidden=false;
    root.innerHTML=`<div class="ob-stage"><div class="ob-hero"><div class="ob-ring"><svg viewBox="0 0 64 64" aria-hidden="true"><circle class="bg" cx="32" cy="32" r="31"/><circle class="rim" cx="32" cy="32" r="24.5" pathLength="1"/><path class="tick" d="M20.5 33.5l8.2 8.2L44.5 23.5" pathLength="1"/></svg></div>
      <h1 class="ob-name">${esc(CFG.app_name).split(" ").map((w,i)=>`<span style="--i:${i}">${w}</span>`).join("")}</h1></div></div>`;
    await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));   // the start state is on screen before anything moves
    root.classList.add("go");await sleep(REDUCED?0:700);
    root.classList.add("done");await sleep(REDUCED?0:1000);                        // the name finishes rising (about .9s) before the app fades in
  }

  /* ---------- card shell ---------- */
  function card(step,body,foot){
    root.className="ob";root.hidden=false;root.onkeydown=e=>{if(e.key==="Escape"&&cancelable)close()};
    root.innerHTML=`<div class="ob-card" role="dialog" aria-label="Set up ${esc(CFG.app_name)}"><div class="ob-top">${logo}<b>${esc(CFG.app_name)}</b>
      <div class="ob-steps" aria-label="Step ${step} of 2"><i class="${step>=1?"on":""}"></i><i class="${step>=2?"on":""}"></i>${cancelable?`<button class="ob-x" id="obX" aria-label="Close">${ic("x",16)}</button>`:""}</div></div>
      <div class="ob-body" id="obBody">${body}</div><div class="ob-foot" id="obFoot">${foot||""}</div></div>`;
    if(cancelable)$("#obX").onclick=close;
  }

  /* ---------- step 1: connect ---------- */
  const rowHtml=(id,label,state,sub)=>`<li class="ob-row" id="r-${id}"><span class="ob-dot ${state}">${state==="ok"?ic("check"):state==="bad"||state==="warn"?ic("x"):""}</span>${esc(label)}<span class="sub">${esc(sub||"")}</span></li>`;
  function checks(){
    const t=st.tools,g=st.gh.ok,c=st.claude.ok;
    return [["git","Git",t.git?"ok":"bad",t.git?"":"not installed"],
      ["gh","GitHub CLI",t.gh?"ok":"bad",t.gh?"":"not installed"],
      ["claude","Claude Code",t.claude?"ok":"bad",t.claude?"":"not installed"],
      ["gha","Signed in to GitHub",!t.gh?"skip":g?"ok":"bad",!t.gh?"needs the GitHub CLI":g?"as "+st.gh.user:"not signed in"],
      ["cla","Signed in to Claude Code",!t.claude?"skip":c?"ok":"warn",!t.claude?"needs Claude Code":c?"":"needed to analyze"]];
  }
  async function connect(reveal=true){
    cardConnect();
    const rows=checks(),ul=$("#obList");
    if(reveal){ul.innerHTML=rows.map(r=>rowHtml(r[0],r[1],"wait","checking")).join("");
      for(let i=0;i<rows.length;i++){await sleep(REDUCED?0:300);if(!$("#obList"))return;$("#r-"+rows[i][0]).outerHTML=rowHtml(...rows[i])}}
    else ul.innerHTML=rows.map(r=>rowHtml(...r)).join("");
    drawActions();
  }
  function cardConnect(){
    if($("#obList"))return;
    card(1,`<h2>Connect your tools</h2><p>${esc(CFG.app_name)} runs on this machine with your own GitHub and Claude sign-ins. Nothing is written to GitHub unless you confirm it.</p>
      <ul class="ob-list" id="obList"></ul><div id="obActs"></div>`,
      `<button class="btn sm" id="obAgain">Check again</button><span class="sp"></span><button class="btn primary" id="obNext" disabled>Continue</button>`);
    $("#obAgain").onclick=async()=>{await refresh();connect(false)};
    $("#obNext").onclick=()=>repos();
  }
  async function refresh(){st=await api("/api/setup/status").catch(()=>st)}
  function drawActions(){
    const t=st.tools,a=$("#obActs");if(!a)return;let h="";
    const miss=Object.keys(st.install||{});
    if(miss.length)h+=`<div class="ob-act"><h3>Install what is missing</h3><p>Run these in a terminal, then press Check again.</p>${miss.map(k=>`<div class="ob-cmd"><span>${esc(st.install[k])}</span><button data-cp="${esc(st.install[k])}" aria-label="Copy">${ic("copy",15)}</button></div>`).join("")}</div>`;
    const dev=st.login.running&&!st.gh.ok?$("#obDevice"):null;
    if(t.gh&&!st.gh.ok&&!dev)h+=`<div class="ob-act" id="obSignin"><h3>Sign in to GitHub</h3><p>You will get a short code and enter it on github.com. Your password never reaches this app.</p>
      <button class="btn primary" id="obGh">Sign in with GitHub</button> <button class="ob-link" id="obTerm">I will use the terminal</button><div id="obTermBox"></div></div>`;
    if(t.claude&&!st.claude.ok)h+=`<div class="ob-act"><h3>Sign in to Claude Code</h3><p>You can look around without it, but analyses need it. Run this in a terminal and choose to sign in:</p><div class="ob-cmd"><span>claude</span><button data-cp="claude" aria-label="Copy">${ic("copy",15)}</button></div></div>`;
    a.innerHTML=h;if(dev)a.prepend(dev);
    a.querySelectorAll("[data-cp]").forEach(b=>b.onclick=()=>copy(b.dataset.cp));
    if($("#obGh"))$("#obGh").onclick=startLogin;
    if($("#obTerm"))$("#obTerm").onclick=()=>{$("#obTermBox").innerHTML=`<div class="ob-cmd"><span>gh auth login</span><button data-cp="gh auth login" aria-label="Copy">${ic("copy",15)}</button></div>`;$("#obTermBox button").onclick=()=>copy("gh auth login")};
    $("#obNext").disabled=!(t.git&&t.gh&&st.gh.ok);
    if(!$("#obNext").disabled&&!$("#obNext").dataset.p){$("#obNext").dataset.p=1;$("#obNext").focus()}
  }
  async function startLogin(){
    const a=$("#obActs");a.innerHTML=`<div class="ob-act" id="obDevice"><h3>Asking GitHub for a code</h3><div class="ob-wait"><i></i>One moment</div></div>`;
    try{
      const r=await api("/api/setup/gh-login",{method:"POST"});
      $("#obDevice").innerHTML=`<h3>Enter this code on GitHub</h3><p>Open the page, paste the code, and approve. This window continues by itself.</p>
        <div class="ob-code"><b>${esc(r.code)}</b><button class="btn sm" id="obCp">${ic("copy",14)}Copy code</button><button class="btn primary sm" id="obOpen">${ic("ext",14)}Open GitHub</button></div>
        <div class="ob-wait"><i></i>Waiting for you to approve</div><div style="margin-top:10px"><button class="ob-link" id="obCancel">Cancel</button></div>`;
      $("#obCp").onclick=()=>copy(r.code);$("#obOpen").onclick=()=>window.open(r.url,"_blank","noopener");
      $("#obCancel").onclick=async()=>{clearInterval(pollT);await api("/api/setup/gh-login-cancel",{method:"POST"}).catch(()=>{});await refresh();connect(false)};
      clearInterval(pollT);pollT=setInterval(async()=>{
        await refresh();
        if(st.gh.ok){clearInterval(pollT);toast("Signed in to GitHub");connect(true)}
        else if(!st.login.running){clearInterval(pollT);connect(false);toast("The sign-in ended. Try again.")}
      },2000);
    }catch(e){a.innerHTML=`<div class="ob-err">${esc(e.message)}</div>`;await refresh();setTimeout(()=>drawActions(),50)}
  }

  /* ---------- step 2: repository ---------- */
  async function repos(){
    stop();
    card(2,`<h2>Pick a repository</h2><p>The one whose issues and pull requests you want to clear. You can change it later from the sidebar.</p>
      <label class="ob-search">${ic("search")}<span class="sr">Search repositories</span><input id="obQ" placeholder="Search, or type owner/name" autocomplete="off" spellcheck="false"></label>
      <div class="ob-repos" id="obRepos" role="radiogroup" aria-label="Repositories">${Array(5).fill('<div class="ob-skel"></div>').join("")}</div><div id="obMsg"></div>`,
      `<button class="btn" id="obBack">Back</button><span class="sp"></span><button class="btn primary" id="obGo" disabled>Open repository</button>`);
    $("#obBack").onclick=()=>{cardReset();connect(false)};
    let all=[],pick="",confirmed=false;
    const listEl=$("#obRepos"),q=$("#obQ"),go=$("#obGo");
    const draw=()=>{
      const t=q.value.trim().toLowerCase(),manual=REPO_OK(q.value.trim())&&!all.some(r=>r.name.toLowerCase()===t)?[{name:q.value.trim(),description:"Use this repository",manual:true}]:[];
      const rows=manual.concat(all.filter(r=>!t||r.name.toLowerCase().includes(t)||r.description.toLowerCase().includes(t)));
      listEl.innerHTML=rows.length?rows.map((r,i)=>`<button class="ob-repo" role="radio" aria-checked="${r.name===pick}" data-n="${esc(r.name)}" style="--d:${Math.min(i,12)*.03}s"><span class="n">${esc(r.name)}${r.private?`<em>private</em>`:""}${r.recent?`<em>recent</em>`:""}${r.permission==="READ"?`<em>read only</em>`:""}</span><span class="d">${esc(r.description||"No description")}</span></button>`).join("")
        :`<div class="ob-empty">${all.length?"No repository matches.":"No repositories found. Type owner/name above."}</div>`;
      listEl.querySelectorAll(".ob-repo").forEach(b=>b.onclick=()=>{pick=b.dataset.n;confirmed=false;$("#obMsg").innerHTML="";go.textContent="Open repository";draw();go.disabled=false});
      go.disabled=!pick;
    };
    q.oninput=()=>{draw()};q.onkeydown=e=>{if(e.key==="Enter"&&!go.disabled)go.click();if(e.key==="Enter"&&!pick&&REPO_OK(q.value.trim())){pick=q.value.trim();draw()}};
    q.focus();
    try{
      const r=await api("/api/setup/repos");
      const rec=st.recent||[];all=r.repos.map(x=>({...x,recent:rec.includes(x.name)}));
      all.sort((a,b)=>(b.recent-a.recent));
      if(!pick&&(st.repo||st.default_repo)){const m=all.find(x=>x.name===(st.repo||st.default_repo));if(m)pick=m.name}
      draw();
    }catch(e){listEl.innerHTML=`<div class="ob-empty">Could not load your repositories. Type owner/name above.</div>`}
    go.onclick=async()=>{
      go.disabled=true;go.textContent="Checking";$("#obMsg").innerHTML="";
      try{
        if(!confirmed){const c=await api("/api/setup/check-repo?repo="+encodeURIComponent(pick));
          if(c.warning){confirmed=true;$("#obMsg").innerHTML=`<div class="ob-warn">${esc(c.warning)}</div>`;go.textContent="Continue anyway";go.disabled=false;return}}
        const r=await api("/api/setup/complete",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({repo:pick})});
        loading(r.name);done&&done(r.name);
      }catch(e){$("#obMsg").innerHTML=`<div class="ob-err">${esc(e.message)}</div>`;go.textContent="Open repository";go.disabled=false}
    };
  }
  const REPO_OK=s=>/^[\w.-]+\/[\w.-]+$/.test(s);
  const cardReset=()=>{root.innerHTML=""};

  /* ---------- step 3: loading ---------- */
  function loading(name){
    stop();
    card(2,`<div class="ob-load"><span class="ob-dot wait"></span><div><h2 style="margin:0">Loading ${esc(name)}</h2><p style="margin:6px 0 0;color:var(--mute)">Fetching its open issues</p></div><div class="ob-bar"><i></i></div></div>`,"");
    $(".ob-steps").style.display="none";
  }

  /* ---------- public ---------- */
  function close(){stop();cancelable=false;root.classList.add("out");setTimeout(()=>{root.hidden=true;root.className="ob";root.innerHTML=""},REDUCED?0:520)}
  // First run, or something is missing: the whole flow. Otherwise a short splash.
  async function run(status){
    st=status;const need=!st.onboarded||!st.tools.git||!st.tools.gh||!st.gh.ok;
    if(!need){await splash();return null}
    await welcome();
    return new Promise(async resolve=>{done=resolve;await connect(true)});
  }
  // From the sidebar: change the repository, or sign in again, without the intro.
  async function reopen(){
    cancelable=true;await refresh();
    return new Promise(async resolve=>{done=n=>{cancelable=false;resolve(n)};st.onboarded=true;await connect(true)});
  }
  return {run,reopen,close,loading};
})();
