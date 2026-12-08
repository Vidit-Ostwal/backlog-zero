/* Shared helpers, icons, the app state S and the API helper. Loaded first. */
const $=s=>document.querySelector(s), $$=s=>[...document.querySelectorAll(s)];
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const P={check:'<path d="M3 8.5l3.2 3L13 4.5"/>',x:'<path d="M4 4l8 8M12 4l-8 8"/>',
 pr:'<circle cx="4.5" cy="3.5" r="1.7"/><circle cx="4.5" cy="12.5" r="1.7"/><circle cx="11.5" cy="12.5" r="1.7"/><path d="M4.5 5.2v5.6M11.5 10.8V6.5a2 2 0 00-2-2H8"/>',
 comment:'<path d="M2.5 3.5h11v7h-5l-3 2.5v-2.5h-3z"/>',home:'<path d="M2.5 7.5L8 3l5.5 4.5M4 6.7V13h8V6.7M6.8 13V9.5h2.4V13"/>',bookmark:'<path d="M4.5 2.5h7v11L8 10.8 4.5 13.5z"/>',clock:'<circle cx="8" cy="8" r="5.8"/><path d="M8 4.8V8l2.2 1.4"/>',
 ext:'<path d="M9 3h4v4M13 3L7.5 8.5M12 9.5V13H3V4h3.5"/>',copy:'<rect x="5" y="5" width="8" height="8" rx="1.5"/><path d="M3 10.5V3.5a1 1 0 011-1h7"/>',
 play:'<path d="M5 3.5v9l7-4.5z"/>',search:'<circle cx="7" cy="7" r="4.3"/><path d="M10.2 10.2L13.5 13.5"/>',
 list:'<path d="M5.5 4h8M5.5 8h8M5.5 12h8M2.5 4h.1M2.5 8h.1M2.5 12h.1"/>',link:'<path d="M6.8 9.2a2.6 2.6 0 003.7 0l2-2a2.6 2.6 0 00-3.7-3.7l-.6.6M9.2 6.8a2.6 2.6 0 00-3.7 0l-2 2a2.6 2.6 0 003.7 3.7l.6-.6"/>',
 nolink:'<circle cx="8" cy="8" r="5.8"/><path d="M4 12L12 4"/>',bug:'<rect x="5" y="5" width="6" height="8" rx="3"/><path d="M8 5V3M5 8H2.5M11 8h2.5M5.4 11.2L3.5 13M10.6 11.2l1.9 1.8"/>',
 flame:'<path d="M8 14c2.8 0 4.5-1.9 4.5-4.2 0-2.2-1.5-3.2-2.2-5C8.8 6 7.5 6 7 3.5 5 5 3.5 7.3 3.5 9.8 3.5 12.1 5.2 14 8 14z"/>',
 alert:'<path d="M8 2.5l6 10.5H2z"/><path d="M8 7v2.8M8 11.6v.1"/>',flag:'<path d="M4 14V2.5M4 3h8l-1.5 2.5L12 8H4"/>',
 help:'<circle cx="8" cy="8" r="6"/><path d="M6.3 6.4a1.8 1.8 0 113 1.3c-.7.5-1.3.9-1.3 1.7M8 11.6v.1"/>',
 sun:'<circle cx="8" cy="8" r="2.8"/><path d="M8 1.8v1.4M8 12.8v1.4M1.8 8h1.4M12.8 8h1.4M3.6 3.6l1 1M11.4 11.4l1 1M3.6 12.4l1-1M11.4 4.6l1-1"/>',
 kb:'<rect x="1.8" y="4" width="12.4" height="8" rx="1.6"/><path d="M4.5 7h.1M7 7h.1M9.5 7h.1M12 7h.1M5 9.8h6"/>',
 repo:'<path d="M3 2.5h8.5a1.5 1.5 0 011.5 1.5v9.5H4.5A1.5 1.5 0 013 12V2.5zM3 12a1.5 1.5 0 011.5-1.5H13"/>',
 minus:'<path d="M4 8h8"/>',menu:'<path d="M2.5 4h11M2.5 8h11M2.5 12h11"/>',bell:'<path d="M3.8 11V7.4a4.2 4.2 0 018.4 0V11l1.2 1.6H2.6zM6.4 14.3a1.7 1.7 0 003.2 0"/>',dot:'<circle cx="8" cy="8" r="2"/>',term:'<path d="M3 4l4 4-4 4M8.5 12.5H13"/>',
 file:'<path d="M4 2.5h5l3 3V13.5H4z"/><path d="M9 2.5v3h3"/>',edit:'<path d="M3 13l.7-3L10.5 3.2a1.4 1.4 0 012 2L5.7 12.3z"/>',send:'<path d="M8 13V3.5M3.8 7.7L8 3.5l4.2 4.2"/>'};
