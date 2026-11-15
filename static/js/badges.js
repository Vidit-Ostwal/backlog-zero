/* Small presentational pieces: badges, gate and size labels, the progress stepper. */
const SEV={critical:["Critical","bad"],major:["Major","warn"],minor:["Minor","info"],cosmetic:["Cosmetic","mute"],none:["Not a defect","mute"]};
const PRI={p1:["P1","bad"],p2:["P2","warn"],p3:["P3","info"],p4:["P4","mute"]};
const SIZE={small:["Small fix","ok"],medium:["Medium fix","warn"],large:["Large fix","bad"],unknown:["Fix size unknown","mute"]};
const TYPE={bug:"Bug",feature:"Feature request",question:"Question",docs:"Docs",duplicate:"Duplicate",invalid:"Invalid"};
const bdg=(t,c)=>`<span class="bdg ${c}">${esc(t)}</span>`;
const REL={promotional:"Promotional",spam:"Spam",get off_topic(){return "Not about "+CFG.project_name},unclear:"Relevance unclear"};
function chips(b){if(!b)return"";if(b.relevance&&REL[b.relevance]&&b.relevance!=="unclear")return bdg(REL[b.relevance],"bad");return [PRI[b.priority]&&bdg(...PRI[b.priority]),SEV[b.severity]&&bdg(...SEV[b.severity]),SIZE[b.fix_size]&&bdg(...SIZE[b.fix_size])].filter(Boolean).join("")}
const pm=g=>g.added!=null?`+${g.added} \u2212${g.removed}${g.truncated?"+":""}`:`${g.changed}${g.truncated?"+":""} lines`;
const GATE_TIP=g=>`${g.changed}${g.truncated?"+":""} changed lines in ${g.files} main file${g.files===1?"":"s"} (limit ${g.limit}). Not counted: ${g.excluded.tests} test lines, ${g.excluded.docs} docs lines.`;
const gateBdg=g=>bdg(pm(g),g.passes?"ok":"bad").replace("<span",`<span title="${esc(GATE_TIP(g))}"`);
function bestGate(rel){const o=(rel||[]).filter(p=>p.state==="OPEN"&&p.gate);if(!o.length)return null;
  return o.reduce((a,b)=>(b.gate.passes&&!a.gate.passes)||(b.gate.passes===a.gate.passes&&b.gate.changed<a.gate.changed)?b:a)}
const briefOf=R=>R?{...Object.fromEntries(["priority","severity","fix_size","type","reproduced"].filter(k=>R[k]).map(k=>[k,R[k]])),...(R.relevance?{relevance:R.relevance.verdict}:{})}:null;

function stepper(it,R){
  const rel=it.related,openPR=rel.filter(p=>p.state==="OPEN");
  const rp=R?({yes:["ok","Reproduced"],no:["bad","Could not reproduce"],unable:["warn","Unable to reproduce"],not_applicable:["","Not applicable"]})[R.reproduced]:null;
  const fz=R&&SIZE[R.fix_size]?SIZE[R.fix_size][0]:"";
  const steps=[
   ["Reproduced",rp?rp[0]:"",rp?rp[1]:"Not started",rp&&rp[0]==="ok"?"check":rp&&rp[0]==="bad"?"x":rp&&rp[0]==="warn"?"help":"minus"],
   ["Root cause",R&&R.root_cause?"ok":"",R&&R.root_cause?"Identified":"Not started",R?"check":"minus"],
   ["Fix",openPR.length?"ok":R?"warn":"",R?[fz,openPR.length?`${openPR.length} open PR${openPR.length>1?"s":""}`:"no open PR"].filter(Boolean).join(", "):"Not started",openPR.length?"pr":R?"alert":"minus"],
   ["Verdict","",R?VT[R.verdict]:"Not started",R?VI[R.verdict]:"minus"]];
  return `<div class="prog">${steps.map((s,i)=>`<div class="step ${i===3&&R?VCLS[R.verdict]||(R.verdict==="merge"?"ok":"warn"):s[1]}"><div class="sh"><span class="ic">${ic(s[3])}</span>${s[0]}</div><div class="sv">${esc(s[2])}</div></div>`).join("")}</div>`;
}
