// Conventional stereo. No synthetic widening of a mono source, no phase delays.
const widthOf = p => Math.max(1, Math.min(1.25, p.width ?? 1));
export function virtualMics(c, params = {}) {
  const input = c.createGain(), output = c.createGain();
  input.channelCount = 2; input.channelCountMode = 'explicit';
  const split = c.createChannelSplitter(2), merge = c.createChannelMerger(2);
  const a = c.createGain(), b = c.createGain(), d = c.createGain(), e = c.createGain();
  input.connect(split);
  split.connect(a,0); split.connect(b,1); split.connect(d,0); split.connect(e,1);
  a.connect(merge,0,0); b.connect(merge,0,0); d.connect(merge,0,1); e.connect(merge,0,1);
  merge.connect(output);
  function update(p) {
    const w=widthOf(p), direct=(1+w)/2, cross=(1-w)/2;
    for(const [node,value] of [[a,direct],[e,direct],[b,cross],[d,cross]]) {
      if(node.gain.setTargetAtTime)node.gain.setTargetAtTime(value,c.currentTime,.025);
      else node.gain.value=value;
    }
  }
  // Set initial values immediately (including in offline contexts).
  const w=widthOf(params);
  a.gain.value=e.gain.value=(1+w)/2; b.gain.value=d.gain.value=(1-w)/2;
  return {input,output,update};
}
export function wetSpace(c, verb, target, mode='natural') {
  if(mode!=='natural')throw Error('Mode stéréo invalide.');
  verb.connect(target);
}
export function adaptiveWet(amount,density,level=0,live=false) {
  return Math.max(0,Math.min(1,Number(amount)||0))*(live?.26:1)/(1+Math.max(0,density)*.045+Math.max(0,level)*3);
}
export function stereoStats(buffer){
  const l=buffer.getChannelData(0),r=buffer.getChannelData(Math.min(1,buffer.numberOfChannels-1));
  let ll=0,rr=0,lr=0,peak=0,clips=0;
  for(let i=0;i<l.length;i++){
    const a=l[i],b=r[i];ll+=a*a;rr+=b*b;lr+=a*b;
    const p=Math.max(Math.abs(a),Math.abs(b));peak=Math.max(peak,p);if(p>=.99)clips++;
  }
  const side=Math.sqrt(Math.max(0,ll+rr-2*lr)/Math.max(1e-12,ll+rr));
  const balance=10*Math.log10(Math.max(1e-12,ll)/Math.max(1e-12,rr));
  const correlation=lr/Math.max(1e-12,Math.sqrt(ll*rr));
  const state=peak<.0001?'silence':Math.abs(balance)>18?'déséquilibrée':buffer.numberOfChannels<2||side<.015?'mono':correlation<-.2?'phase suspecte':'stéréo';
  return {state,peak,clips,side,balance,correlation};
}
// Crossfade the tail into the head; only imported recorded audio is used.
export function makeLoop(c,buffer){
  const n=buffer.length,fade=Math.min(Math.floor(n/4),Math.round(buffer.sampleRate*.05));
  if(fade<1)throw Error('Texture trop courte.');
  const out=c.createBuffer(Math.min(2,buffer.numberOfChannels),n-fade,buffer.sampleRate);
  let peak=0;
  for(let ch=0;ch<out.numberOfChannels;ch++){
    const src=buffer.getChannelData(ch),dst=out.getChannelData(ch);
    for(let i=0;i<dst.length;i++){
      const x=i<fade?src[n-fade+i]*(1-i/fade)+src[i]*(i/fade):src[i];
      dst[i]=x;peak=Math.max(peak,Math.abs(x));
    }
  }
  const scale=peak>.0001?Math.min(3,.65/peak):1;
  for(let ch=0;ch<out.numberOfChannels;ch++){
    const a=out.getChannelData(ch);for(let i=0;i<a.length;i++)a[i]*=scale;
  }
  return out;
}
export function ambienceGain(level,density,rms=0){
  return .16*Math.max(0,Math.min(1,level||0))/(1+.075*Math.max(0,density)+3*Math.max(0,rms));
}