const ic=(n,s)=>`<svg class="i" viewBox="0 0 16 16" aria-hidden="true"${s?` style="width:${s}px;height:${s}px"`:""}>${P[n]}</svg>`;

const VT={merge:"Fix ready to merge",needs_changes:"Fix needs work",needs_human:"Needs a fix",close:"Close",needs_info:"Needs info"};
const VTP={merge:"Ready to merge",needs_changes:"Needs changes",needs_human:"Needs a maintainer",close:"Close",needs_info:"Needs info"};   // the same verdicts read differently on a PR
const vt=(v,kind)=>(kind==="pr"?VTP:VT)[v]||v;
const VI={merge:"check",needs_changes:"alert",needs_human:"flag",close:"x",needs_info:"help"};
const VCLS={needs_human:"vd-human",close:"vd-close",needs_info:"vd-info"};
const day=n=>new Date(Date.now()-n*864e5).toISOString().slice(0,10);
const VIEWS=[{id:"all",label:"All open issues",q:"",sort:"created"}];   // one view: narrow it with the search box and the sort menu
const S={size:9,items:[],sel:-1,cursors:[null],page:0,total:0,hasNext:false,endCursor:null,jobs:{},reports:{},tab:"analysis",open:{},live:{},viewTs:{},hist:{},usage:null,actions:[],user:"",checkout:{},ci:{},ciAuto:{},ciTimer:{},wf:{},chat:{},draft:{},chatOpen:{},since:{},prView:null,fb:{},sess:null,bannerOff:{},fopen:{},rules:{},rulesNo:{},ruleList:null,mode:"issues",plan:{},planTag:"",branch:{},uOff:0,pin:false,loading:false,seq:0,view:VIEWS[0]};
let CFG={project_name:"this project"};   // filled from /api/config before the first render
const repo=()=>$("#repo").value.trim();
const jk=(kind,n)=>`${repo().replace("/","__")}__${kind}${n}`;
const busy=(kind,n)=>["queued","running"].includes(S.jobs[jk(kind,n)]?.status);
const ago=d=>{const s=(Date.now()-new Date(d))/1000;return s<3600?Math.max(1,Math.round(s/60))+"m":s<86400?Math.round(s/3600)+"h":Math.round(s/86400)+"d"};
const days=d=>(Date.now()-new Date(d))/864e5;
async function api(p,o){const r=await fetch(p,o);const j=await r.json().catch(()=>({}));if(!r.ok)throw new Error(j.error||r.statusText);return j}
function toast(t,o){   // toast("text") or toast("text",{kind:"error"|"ok",ms,action:{label,fn}}); one area, a new toast replaces the old
  o=o||{};const e=$("#toast"),err=o.kind==="error",ms=err?Math.max(o.ms||0,8000):o.action?Math.max(o.ms||0,8000):o.ms||2600;
  e.className="toast on"+(err?" err":o.kind==="ok"?" ok":"")+(err||o.action?" live":"");e.setAttribute("role",err?"alert":"status");e.textContent="";
  const s=document.createElement("span");s.className="tmsg";s.textContent=t;e.append(s);
  const hide=()=>{clearTimeout(toast.t);e.classList.remove("on","live")};
  if(o.action){const b=document.createElement("button");b.className="tact";b.textContent=o.action.label;b.onclick=()=>{hide();o.action.fn()};e.append(b)}
  if(err||o.action){const x=document.createElement("button");x.className="tx";x.setAttribute("aria-label","Dismiss");x.textContent="\u00d7";x.onclick=hide;e.append(x)}
  clearTimeout(toast.t);toast.t=setTimeout(hide,ms);
}

/* ----- static icons ----- */
$("#tside").innerHTML=ic("menu",16);$("#bellic").innerHTML=ic("bell",18);$("#repoic").innerHTML=ic("repo");$("#seic").innerHTML=ic("search");$("#kbic").innerHTML=ic("kb");$("#thic").innerHTML=ic("sun");
