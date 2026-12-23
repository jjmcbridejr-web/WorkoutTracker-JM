"use strict";
/* Camera rep counting and form cues for Dumbbell Coach.
   Everything runs on the device. No frame is recorded, saved or sent anywhere. */
(function(root){

/* ---------------- Geometry ---------------- */
const L={ls:11,rs:12,le:13,re:14,lw:15,rw:16,lh:23,rh:24,lk:25,rk:26,la:27,ra:28};
const sub=(a,b)=>({x:a.x-b.x,y:a.y-b.y,z:(a.z||0)-(b.z||0)});
const len=v=>Math.hypot(v.x,v.y,v.z);
const between=(u,v)=>{ const d=len(u)*len(v); return d?Math.acos(Math.max(-1,Math.min(1,(u.x*v.x+u.y*v.y+u.z*v.z)/d)))*180/Math.PI:0 };
const angle=(a,b,c)=>between(sub(a,b),sub(c,b));       // angle at b
const mid=(a,b)=>({x:(a.x+b.x)/2,y:(a.y+b.y)/2,z:((a.z||0)+(b.z||0))/2});

/* Body angles from one frame of landmarks. A side is null when the camera can't see it well enough. */
function measure(lm){
  const seen=(...k)=>k.every(i=>(lm[L[i]].visibility??1)>=0.5), p=k=>lm[L[k]];
  const side=s=>{
    const arm=seen(s+"s",s+"e",s+"w",s+"h"), leg=seen(s+"s",s+"h",s+"k",s+"a");
    return {
      elbow:arm?angle(p(s+"s"),p(s+"e"),p(s+"w")):null,        // 180 = straight arm
      raise:arm?angle(p(s+"h"),p(s+"s"),p(s+"e")):null,        // 0 = upper arm at the side, 180 = overhead
      knee:leg?angle(p(s+"h"),p(s+"k"),p(s+"a")):null,         // 180 = straight leg
      hip:leg?angle(p(s+"s"),p(s+"h"),p(s+"k")):null,          // 180 = standing tall
      low:leg&&seen(s+"w")?(p(s+"w").y-p(s+"k").y)/Math.max(.01,p(s+"a").y-p(s+"k").y):null  // hand height: 0 = knee, 1 = ankle
    };
  };
  const torso=seen("ls","lh")||seen("rs","rh");
  const v=torso?sub(mid(p("ls"),p("rs")),mid(p("lh"),p("rh"))):null;
  return {l:side("l"),r:side("r"),lean:v?between(v,{x:0,y:-1,z:0}):null};
}
const avg=(m,k)=>{ const v=[m.l[k],m.r[k]].filter(x=>x!=null); return v.length?v.reduce((a,b)=>a+b)/v.length:null };
const least=(m,k)=>{ const v=[m.l[k],m.r[k]].filter(x=>x!=null); return v.length?Math.min(...v):null };

/* ---------------- Exercises ----------------
   sig:   the angle that moves. from: start position. to: far enough to be a rep. part: far enough to be a real attempt.
   hold:  must be true in the start position (and, with keep, during the rep), so picking up a dumbbell isn't counted.
   check: looks at one finished rep and returns a cue, worst problem first. Cue wording avoids the voice-command words. */
const MOVES={
  curl:{name:"curl",place:"Prop the phone at waist height and stand at an angle to it, head to hips in view.",see:"your arms and hips",
    arms:true,sig:(m,s)=>m[s].elbow,from:145,to:80,part:115,
    hold:(m,s)=>m[s].raise==null||m[s].raise<45, extra:(m,s)=>({raise:m[s].raise}),
    check:r=>r.sway>14?"Keep your body still, no swinging.":r.max.raise-r.base.raise>32?"Keep your elbows by your sides.":r.far>65?"Curl all the way up.":null},
  squat:{name:"squat",place:"Prop the phone at knee to waist height and stand side-on or at an angle, whole body in view.",see:"your whole body",
    sig:m=>avg(m,"knee"),from:155,to:115,part:140,
    hold:m=>{ const e=least(m,"elbow"); return e==null||e<125 }, keep:true, holdMsg:"Hold the dumbbell at your chest to start.",
    check:r=>r.sway>42?"Keep your chest up.":r.far>100?"Sit a little deeper.":null},
  rdl:{name:"Romanian deadlift",place:"Prop the phone at waist height and stand side-on, whole body in view.",see:"your whole body",
    sig:m=>avg(m,"hip"),from:158,to:122,part:142, extra:m=>({knee:avg(m,"knee"),low:avg(m,"low")}),
    voidRep:r=>r.max.low>.8||(r.max.low>.35&&r.min.knee<110),   // hands near the floor: setting the dumbbells down
    check:r=>r.min.knee<115?"Push your hips back and bend your knees less.":r.far<60?"Stop at mid-shin, keep your back flat.":null},
  lateral:{name:"lateral raise",place:"Prop the phone at waist height and face it, head to hips in view.",see:"your arms and hips",
    sig:m=>avg(m,"raise"),from:38,to:66,part:52,up:true,
    check:r=>r.sway>11?"Keep your body still, no swinging.":r.far>118?"Stop at shoulder height.":r.far<82?"Lift to shoulder height.":null},
  overhead:{name:"overhead extension",place:"Prop the phone at waist height and stand side-on, hips to raised hands in view.",see:"your arms and hips",
    sig:m=>avg(m,"elbow"),from:142,to:98,part:122, extra:m=>({raise:avg(m,"raise")}),
    hold:m=>avg(m,"raise")>115, keep:true, holdMsg:"Raise the dumbbell overhead to start.",
    check:r=>r.min.raise<128?"Keep your elbows up.":r.far>88?"Lower it further behind your head.":r.top<152?"Straighten your arms at the top.":null}
};
function moveFor(name){
  const n=String(name).toLowerCase();
  if(/goblet squat/.test(n)) return "squat";
  if(/romanian deadlift|\brdl\b/.test(n)) return "rdl";
  if(/lateral raise/.test(n)) return "lateral";
  if(/overhead/.test(n)&&/tri(ce|c)/.test(n)) return "overhead";
  if(/\bcurls?\b/.test(n)&&!/concentration|incline|preacher|leg|wrist/.test(n)) return "curl";
  return null;
}

/* ---------------- Rep counter ----------------
   feed(landmarks, ms) once per frame. Returns {state, count, event} where event is "ready", "rep", "short" or null. */
class RepCounter{
  constructor(kind){ this.kind=kind; this.m=MOVES[kind]; this.count=0; this.short=0; this.state="looking"; this.issues={};
    this.trk=this.m.arms?{l:this.track(),r:this.track()}:{b:this.track()}; this.seenAt=0; this.readyAt=null; this.quiet=99 }
  track(){ return {n:0,v:null,h:[],t:0,phase:"start",rep:null,base:null,top:null} }
  feed(lm,t){
    const out={state:this.state,count:this.count,event:null,cue:null,hint:null};
    const m=lm?measure(lm):null, M=this.m, d=M.up?-1:1;        // flip the sign so every move goes from high to low
    const val=k=>m?M.sig(m,k==="b"?undefined:k):null;
    const live=Object.keys(this.trk).filter(k=>val(k)!=null);
    if(!live.length||m.lean==null){
      if(t-this.seenAt>1500){ this.reset(); out.hint="Step back so I can see "+M.see+"." }
      out.state=this.state; return out;
    }
    this.seenAt=t;
    for(const k of live){
      const T=this.trk[k], raw=val(k); T.h.push(raw); if(T.h.length>3) T.h.shift();
      const med=T.h.slice().sort((a,b)=>a-b)[T.h.length>>1], dt=Math.min(500,Math.max(1,t-T.t));
      T.v=T.v==null||dt>=500?med:T.v+(med-T.v)*(1-Math.exp(-dt/70)); T.t=t;
    }
    const at=k=>this.trk[k].v*d, from=M.from*d, to=M.to*d, part=M.part*d;
    const held=k=>!M.hold||M.hold(m,k==="b"?undefined:k);
    if(this.state!=="tracking"){
      const inPlace=live.every(k=>at(k)>=from&&held(k));
      if(!inPlace){ this.readyAt=null; this.state="looking"; out.hint=live.every(held)?"Get into the start position.":(M.holdMsg||"Get into the start position.") }
      else{
        this.readyAt=this.readyAt??t; this.lean0=this.lean0==null?m.lean:this.lean0*.8+m.lean*.2;
        out.hint="Hold still…";
        if(t-this.readyAt>=800){ this.state="tracking"; out.event="ready"; out.hint=null }
      }
      out.state=this.state; return out;
    }
    for(const k of live){
      const T=this.trk[k], v=at(k), ex=M.extra?M.extra(m,k==="b"?undefined:k):{};
      if(M.keep&&!held(k)){ T.lost=T.lost??t; if(t-T.lost>400){ T.rep=null; T.phase="start"; this.state="looking"; this.readyAt=null; out.state=this.state; out.hint=M.holdMsg; return out } continue }
      T.lost=null;
      if(T.phase==="start"){
        T.top=T.top==null?v:Math.max(T.top,v);
        if(v>=from){ T.base=ex }
        else if(!T.rep){ T.rep={t0:t,far:v,min:{...ex},max:{...ex},base:T.base||ex,sway:0,top:T.top}; }
      }
      const r=T.rep; if(!r) continue;
      r.far=Math.min(r.far,v); r.sway=Math.max(r.sway,Math.abs(m.lean-this.lean0));
      for(const q in ex) if(ex[q]!=null){ r.min[q]=Math.min(r.min[q]??ex[q],ex[q]); r.max[q]=Math.max(r.max[q]??ex[q],ex[q]) }
      if(v<=to) T.phase="far";
      if(v>=from){                                              // back at the start
        const took=t-r.t0, done=T.phase==="far", tried=r.far<=part;
        T.rep=null; T.phase="start"; T.top=v;
        if(took<500||(M.voidRep&&M.voidRep(r))) continue;
        const R={...r,far:r.far*d,top:r.top*d};
        if(done){
          T.n++; const c=Math.max(...Object.values(this.trk).map(x=>x.n));   // both arms together, or alternating: reps per arm
          const cue=M.check(R); if(cue) this.issues[cue]=(this.issues[cue]||0)+1;
          if(c>this.count){ this.count=c; this.quiet++; out.event="rep"; if(cue&&this.quiet>=(cue===this.lastCue?3:1)){ out.cue=cue; this.lastCue=cue; this.quiet=0 } }
        } else if(tried&&out.event!=="rep"&&t-(this.shortAt??-9e9)>1000){ this.shortAt=t; this.short++; out.event="short"; out.cue="That one was short. Full range." }
      }
    }
    out.state=this.state; out.count=this.count; return out;
  }
  reset(){ this.state="looking"; this.readyAt=null; for(const k in this.trk){ const T=this.trk[k]; T.rep=null; T.phase="start"; T.h=[]; T.v=null; T.top=null } }
}

/* ---------------- Camera + pose engine ---------------- */
const BONES=[["ls","rs"],["ls","le"],["le","lw"],["rs","re"],["re","rw"],["ls","lh"],["rs","rh"],["lh","rh"],["lh","lk"],["lk","la"],["rh","rk"],["rk","ra"]];
class CoachCamera{
  // on: {status(text), frame(result), fail(text)}
  constructor(canvas,on){ this.cv=canvas; this.on=on; this.video=document.createElement("video"); this.video.playsInline=true; this.video.muted=true; this.facing="user"; this.counter=null; this.run=0 }
  get open(){ return !!this.stream }
  async engine(){
    if(!this.loading) this.loading=(async()=>{
      if(!root.Pose) await new Promise((ok,no)=>{ const s=document.createElement("script"); s.src="pose/pose.js"; s.onload=ok; s.onerror=()=>{ s.remove(); no(new Error("load")) }; document.head.append(s) });
      const p=new root.Pose({locateFile:f=>"pose/"+f});
      p.setOptions({modelComplexity:0,smoothLandmarks:true,enableSegmentation:false,minDetectionConfidence:.5,minTrackingConfidence:.5});
      p.onResults(r=>{ this.last=r }); await p.initialize(); return p;
    })().catch(e=>{ this.loading=null; throw e });
    return this.loading;
  }
  async start(){
    if(this.stream||this.starting) return; this.starting=true; const id=++this.run;
    try{
      if(!navigator.mediaDevices||!navigator.mediaDevices.getUserMedia) throw Object.assign(new Error(),{name:"NoCamera"});
      this.on.status("Starting camera…");
      const st=await navigator.mediaDevices.getUserMedia({audio:false,video:{facingMode:this.facing,width:{ideal:640},height:{ideal:480},frameRate:{ideal:30}}});
      if(id!==this.run){ st.getTracks().forEach(t=>t.stop()); return }
      this.stream=st; this.video.srcObject=st; await this.video.play();
      st.getVideoTracks()[0].onended=()=>{ if(this.stream===st){ this.stop(); this.on.fail("The camera stopped. Tap Camera to turn it back on.") } };
      this.on.status("Loading body tracking. The first time downloads about 12 MB…");
      const pose=await this.engine(); if(id!==this.run) return;
      this.on.status(""); this.loop(pose,id);
    }catch(e){
      if(id!==this.run) return;
      this.stop();
      this.on.fail({NotAllowedError:"Camera permission is blocked. Tap the icon next to the address, or the app's settings, and allow Camera.",NotFoundError:"No camera found.",NoCamera:"This browser can't use the camera here.",NotReadableError:"Another app is using the camera."}[e.name]||"Body tracking couldn't load. Check your connection and try again.");
    }finally{ if(id===this.run||!this.stream) this.starting=false }
  }
  async loop(pose,id){
    let next=0;
    while(id===this.run){
      await new Promise(r=>setTimeout(r,Math.max(0,next-performance.now())));
      if(id!==this.run) return;
      next=performance.now()+55;                                 // about 15 to 18 looks a second is plenty and saves battery
      if(!this.counter||this.video.readyState<2){ next+=150; continue }
      try{ this.last=null; await pose.send({image:this.video}); }
      catch(e){ if(id===this.run){ this.stop(); this.loading=null; this.on.fail("Body tracking stopped. Tap Camera to try again.") } return }
      if(id!==this.run||!this.counter) continue;
      const r=this.last||{}, res=this.counter.feed(r.poseWorldLandmarks||null,performance.now());
      this.draw(r.poseLandmarks,res); this.on.frame(res);
    }
  }
  draw(lm,res){
    const v=this.video,c=this.cv,g=c.getContext("2d"),W=v.videoWidth,H=v.videoHeight; if(!W) return;
    if(c.width!==W||c.height!==H){ c.width=W; c.height=H }
    g.save(); if(this.facing==="user"){ g.translate(W,0); g.scale(-1,1) }
    g.drawImage(v,0,0,W,H);
    if(lm){ g.lineWidth=Math.max(3,W/130); g.strokeStyle=g.fillStyle=res.state==="tracking"?"#3fb68b":"#e0a83a"; g.lineCap="round";
      const P=k=>lm[L[k]], vis=k=>(P(k).visibility??1)>=.5;
      BONES.forEach(([a,b])=>{ if(vis(a)&&vis(b)){ g.beginPath(); g.moveTo(P(a).x*W,P(a).y*H); g.lineTo(P(b).x*W,P(b).y*H); g.stroke() } });
      Object.keys(L).forEach(k=>{ if(vis(k)){ g.beginPath(); g.arc(P(k).x*W,P(k).y*H,g.lineWidth*1.2,0,7); g.fill() } }) }
    g.restore();
  }
  stop(){ this.run++; this.starting=false; if(this.stream){ this.stream.getTracks().forEach(t=>t.stop()); this.stream=null } this.video.srcObject=null; const c=this.cv; c.getContext("2d").clearRect(0,0,c.width,c.height) }
  async flip(){ this.facing=this.facing==="user"?"environment":"user"; if(this.stream||this.starting){ this.stop(); await this.start() } }
}
const api={RepCounter,CoachCamera,MOVES,moveFor,measure,L};
if(typeof module!=="undefined"&&module.exports) module.exports=api; else root.DBCam=api;
})(typeof window!=="undefined"?window:globalThis);
