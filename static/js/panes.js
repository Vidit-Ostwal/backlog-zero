/* Draggable dividers between the sidebar, the list and the case file. */
/* ----- resizable panes: drag the dividers, double-click to reset ----- */
const W={side:232,list:460,off:false};let savedPanes=false;
try{const s=JSON.parse(localStorage.panes||"null");if(s){savedPanes=true;W.side=s.side||W.side;W.list=s.list||W.list;W.off=!!s.off}}catch{}
if(!savedPanes&&innerWidth<1180)W.off=true;   // small laptops start with the sidebar hidden
const clampList=px=>Math.max(300,Math.min(px,900,innerWidth-(W.off?0:W.side)-12-340));
const saveW=()=>{try{localStorage.panes=JSON.stringify(W)}catch{}};
function applyW(){
  W.list=clampList(W.list);const a=$(".app");
  a.style.setProperty("--w-side",(W.off?0:W.side)+"px");a.style.setProperty("--w-list",W.list+"px");a.classList.toggle("side-off",W.off);
  $("#g1").setAttribute("aria-valuenow",W.off?0:W.side);$("#g2").setAttribute("aria-valuenow",W.list);
}
function setSide(v){if(v<110)W.off=true;else{W.off=false;W.side=Math.min(380,Math.max(180,v))}}
function startDrag(name,ev){
  if(ev.button!==0)return;ev.preventDefault();
  const g=ev.currentTarget,x0=ev.clientX,w0=name==="side"?(W.off?0:W.side):W.list;
  g.setPointerCapture(ev.pointerId);g.classList.add("drag");document.body.classList.add("dragging");
  const move=e=>{const v=w0+e.clientX-x0;if(name==="side")setSide(v);else W.list=clampList(v);applyW()};
  const up=()=>{g.classList.remove("drag");document.body.classList.remove("dragging");g.removeEventListener("pointermove",move);g.removeEventListener("pointerup",up);g.removeEventListener("pointercancel",up);saveW()};
  g.addEventListener("pointermove",move);g.addEventListener("pointerup",up);g.addEventListener("pointercancel",up);
}
[["g1","side"],["g2","list"]].forEach(([id,name])=>{const g=$("#"+id);
  g.addEventListener("pointerdown",e=>startDrag(name,e));
  g.addEventListener("dblclick",()=>{if(name==="side")W.off=!W.off;else W.list=460;applyW();saveW()});
  g.addEventListener("keydown",e=>{const d=e.shiftKey?48:16;
    if(e.key==="ArrowLeft"||e.key==="ArrowRight"){const dx=e.key==="ArrowLeft"?-d:d;if(name==="side")setSide((W.off?0:W.side)+dx);else W.list=clampList(W.list+dx)}
    else if(e.key==="Home"){if(name==="side"){W.off=false;W.side=232}else W.list=460}else return;
    e.preventDefault();applyW();saveW()})});
$("#tside").onclick=()=>{if(innerWidth<=820)$(".app").classList.toggle("drawer");else{W.off=!W.off;applyW();saveW()}};
$("#scrim").onclick=()=>$(".app").classList.remove("drawer");
addEventListener("resize",applyW);applyW();
