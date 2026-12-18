"use client";
import { useEffect, useRef, useState } from "react";
import { drawNetwork, normalizeGraph, palette } from "@/public/neural-agent-network.mjs";
type Mode="Core"|"Galaxy"|"Graph";
type Group=keyof typeof palette;
type Node={id:string,label:string,group:Group,depth:number,status:string,company:string,detail:string};
type Graph={version:number,nodes:Node[],edges:{source:string,target:string,type:string}[],environment:string,generatedAt:string,workerOnline:boolean};
export default function NeuralAgentNetwork({enabled,mode,paused=false}:{enabled:boolean,mode:Mode,paused?:boolean}) {
  const [graph,setGraph]=useState<Graph|null>(null);
  const [error,setError]=useState("");
  const [query,setQuery]=useState("");
  const [selected,setSelected]=useState("core");
  const [motionPaused,setMotionPaused]=useState(false);
  const canvas=useRef<HTMLCanvasElement>(null);
  const positions=useRef<Record<string,{x:number,y:number}>>({});
  useEffect(()=>{
    if(!enabled){setGraph(null);setError("");return;}
    let alive=true,inFlight=false;
    const controller=new AbortController();
    async function refresh(){
      if(inFlight||document.hidden)return;
      inFlight=true;
      try{
        const result=await fetch("/api/sync/agent-graph",{cache:"no-store",signal:AbortSignal.any([controller.signal,AbortSignal.timeout(5000)])});
        if(!result.ok){
          if(result.status===401||result.status===403||result.status===503) {
            if(alive)setGraph(null);
          }
          throw Error();
        }
        const data=normalizeGraph(await result.json()) as Graph;
        if(alive){
          setGraph(old=>old&&JSON.stringify(old.nodes)===JSON.stringify(data.nodes)&&JSON.stringify(old.edges)===JSON.stringify(data.edges)&&
             old.workerOnline===data.workerOnline&&old.environment===data.environment?old:data);
          setError("");
        }
      }catch{if(alive)setError("Registry connection unavailable. Re-pair or check the local host.");}
      finally{inFlight=false;}
    }
    void refresh();
    const timer=setInterval(()=>void refresh(),5000);
    document.addEventListener("visibilitychange",refresh);
    return()=>{alive=false;controller.abort();clearInterval(timer);document.removeEventListener("visibilitychange",refresh);};
  },[enabled]);
  useEffect(()=>{
    if(!graph||!canvas.current)return;
    const el=canvas.current,ctx=el.getContext("2d");
    if(!ctx)return;
    const motion=matchMedia("(prefers-reduced-motion: reduce)");
    let width=0,height=0,frame=0,last=0,time=0;
    function render(){
      if(!ctx||!graph)return;
      positions.current=drawNetwork(ctx,graph,mode,width,height,time,selected,!paused&&!motionPaused&&!motion.matches);
    }
    function resize(){
      const r=el.getBoundingClientRect(),d=Math.min(devicePixelRatio||1,1.5);
      width=Math.round(r.width);height=Math.round(r.height);
      el.width=Math.round(width*d);el.height=Math.round(height*d);
      ctx?.setTransform(d,0,0,d,0,0);render();
    }
    function tick(now:number){
      if(!document.hidden&&!paused&&!motionPaused&&!motion.matches&&now-last>83){time+=Math.min(.1,(now-last)/1000);last=now;render();}
      frame=requestAnimationFrame(tick);
    }
    const observer=new ResizeObserver(resize);
    observer.observe(el); resize();
    motion.addEventListener("change",render);
    frame=requestAnimationFrame(tick);
    return()=>{observer.disconnect();motion.removeEventListener("change",render);cancelAnimationFrame(frame);};
  },[graph,mode,paused,motionPaused,selected]);
  if(!enabled)return <section className="neural-registry" aria-label={mode+" agent network"}><h3>Agent network</h3><p role="status">Pair with the local NEXUS host to view your registered agents and neural connections. The demo below is not your agent registry.</p><a href="/nexus">Open device connection settings</a></section>;
  if(!graph)return <section className="neural-registry" aria-label={mode+" agent network"}>
    <p role="status">{error||"Loading the registered agent network…"}</p>
  </section>;
  const agents=graph.nodes.filter(n=>n.group==="agent"||n.group==="subagent"),
    available=graph.nodes.filter(n=>n.group==="specialist"),
    chosen=graph.nodes.find(n=>n.id===selected)||graph.nodes[0],
    shown=graph.nodes.filter(n=>[n.label,n.company,n.detail,n.status].join(" ").toLowerCase().includes(query.toLowerCase()));
  return <section className="neural-registry" aria-label={mode+" agent network"}>
    <div className="neural-registry-header">
      <div><h3>Registered agent network</h3><p>{agents.length} registered workers · {agents.filter(n=>n.group==="subagent").length} registered sub-agents · {available.length} available specialists · {graph.environment}</p></div>
      <span className="neural-registry-state">{error?"Connection interrupted":graph.workerOnline?"Worker online":"Worker offline"} <button type="button" aria-pressed={motionPaused||paused} disabled={paused} onClick={()=>setMotionPaused(p=>!p)}>{motionPaused||paused?"Resume network motion":"Pause network motion"}</button></span>
    </div>
    {error&&<p role="alert">{error} Displaying the last known roster, not live activity.</p>}
    <canvas ref={canvas} role="img" aria-label={mode+" network with "+graph.nodes.length+" connected nodes"} className="neural-registry-canvas"
      onClick={e=>{
        const r=e.currentTarget.getBoundingClientRect(),x=e.clientX-r.left,y=e.clientY-r.top;
        let nearest="",distance=22;
        for(const [id,p] of Object.entries(positions.current)){
          const d=Math.hypot(p.x-x,p.y-y);
          if(d<distance){nearest=id;distance=d;}
        }
        if(nearest)setSelected(nearest);
      }}/>
    <div className="neural-legend"><span><i style={{background:palette.agent}}/>Registered agents</span><span><i style={{background:palette.subagent}}/>Registered sub-agents</span><span><i style={{background:palette.specialist}}/>Available specialists</span><span><i style={{background:palette.planned}}/>Planned roles</span></div>
    <div className="neural-registry-detail" aria-live="polite">
      <strong>{chosen.label}</strong><span>{chosen.company?chosen.company+" · ":""}{chosen.status}{chosen.detail?" · "+chosen.detail:""}</span>
    </div>
    <label className="neural-registry-search">Find an agent <input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Name, company, or status" /></label>
    <div className="neural-registry-roster" aria-label="Complete agent roster">
      {shown.map(n=><button key={n.id} type="button" aria-pressed={chosen.id===n.id} onClick={()=>setSelected(n.id)} data-agent-node={n.id}>
        <span className="neural-registry-dot" style={{background:palette[n.group]}}/><span><strong>{n.label}</strong><small>{n.group==="subagent"?"Sub-agent · ":n.group==="specialist"?"Built · not instantiated · ":""}{n.company?n.company+" · ":""}{n.status}</small></span>
      </button>)}
      {!shown.length&&<p>No agents match this search.</p>}
    </div>
    <p className="neural-registry-note">Electrical pulses illustrate registered connections, not observed activity. Available specialists are compiled but not yet instantiated. Planned and illustrative roles are separate.</p>
  </section>;
}
