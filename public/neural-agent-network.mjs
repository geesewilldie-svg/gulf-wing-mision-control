// Shared dependency-free renderer for Mission Control, display and Lively.
// Synchronous layout; animation represents connectivity, not inferred activity.
const TAU=Math.PI*2;
export const palette={core:"#ccecff",company:"#8cbcff",agent:"#38d4f0",subagent:"#51e3bc",
  legacy:"#aab4ff",planned:"#a99db9",specialist:"#90b8ff"};
export const statusColors={working:"#72ffcd",queued:"#ffc880",paused:"#b79b88",retired:"#73808e",
  registered:"#65c9f0",illustrative:"#aab4ff",planned:"#b5a4cb",available:"#90b8ff"};
export function normalizeGraph(value) {
  if (!value || value.version!==1 || !Array.isArray(value.nodes)||!Array.isArray(value.edges))
    throw Error("Invalid agent graph");
  const seen=new Set();
  const nodes=value.nodes.map(n=>{
    if (!n||typeof n.id!=="string"||!n.id||n.id.length>300||seen.has(n.id)||
        typeof n.label!=="string"||!n.label||n.label.length>250||
        !Object.hasOwn(palette,n.group)||!Object.hasOwn(statusColors,n.status)||
        !Number.isInteger(n.depth)||n.depth<0||n.depth>8) throw Error("Invalid agent node");
    seen.add(n.id);
    return {id:n.id,label:n.label,group:n.group,status:n.status,depth:n.depth,
      company:typeof n.company==="string"?n.company.slice(0,250):"",
      detail:typeof n.detail==="string"?n.detail.slice(0,350):""};
  });
  if (!seen.has("core")) throw Error("Missing Core");
  const edges=value.edges.map(e=>{
    if (!e||!seen.has(e.source)||!seen.has(e.target)||e.source===e.target||
        !["role","planned","company","registers","delegates","available"].includes(e.type))
      throw Error("Invalid agent edge");
    return {source:e.source,target:e.target,type:e.type};
  });
  return {version:1,nodes,edges,environment:String(value.environment||"unknown"),
    generatedAt:String(value.generatedAt||""),workerOnline:value.workerOnline===true};
}
// Tree-aware layout. Every node receives a position; dense graphs keep dot
// visibility while full names are available in the searchable roster.
export function networkLayout(graph,mode,width,height) {
  const w=Math.max(1,width),h=Math.max(1,height),padding=Math.min(34,w/8,h/8);
  const positions=Object.assign(Object.create(null),{core:{x:w/2,y:h/2}});
  const children=new Map();
  for(const e of graph.edges) {
    if(!children.has(e.source)) children.set(e.source,[]);
    children.get(e.source).push(e.target);
  }
  const nodes=new Map(graph.nodes.map(n=>[n.id,n]));
  const walked=new Set(["core"]), flat=[];
  function walk(id) {
    for(const child of children.get(id)||[]) if(!walked.has(child)) {
      walked.add(child);flat.push(nodes.get(child));walk(child);
    }
  }
  walk("core");
  for(const n of graph.nodes) if(!walked.has(n.id)) flat.push(n);
  const rx=Math.max(1,w/2-padding),ry=Math.max(1,h/2-padding);
  if(mode==="Graph") {
    const depths=[...new Set(flat.map(n=>n.depth))].sort((a,b)=>a-b);
    positions.core={x:padding+8,y:h/2};
    for(let d=0;d<depths.length;d++) {
      const layer=flat.filter(n=>n.depth===depths[d]);
      const x=padding+(w-2*padding)*(d+1)/(depths.length+1);
      layer.forEach((n,i)=>{
        positions[n.id]={x,y:padding+(h-2*padding)*(i+1)/(layer.length+1)};
      });
    }
  } else if(mode==="Galaxy") {
    flat.forEach((n,i)=>{
      const r=.18+.8*Math.sqrt((i+.5)/Math.max(1,flat.length));
      const a=i*2.3999632297+n.depth*.16;
      positions[n.id]={x:w/2+Math.cos(a)*rx*r,y:h/2+Math.sin(a)*ry*r};
    });
  } else {
    const levels=[...new Set(flat.map(n=>n.depth))].sort((a,b)=>a-b);
    levels.forEach((depth,j)=>{
      const layer=flat.filter(n=>n.depth===depth), radius=.22+.75*(j+1)/Math.max(1,levels.length);
      layer.forEach((n,i)=>{
        const a=(i+.5)/layer.length*TAU-Math.PI/2+j*.16;
        positions[n.id]={x:w/2+Math.cos(a)*rx*radius,y:h/2+Math.sin(a)*ry*radius};
      });
    });
  }
  return positions;
}
export function drawNetwork(ctx,graph,mode,width,height,time=0,selected="",animate=true) {
  if(width<1||height<1) return {};
  const p=networkLayout(graph,mode,width,height),center=p.core;
  ctx.clearRect(0,0,width,height);
  const bg=ctx.createRadialGradient(width/2,height/2,0,width/2,height/2,Math.max(width,height)*.78);
  bg.addColorStop(0,"#0b2338");bg.addColorStop(.55,"#06101e");bg.addColorStop(1,"#02060d");
  ctx.fillStyle=bg;ctx.fillRect(0,0,width,height);
  for(let i=0;i<110;i++){
    ctx.fillStyle=i%11===0?"#7bccff65":"#80a8cd25";
    ctx.fillRect(((i*127.239+.19)%1)*width,((i*79.731+.07)%1)*height,1.2,1.2);
  }
  const dense=graph.nodes.length>65;
  for(let i=0;i<graph.edges.length;i++){
    const e=graph.edges[i],a=p[e.source],b=p[e.target];if(!a||!b)continue;
    const mx=(a.x+b.x)/2+(b.y-a.y)*.10*Math.sin(i*1.9),
      my=(a.y+b.y)/2-(b.x-a.x)*.10*Math.sin(i*1.9);
    ctx.beginPath();ctx.moveTo(a.x,a.y);ctx.quadraticCurveTo(mx,my,b.x,b.y);
    const inactive=e.type==="planned"||e.type==="available";
    const selectedLink=e.source===selected||e.target===selected;
    const color=e.type==="delegates"?"#52ffc9":e.type==="available"?"#94baff":e.type==="planned"?"#a496bc":"#48d8ff";
    // Persistent axon with an outer colored glow and bright inner filament.
    // Planned/available edges are distinct and not activity telemetry.
    ctx.strokeStyle=color+(inactive?"20":"38");
    ctx.lineWidth=selectedLink?6:3;ctx.stroke();
    ctx.strokeStyle=color+(inactive?"65":"a8");
    ctx.lineWidth=selectedLink?2:inactive?.75:1.2;ctx.stroke();
    if(animate&&!inactive&&(!dense||selectedLink||i%2===0)){
      const t=(time*.27+i*.173)%1,q=1-t,
        x=q*q*a.x+2*q*t*mx+t*t*b.x,y=q*q*a.y+2*q*t*my+t*t*b.y;
      // A short branching lightning pulse travels along each live registry
      // connection. Smooth motion, not a rapid full-screen strobe.
      const point=u=>{const v=1-u;return {x:v*v*a.x+2*v*u*mx+u*u*b.x,y:v*v*a.y+2*v*u*my+u*u*b.y};};
      const dx=b.x-a.x,dy=b.y-a.y,dist=Math.max(1,Math.hypot(dx,dy));
      const tail=Math.max(0,t-.14),steps=6;
      ctx.beginPath();
      for(let k=0;k<=steps;k++){
        const u=tail+(t-tail)*k/steps,pt=point(u);
        const wobble=k===0||k===steps?0:Math.sin(i*3.1+k*2.4+time*4)*Math.min(4,dist*.04);
        const px=pt.x-dy/dist*wobble,py=pt.y+dx/dist*wobble;
        if(k===0)ctx.moveTo(px,py);else ctx.lineTo(px,py);
      }
      ctx.strokeStyle=color+"70";ctx.lineWidth=5;ctx.stroke();
      ctx.strokeStyle=color;ctx.lineWidth=2;ctx.stroke();
      ctx.strokeStyle="#e9fbff";ctx.lineWidth=.85;ctx.stroke();
      const glow=ctx.createRadialGradient(x,y,0,x,y,8);
      glow.addColorStop(0,"#fff");glow.addColorStop(.25,color);glow.addColorStop(1,color+"00");
      ctx.fillStyle=glow;ctx.beginPath();ctx.arc(x,y,8,0,TAU);ctx.fill();
    }
  }
  const labelAll=graph.nodes.length<=23&&width>=700;
  const namedRoots=width>=680;
  const labelBoxes=[];
  const r=graph.nodes.length>130?2.5:graph.nodes.length>65?3.5:5;
  // Draw selected and core labels first so the key identity never disappears.
  const ordered=[...graph.nodes].sort((a,b)=>Number(b.id===selected||b.id==="core")-Number(a.id===selected||a.id==="core"));
  for(const n of ordered){
    const pos=p[n.id];if(!pos)continue;
    const color=n.id==="core"?palette.core:n.status==="working"||n.status==="queued"||n.status==="paused"||n.status==="retired"?statusColors[n.status]:palette[n.group];
    const radius=n.id==="core"?16:n.id===selected?r+3:r;
    const glow=ctx.createRadialGradient(pos.x,pos.y,0,pos.x,pos.y,radius*2.7);
    glow.addColorStop(0,"#e9fbff");glow.addColorStop(.22,color);glow.addColorStop(1,color+"00");
    ctx.fillStyle=glow;ctx.beginPath();ctx.arc(pos.x,pos.y,radius*2.7,0,TAU);ctx.fill();
    ctx.fillStyle=color;ctx.beginPath();ctx.arc(pos.x,pos.y,radius,0,TAU);ctx.fill();
    if(n.id==="core"||n.id===selected||(labelAll&&n.group!=="planned")||(namedRoots&&n.group==="agent")){
      const label=n.label.length>33?n.label.slice(0,31)+"…":n.label;
      ctx.font=n.id==="core"?"bold 13px system-ui":"11px system-ui";ctx.textAlign="center";
      const len=ctx.measureText(label).width,x=Math.max(len/2+4,Math.min(width-len/2-4,pos.x));
      const y=Math.min(height-5,pos.y+radius+13);
      const box={l:x-len/2-3,r:x+len/2+3,t:y-11,b:y+4};
      if(n.id==="core"||n.id===selected||!labelBoxes.some(b=>box.l<b.r&&box.r>b.l&&box.t<b.b&&box.b>b.t)){
        labelBoxes.push(box);
        ctx.fillStyle="#06101ee8";ctx.fillRect(box.l,box.t,len+6,15);
        ctx.fillStyle="#d7eeff";ctx.fillText(label,x,y);
      }
    }
  }
  return p;
}
