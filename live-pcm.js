class PianoLivePCM extends AudioWorkletProcessor {
  constructor() {
    super(); this.recording=false; this.reset(); this.statsReset();
    this.port.onmessage=({data})=>{
      if(data==='start'){this.reset();this.recording=true;}
      if(data==='stop'){this.flush();this.recording=false;this.port.postMessage({done:true});}
    };
  }
  reset(){this.l=new Float32Array(4096);this.r=new Float32Array(4096);this.n=0;}
  statsReset(){this.count=0;this.sl=0;this.sr=0;this.diff=0;this.peak=0;this.si=0;this.co=0;this.si2=0;this.co2=0;}
  flush(){if(!this.n)return;const l=this.l.slice(0,this.n),r=this.r.slice(0,this.n);this.port.postMessage({l,r},[l.buffer,r.buffer]);this.n=0;}
  process(inputs, outputs){
    const a=inputs[0],o=outputs[0];if(!a?.length)return true;
    for(let i=0;i<a[0].length;i++){
      const l=a[0][i],r=a[1]?.[i]??l;
      if(o[0])o[0][i]=l;if(o[1])o[1][i]=r;
      if(this.recording){this.l[this.n]=l;this.r[this.n]=r;if(++this.n===4096)this.flush();}
      this.sl+=l*l;this.sr+=r*r;this.diff+=(l-r)**2;this.peak=Math.max(this.peak,Math.abs(l),Math.abs(r));
      const p=2*Math.PI*997*this.count/sampleRate;
      this.si+=l*Math.sin(p);this.co+=l*Math.cos(p);this.si2+=r*Math.sin(p);this.co2+=r*Math.cos(p);
      if(++this.count>=Math.round(sampleRate*.05)){
        this.port.postMessage({stats:{rms:Math.sqrt((this.sl+this.sr)/(2*this.count)),diff:Math.sqrt(this.diff/Math.max(1e-12,this.sl+this.sr)),peak:this.peak,tone:2*Math.max(Math.hypot(this.si,this.co),Math.hypot(this.si2,this.co2))/this.count,channels:a.length}});
        this.statsReset();
      }
    }
    return true;
  }
}
registerProcessor('piano-live-pcm',PianoLivePCM);
