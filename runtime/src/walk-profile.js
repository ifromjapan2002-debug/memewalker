// An original, compact retargeting profile calibrated against OpenSim's
// experimental-marker IK example, subject01_walk1_ik.mot (see docs/Walking.md).
// Symmetrized Fourier fits: degrees for rotation, metres divided by a .90 m
// reference leg for translation. No source model or full recording is bundled.
const tau=2*Math.PI, rad=Math.PI/180;
const wave=(t,a,b,c=0,d=0,h=1)=>a*Math.cos(h*t)+b*Math.sin(h*t)+c*Math.cos(3*h*t)+d*Math.sin(3*h*t);

export function humanWalk(phase) {
  const t=tau*phase;
  const yaw=rad*wave(t,-3.38,-1.89,.58,-.40);
  const roll=rad*wave(t,-2.47,.84,-1.40,.03);
  const pitch=rad*(.79*Math.cos(2*t)+.03*Math.sin(2*t)-.08*Math.cos(4*t)+.16*Math.sin(4*t));
  return {
    sway:-wave(t,.0252,-.0211,.0004,.0018)/.90,
    rise:(-.0161*Math.cos(2*t)-.009*Math.sin(2*t)-.0004*Math.cos(4*t)+.0014*Math.sin(4*t))/.90,
    yaw,roll,pitch,
    torsoYaw:yaw+rad*.80*wave(t,6.64,-.72,-.20,.92),
    torsoRoll:roll+rad*.65*wave(t,.54,-3.43,2,-.47)
  };
}

// Ground roll is an authored contact correction, not a raw mocap angle.
// C1 interpolation has matching derivatives at the wrap and all key poses.
const rollKeys=[[0,-.15],[.115,0],[.49,0],[.60,.32],[.72,.10],[.85,-.12],[1,-.15]];
export function footRoll(phase) {
  const p=((phase%1)+1)%1;
  for(let i=1;i<rollKeys.length;i++){
    const [end,b]=rollKeys[i], [start,a]=rollKeys[i-1];
    if(p<=end){const u=(p-start)/(end-start);return a+(b-a)*u*u*(3-2*u);}
  }
  return rollKeys[0][1];
}
