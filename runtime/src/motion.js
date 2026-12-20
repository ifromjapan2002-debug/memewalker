// Poses use the actor frame (+Z forward, Y up, units = standing heights).
// Neither the native anchor nor the imported mesh's bind matrices are modified.
import { Vector3, Quaternion, Euler, Matrix4, MathUtils } from 'three';
import { humanWalk, footRoll } from './walk-profile.js';
export { createDemo } from './demo.js';

const V = (x,y,z) => new Vector3(x,y,z);
const Q = (x=0,y=0,z=0) => new Quaternion().setFromEuler(new Euler(x,y,z,'YXZ'));
const { clamp } = MathUtils;
const smooth = x => MathUtils.smoothstep(x,0,1);
const { PI, sin, cos, sqrt } = Math;
const tau = PI*2;
const sides = [['left',1,'左'],['right',-1,'右']];
const aliases = {
  hips:['hips','pelvis','下半身'], spine:['spine','上半身','chest'], chest:['chest','上半身2','spine1'],
  upperChest:['upperchest','上半身3','spine2'], neck:['neck','首'], head:['head','頭']
};
const segments = {
  Shoulder:['shoulder','clavicle','肩'],UpperArm:['upperarm','arm','腕'],LowerArm:['lowerarm','forearm','elbow','ひじ','肘'],
  Hand:['hand','wrist','手首','手腕'],UpperLeg:['upperleg','upleg','thigh','足','脚','大腿'],
  LowerLeg:['lowerleg','knee','shin','leg','ひざ','膝','小腿'],Foot:['foot','ankle','足首'],
  Toes:['toes','toe','つま先'],Eye:['eye','目']
};
for (const [name,,jp] of sides) {
  for (const [suffix,labels] of Object.entries(segments)) {
    aliases[name+suffix] = labels.flatMap(s => [jp+s,name+s,name[0]+s,s+name[0]]);
  }
}
function key(name) {
  return name.normalize('NFKC').toLowerCase().replace(/[\s._:\-]/gu,'')
    .replace(/^(mixamorig\d*|jbip|bip\d*|armature|def)/,'');
}

// Cache canonical positions and parent frames once at bind, even under scaled AR parents.
// Desired rotations are absolute deltas, converted back to each joint's native local axes.
export function bind(actor) {
  const {body,vrm} = actor;
  actor.resetPose?.();
  body.updateWorldMatrix(true,true);
  const inverse = body.matrixWorld.clone().invert();
  const candidates = new Map();
  if (!vrm) body.traverse(b => { if (b.isBone) candidates.set(key(b.name),b); });
  const joints = {}, byBone = new Map();
  for (const [name,labels] of Object.entries(aliases)) {
    const b = vrm ? vrm.humanoid.getNormalizedBoneNode(name) :
      labels.map(s=>candidates.get(key(s))).find(Boolean);
    if (!b || byBone.has(b)) continue;
    const parentQ = new Quaternion();
    new Matrix4().multiplyMatrices(inverse,b.parent.matrixWorld).decompose(V(),parentQ,V());
    const j = {
      name,b,parentQ,invParentQ:parentQ.clone().invert(),
      p: V().setFromMatrixPosition(b.matrixWorld).applyMatrix4(inverse),
      rest:b.quaternion.clone()
    };
    joints[name] = j;
    byBone.set(b,j);
  }
  const ordered = Object.values(joints);
  for (const j of ordered) {
    j.depth = 0;
    for (let p=j.b.parent; p && p!==body; p=p.parent) {
      if (!j.parent) j.parent=byBone.get(p);
      j.depth++;
    }
  }
  ordered.sort((a,b)=>a.depth-b.depth);
  function chain(a,b,c) {
    if (!a || !b || !c) return null;
    const u = b.p.clone().sub(a.p), v = c.p.clone().sub(b.p);
    const A=u.length(), B=v.length();
    if (!(A>.001 && B>.001 && A+B<1.5)) return null;
    return {a,b,c,u:u.normalize(),v:v.normalize(),A,B};
  }
  const limbs = sides.map(([side,s])=>({
    s,arm:chain(joints[side+'UpperArm'],joints[side+'LowerArm'],joints[side+'Hand']),
    leg:chain(joints[side+'UpperLeg'],joints[side+'LowerLeg'],joints[side+'Foot'])
  }));
  // Roll the sole only when the rig exposes a credible forward toe joint.
  // Other rigs retain the exact planted-ankle gait rather than guessing a foot.
  for (const [i,[side]] of sides.entries()) {
    const leg=limbs[i].leg, toe=joints[side+'Toes'];
    if(!leg||!toe||toe.parent!==leg.c) continue;
    const f=toe.p.clone().sub(leg.c.p), span=leg.A+leg.B;
    if(f.z>.045*span && f.z<.45*span && Math.abs(f.x)<.6*f.z &&
       leg.c.p.y>0 && leg.c.p.y<.28*span) {
      leg.sole={heel:V(0,-leg.c.p.y,-.45*f.z), toe:V(f.x,-leg.c.p.y,1.25*f.z)};
    }
  }
  const legs = limbs.map(l=>l.leg).filter(Boolean);
  const length = legs.length ? Math.min(...legs.map(l=>l.A+l.B)) : .45;
  const hip = legs.length ? legs.reduce((v,l)=>v.add(l.a.p),V()).divideScalar(legs.length) :
    joints.hips?.p.clone() || V(0,.5,0);
  const sitY = legs.length ? Math.max(...legs.map(l=>l.B+l.c.p.y)) : .29;
  return {joints,ordered,limbs,length,hip,sitY,seatHeight:Math.max(.005,sitY-.096*length)};
}

function aim(pose,limb,u,v) {
  const upper = new Quaternion().setFromUnitVectors(limb.u,u.normalize());
  // Carry twist into the forearm/shin before bending the second segment.
  const lower = new Quaternion().setFromUnitVectors(limb.v.clone().applyQuaternion(upper),v.normalize());
  pose.d[limb.a.name] = upper;
  pose.d[limb.b.name] = lower.multiply(upper);
}

// Analytic two-link IK. In stance the ankle target recedes exactly as far as the
// actor advances. Reach and knee bend come from the imported bone lengths.
export function reach(pose,limb,target,pole) {
  const {A,B} = limb;
  const distance = clamp(target.length(),Math.abs(A-B)+1e-5,A+B-1e-6);
  if (target.lengthSq()<1e-12) target.set(0,-1,0);
  const n = target.normalize();
  const along = (A*A-B*B+distance*distance)/(2*distance);
  pole.addScaledVector(n,-pole.dot(n));
  if (pole.lengthSq()<1e-10) {
    pole.set(1,0,0);
    if (Math.abs(n.x)>.8) pole.set(0,1,0);
    pole.addScaledVector(n,-pole.dot(n));
  }
  const knee = pole.setLength(sqrt(Math.max(0,A*A-along*along))).addScaledVector(n,along);
  aim(pose,limb,knee,n.multiplyScalar(distance).sub(knee));
}

export function apply(actor,rig,pose) {
  actor.body.position.copy(pose.shift);
  actor.body.quaternion.copy(pose.turn);
  for (const j of rig.ordered) {
    const d = pose.d[j.name];
    const upstream = j.parent?.applied;
    j.applied = d || upstream;
    if (!d) {
      j.b.quaternion.copy(j.rest);
      continue;
    }
    const local = j.b.quaternion.copy(j.invParentQ);
    if (upstream) local.multiply(temp.copy(upstream).invert());
    local.multiply(d).multiply(j.parentQ).multiply(j.rest);
  }
}
const temp = new Quaternion();

// A rotating hip changes the position of its child thigh socket. Match
// apply()'s absolute-delta frames before solving either leg, including blends.
function jointOrigin(j,pose) {
  if(!j.parent) return j.p.clone();
  let p=j.parent;
  while(p&&!pose.d[p.name])p=p.parent;
  const offset=j.p.clone().sub(j.parent.p);
  if(p)offset.applyQuaternion(pose.d[p.name]);
  return jointOrigin(j.parent,pose).add(offset);
}

function strideTarget(phase,stride,running,human) {
  const stance = running ? .39 : .6;
  const u = clamp((phase-stance)/(1-stance),0,1);
  // A Hermite return path preserves horizontal velocity at heel strike / toe-off.
  const swing = sin(PI*u);
  // Walking: zero vertical and angular speed at both ends of the swing.
  // Bound toe/heel rotation by available clearance even on short legs.
  const lift = stride*(running ? .15 : human ? .067 : .075)*swing*swing*(1+.28*cos(PI*u));
  const pitch = running ? .97*swing*cos(PI*u) :
    Math.min(.57,stride*.58)*swing*swing*cos(PI*u);
  return {
    z: stride*(.5*stance-phase+smooth(u)),
    // Reserve toe/heel clearance where ankle pitch changes near contact.
    y: running ? Math.max(lift,(pitch>0 ? .114 : -.06)*sin(pitch)) : lift,
    pitch
  };
}

// A continuously differentiable minimum that never exceeds either bound.
// Keep a small knee bend: the IK bend angle is singular at full extension.
function softMin(a,b,width) {
  const overlap = Math.max(0,width-Math.abs(a-b));
  return Math.min(a,b)-overlap*overlap/(4*width);
}

function strideLength(rig,run,human) {
  return Math.min(run?1.1:human?.66:.79,(run?2.45:human?1.42:1.74)*rig.length);
}

function procedural(rig,action,t,distance,seat,style=0,human=false,support=0) {
  const pose = {shift:V(),turn:Q(),d:{}};
  const {hip,limbs,length:L,sitY,joints} = rig;
  const run = action==='run', walking = run || action==='walk';
  const stride = strideLength(rig,run,human);
  const phase = ((distance/stride+(run ? .195 : .30))%1+1)%1;
  const beat = tau*phase;
  const natural=human && action==='walk' ? humanWalk(phase) : null;
  pose.soleRoll=!!natural;
  const breath = sin(t*1.55+style*.61);
  const shift = pose.shift;
  let lean = .018, twist = .012*breath, tilt = 0;
  let head = -.012*breath;
  const dance = sin(t*tau), bounce = .5-.5*cos(t*2*tau);
  const jump = action==='jump' ? clamp((t-.21)/.48,0,1) : 0;
  const flight = 4*jump*(1-jump);
  const compression = t<.21 ? sin(PI*t/.21) : t<.69 ? 0 : sin(PI*clamp((t-.69)/.25,0,1));
  const inSeat = action==='sit';
  const squat = action==='squat';
  if (walking) {
    shift.x = (run?.022:.045)*L*sin(beat-.27);
    // Anticipate the reach needed at double support (phase .05 and .55).
    // The longer the stride relative to the leg, the lower the pelvis.
    const drop = L-sqrt(Math.max(0,L*L-(.30*stride)**2));
    shift.y = run ? L*(-.086-.119*cos(beat*2-2.1)) :
      -.020*L-drop*(.5+.5*cos(beat*2-.2*PI));
    lean = run?.235:human?.028:.058;
    twist = (run?.19:human?.075:.094)*cos(beat-.35);
    tilt = (human?-.027:-.043)*sin(beat);
    head = -.73*lean;
    if(natural){
      // Measured pelvis lift, lateral transfer and opposing thorax twist.
      // Adapt the translations to this character's leg length and reach.
      shift.x=L*natural.sway;
      shift.y=-.008*L-.32*drop+L*natural.rise;
      lean=.035+natural.pitch*.35;
      twist=natural.torsoYaw;
      tilt=natural.torsoRoll;
      head=-lean*.85;
      if(joints.hips)pose.d.hips=Q(natural.pitch,natural.yaw,natural.roll);
    }
  } else if (action==='idle' && human) {
    // Six neutral personality presets; independent slow, bounded weight shifts.
    const s=[1,-1,1,-1,1,-1][style]||1;
    const k=[.75,.95,1.15,.65,.85,1.05][style]||.75;
    const w=sin(t*.77*k+s*.7), b=sin(t*1.55*k);
    shift.x=L*(s*.027+.026*w);
    shift.y=-L*(.018+.006*b);
    lean=.018+.014*b;
    tilt=-s*.027-.018*w;
    twist=.035*w;
    head=-.014*b+s*.018;
  } else if (action==='kiss'||action==='pat') {
    const e=smooth(t/.65)*(1-smooth((t-1.8)/.75));
    lean=(action==='kiss'?.22:.065)*e;
    shift.z=L*(action==='kiss'?.055:.018)*e;
    head=-.12*e;
  } else if (inSeat) {
    // Seat plane, expressed above the floor in standing-height units.
    // Preserve pelvic contact even for a child-sized actor on a high sofa.
    shift.y = (seat > 0 ? seat + .096*L : sitY)-hip.y;
    // Shift the upper torso over the pelvis without moving either contact.
    const weight = sin(.57*t+style);
    // Keep the rib cage forward of a close backrest and counter-rotate the
    // head without moving the pelvis, knees or feet off their constraints.
    lean = .057+.014*breath+.125*support;
    twist = .04*weight;
    tilt = -.023*weight;
    head = -.025-.01*breath-.095*support;
  } else if (squat) {
    shift.y = -.42*L;
    shift.z = -.26*L;
    lean = .51;
    head = -.37;
  } else if (action==='bow') {
    lean = .91*smooth(t/.6)*(1-smooth((t-1.45)/.62));
    shift.z = -.11*L*lean;
    head = .1*lean;
  } else if (action==='jump') {
    shift.y = L*(.40*flight-.206*compression);
    lean = .27*compression;
  } else if (action==='dance') {
    shift.x = .15*L*dance;
    shift.y = -L*(.055+.15*bounce);
    tilt = -.15*dance;
    twist = .28*cos(t*tau);
  } else if (action==='sleep') {
    pose.turn = Q(-PI/2);
    shift.set(hip.x,.127,hip.z).sub(hip.clone().applyQuaternion(pose.turn));
    lean = 0;
    head = .095;
  } else {
    shift.y = -.011*L*(1+breath);
  }

  pose.d.spine = Q(lean,twist,tilt);
  if(natural){
    // Keep the rib cage distinct from the pelvis, without overtwisting the
    // neck. All quantities here are actor-frame rotations, not additive Euler angles.
    if(joints.chest)pose.d.chest=Q(lean,twist*1.12,tilt*.85);
    if(joints.upperChest)pose.d.upperChest=Q(lean,twist*1.16,tilt*.75);
  }
  pose.d.head = Q(lean+head,twist*.32,tilt*.37);
  const feet = [];
  let pelvisLimit = Infinity;
  for (const {leg,s} of limbs) {
    if (!leg) continue;
    const p=(phase+(s<0?.5:0))%1;
    const f = walking ? strideTarget(p,stride,run,human) : {z:0,y:0,pitch:0};
    const ankle = leg.c.p.clone();
    ankle.z += f.z;
    ankle.y += f.y;
    if(natural && leg.sole){
      // Rotate around the rear or front sole contact, not the ankle.
      // The world-space pivot remains stationary during the respective
      // part of stance; during swing the same correction gives clearance.
      f.pitch=footRoll(p);
      const pivot=p<.60 ? (f.pitch<0?leg.sole.heel:leg.sole.toe) :
        leg.sole.heel.clone().lerp(leg.sole.toe,smooth((f.pitch+.035)/.070));
      ankle.add(pivot).sub(pivot.clone().applyQuaternion(Q(f.pitch)));
    }
    if (inSeat) {
      // Tilt the thigh slightly for nonstandard seats. Once the chair is
      // too high for the feet to reach, let the shins hang freely.
      const drop = clamp(leg.a.p.y+shift.y-leg.B-ankle.y,-leg.A*.8,leg.A*.65);
      ankle.z = leg.a.p.z+sqrt(leg.A**2-drop**2);
      ankle.y = Math.max(ankle.y,leg.a.p.y+shift.y-drop-leg.B);
    }
    if (action==='jump') {
      ankle.y += L*.49*flight;
      ankle.z -= L*.17*flight;
      f.pitch = .45*flight;
    }
    if (action!=='sleep') {
      const socket=jointOrigin(leg.a,pose);
      const dx = ankle.x-socket.x-shift.x, dz = ankle.z-socket.z-shift.z;
      const span = (leg.A+leg.B)*(action==='walk' ? (natural?.981:.993) : 1);
      const reachY = sqrt(Math.max(0,span*span-dx*dx-dz*dz));
      const limit = ankle.y-socket.y+reachY;
      if (action==='walk') pelvisLimit = softMin(pelvisLimit,limit,.05*L);
      else shift.y = Math.min(shift.y,limit);
      feet.push({ankle,leg,pitch:f.pitch,socket});
    }
  }
  if (action==='walk') shift.y = softMin(shift.y,pelvisLimit,.05*L);
  if (feet.length) pose.feet=feet;
  for (const {ankle,leg,pitch,socket} of feet) {
    const pole=natural?V(0,0,1).applyQuaternion(Q(0,natural.yaw*.55)):V(0,0,1);
    reach(pose,leg,ankle.clone().sub(socket).sub(shift),pole);
    pose.d[leg.c.name] = Q(pitch);
  }

  for (const {arm,s} of limbs) {
    if (!arm) continue;
    let u = V(.142*s,-1,-.053), v = V(.03*s,-1,.174+.027*breath);
    if (walking) {
      const a = (run?.83:human?.29:.51)*cos(beat-.33)*s;
      const bend = run?1.28:human?.22+.17*(.5-.5*cos(beat-.28)*s):.39;
      const upper = a+(run?.53:human?.035:.12);
      const spread=natural?.115+.023*sin(beat-.2)*s:.15;
      u.set(spread*s,-cos(upper),-sin(upper));
      v.set((natural?-.035:-.10)*s,-cos(upper-bend),-sin(upper-bend));
    } else if(action==='idle'&&human){
      const w=sin(t*.85+style*1.4), e=.5-.5*cos(t*.51+style);
      const bend=[.07,.16,.29,.12,.22,.13][style]||.07;
      u.set(s*(.10+.025*w),-1,-.025+.045*w);
      v.set(-s*.025,-1,bend+.045*w);
      if((style===2&&s===1)||(style===4&&s===-1)){
        u.set(s*.22,-1,.12*e);v.set(-s*.28,-.82,.22+.35*e);
      }
    } else if(action==='pat'&&s<0){
      const e=smooth(t/.65)*(1-smooth((t-1.8)/.75));
      u.lerp(V(-.18,.36,1),e);
      v.lerp(V(.12,-.12+.16*sin(t*7),1),e);
      pose.d[arm.c.name]=Q(.45*e,0,.1*e);
    } else if (action==='wave' && s<0) {
      u.set(-.79,.12,.45);
      v.set(.56*sin(t*8.7),1,.29);
      pose.d.head = Q(0,-.12,.11);
    } else if (action==='clap') {
      const chest = joints.spine?.p || V(0,.55,0);
      const shoulder = arm.a.p.clone().sub(chest).applyQuaternion(pose.d.spine).add(chest);
      const len = arm.A+arm.B;
      const opening = .5-.5*cos(t*12.7);
      const goal = V(chest.x+s*len*(.125+.39*opening),shoulder.y-.09*len,chest.z+.68*len);
      reach(pose,arm,goal.sub(shoulder),V(s*.58,-1,0));
      continue;
    } else if (action==='cheer' || action==='jump') {
      const k = action==='jump'?flight:1;
      u.set(s*(.24+.5*k),-1+2*k,.13);
      v.set(s*.18,-1+2*k,.26);
    } else if (squat || inSeat) {
      u.set(.1*s,-1,squat?.78:.15+.024*breath);
      v.set(-.36*s,squat?-.08:-.54-.02*breath,1);
    } else if (action==='dance') {
      u.set(s,.21+.95*dance*s,.21);
      v.set(.34*s,.45+cos(t*tau)*s,.55);
    } else if (action==='bow') {
      u.set(.14*s,-1,-.46*lean);
      v.set(-.33*s,-1,.137);
    } else if (action==='sleep') {
      u.set(.21*s,-1,0);
      v.set(.04*s,-1,0);
    }
    aim(pose,arm,u,v);
  }
  return pose;
}

// Reconstruct body orientation from a lateral axis and projected vertical.
// A person's left is +X when they face the camera. Infer heading from hips,
// and express limb directions in that frame so turning around is continuous.
function frameRotation(across,up) {
  const front = V().crossVectors(across,up);
  if (front.lengthSq()<1e-10) return Q();
  across.normalize();
  up.crossVectors(front.normalize(),across);
  return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(across,up,front));
}
function inferred(rig,ai,t) {
  const pose = procedural(rig,'idle',t,0);
  const points = ai?.landmarks;
  if (!Array.isArray(points) || points.length!==33 ||
    !points.every(p=>p && [p.x,p.y,p.z].every(Number.isFinite))) return pose;
  delete pose.feet;
  const p = points.map(a=>V(a.x,a.y,a.z));
  const hips = p[23].clone().lerp(p[24],.5);
  const heading = p[23].clone().sub(p[24]);
  heading.y=0;
  if (heading.lengthSq()<1e-6) return pose;
  pose.turn = Q(0,Math.atan2(-heading.z,heading.x));
  const inv = pose.turn.clone().invert();
  for (const v of p) v.sub(hips).applyQuaternion(inv);
  const delta = (i,j) => p[j].clone().sub(p[i]);
  const up = p[11].clone().lerp(p[12],.5);
  pose.d.spine = frameRotation(delta(12,11),up);
  const face = delta(8,7);
  const nose = p[0].clone().sub(p[7].clone().lerp(p[8],.5));
  const faceUp = V().crossVectors(nose,face);
  const faceConfidence=smooth((Math.min(...[0,7,8].map(i=>points[i].visibility??1))-.12)/.28);
  pose.d.head = faceUp.lengthSq()>1e-7 ?
    pose.d.spine.clone().slerp(frameRotation(face,faceUp),faceConfidence) : pose.d.spine;
  let ground = -Infinity;
  for (const {arm,leg,s} of rig.limbs) {
    const j = s===1?0:1;
    for (const [chain,start] of [[arm,11+j],[leg,23+j]]) {
      if (!chain) continue;
      const u = delta(start,start+2), v = delta(start+2,start+4);
      if (Math.min(u.lengthSq(),v.lengthSq()) > .0001 &&
        [start,start+2,start+4].every(i=>(points[i].visibility ?? 1)>.12)) {
        aim(pose,chain,u,v);
        if(chain===arm){
          // The landmark model also estimates the pinky/index bases. Use
          // their midpoint as a reliable approximate palm direction. Keep
          // fingers independent and bound wrist bend (no inferred palm twist).
          const wrist=15+j, pinky=17+j, index=19+j;
          const hand=p[pinky].clone().lerp(p[index],.5).sub(p[wrist]);
          const confidence=smooth((Math.min(...[wrist,pinky,index].map(i=>points[i].visibility??1))-.35)/.35);
          if(hand.length()>.025 && hand.length()<.22 && confidence>0){
            const lower=pose.d[arm.b.name];
            const dir=arm.v.clone().applyQuaternion(lower);
            const bend=new Quaternion().setFromUnitVectors(dir,hand.normalize());
            const angle=Q().angleTo(bend);
            const weight=confidence*Math.min(1,.95/Math.max(angle,1e-6));
            pose.d[arm.c.name]=Q().slerp(bend,weight).multiply(lower);
          }
        }
      }
      if (chain === leg) {
        const ankleY = jointOrigin(leg.a,pose).y +
          leg.A * leg.u.clone().applyQuaternion(pose.d[leg.a.name]).y +
          leg.B * leg.v.clone().applyQuaternion(pose.d[leg.b.name]).y;
        const toes = delta(29+j,31+j);
        const confidence=smooth((Math.min(points[29+j].visibility??1,points[31+j].visibility??1)-.12)/.28);
        const pitch=confidence*clamp(Math.atan2(-toes.y,Math.hypot(toes.z,toes.x)),-.38,.85);
        pose.d[leg.c.name] = Q(pitch);
        // When the rig's sole geometry is known, keep the low end of a
        // rotating shoe above the floor rather than its ankle alone.
        const soleY=leg.sole?Math.min(...Object.values(leg.sole).map(v=>v.clone().applyQuaternion(pose.d[leg.c.name]).y)):-leg.c.p.y;
        ground = Math.max(ground,-(ankleY+soleY));
      }
    }
  }
  const r = ai.root;
  const move = r && [r.x,r.y,r.z].every(Number.isFinite) ? V(r.x,r.y,r.z) : V();
  // Ground the lowest estimated ankle in ordinary poses. Only positive image
  // displacement beyond the noise threshold may lift both feet for a jump.
  if (Number.isFinite(ground)) move.y = ground+clamp(move.y-.045,0,.68);
  pose.shift = move.add(rig.hip).sub(rig.hip.clone().applyQuaternion(pose.turn));
  return pose;
}

function transition(a,b,w,travel=0) {
  const d = {};
  for (const key of Object.keys(b.d)) d[key] = (a.d[key] || Q()).clone().slerp(b.d[key],w);
  for (const key of Object.keys(a.d)) if (!d[key]) d[key] = a.d[key].clone().slerp(Q(),w);
  const pose = {shift:a.shift.clone().lerp(b.shift,w),turn:a.turn.clone().slerp(b.turn,w),d,soleRoll:a.soleRoll||b.soleRoll};
  // Interpolate in contact space for sit/stand and crouch. Slerp alone
  // sinks the foot through the floor as the hip drops.
  if (a.feet && b.feet) {
    pose.feet = b.feet.map(({leg,ankle},i) => {
      // While starting to walk, the source foot stays on the ground in world
      // space. The anchor has already moved forward by "travel" heights.
      const point = a.feet[i].ankle.clone();
      point.z -= travel;
      point.lerp(ankle,w);
      // An interpolated rotation plus an interpolated ankle height is not
      // generally a valid sole contact. Avoid sinking the shoe during stops.
      if(pose.soleRoll&&leg.sole){
        const q=d[leg.c.name]||Q();
        for(const offset of Object.values(leg.sole))point.y=Math.max(point.y,-offset.clone().applyQuaternion(q).y);
      }
      // Lerp of the pelvis may exceed leg reach during the first run step.
      // Lower it once for both feet before solving either chain.
      const socket=jointOrigin(leg.a,pose);
      const dx = point.x-socket.x-pose.shift.x, dz = point.z-socket.z-pose.shift.z;
      const reachY = sqrt(Math.max(0,(leg.A+leg.B)**2-dx*dx-dz*dz));
      pose.shift.y = Math.min(pose.shift.y,point.y-socket.y+reachY);
      return {leg,ankle:point,socket};
    });
    for (const {leg,ankle,socket} of pose.feet) {
      reach(pose,leg,ankle.clone().sub(socket).sub(pose.shift),V(0,0,1));
    }
  }
  return pose;
}

// Limit the layer to procedural poses. During imported dances the file owns
// the eye channels. Models without either eyelids or eyes can still turn.
function expressionLayer(actor,rig) {
  const expressions = actor.vrm?.expressionManager;
  const mesh = actor.mesh || (actor.kind==='demo' ? actor.body.children[0] : null);
  const findMorph = names => names.map(n=>mesh?.morphTargetDictionary?.[n])
    .find(i=>Number.isInteger(i) && i>=0 && i<mesh.morphTargetInfluences?.length);
  const index = findMorph(['まばたき','瞬き','blink','Blink']);
  const smile = findMorph(['笑い','笑顔','にこり','happy','smile']);
  const blinkChannels = expressions?.getExpression?.('blink') ? ['blink'] : ['blinkLeft','blinkRight'];
  function setFace(w,happy) {
    if (expressions) for (const name of blinkChannels) expressions.setValue(name,w);
    expressions?.setValue('happy',happy);
    if (index!==undefined) mesh.morphTargetInfluences[index]=w;
    if (smile!==undefined) mesh.morphTargetInfluences[smile]=happy*(1-w);
  }
  const {head,leftEye,rightEye} = rig.joints;
  let yaw=0, pitch=0, closed=0, clock=0, joy=0;
  return {
    reset() { yaw=pitch=clock=closed=joy=0; setFace(0,0); },
    update(pose,gaze,action,dt,style,expression) {
      clock += dt;
      // Different intervals for each role, including across action changes.
      const phase = (clock+style*1.37)%10.9;
      const t = phase < 4 ? phase-2 : phase < 8 ? phase-5.9 : phase-9.1;
      closed += ((action==='sleep'?1:0)-closed)*(1-Math.exp(-dt*8));
      joy += ((expression==='happy'?.9:0)-joy)*(1-Math.exp(-dt*6));
      // Return exact zeros so idle MMD meshes can skip CPU morph uploads.
      setFace(Math.max(closed<.001 ? 0 : closed,smooth(t/.063)*(1-smooth((t-.094)/.11))),joy<.001 ? 0 : joy);
      if (!head || !pose.d.head) return;
      let y=0, p=0;
      if (gaze && Number.isFinite(gaze.lengthSq()) && action!=='sleep' && action!=='ai') {
        const v=gaze.clone().sub(head.p).sub(pose.shift);
        const angle=Math.atan2(v.x,v.z);
        // Fade behind the actor instead of snapping at the -π / +π seam.
        const weight=smooth((2.6-Math.abs(angle))/.85)*smooth(v.length()/.12);
        y=weight*clamp(angle,-.82,.82);
        p=weight*clamp(-Math.atan2(v.y,Math.hypot(v.x,v.z)),-.48,.48);
      }
      const k=1-Math.exp(-dt*8);
      yaw += (y-yaw)*k;
      pitch += (p-pitch)*k;
      if (Math.abs(yaw)+Math.abs(pitch)<1e-5) return;
      const eyes=leftEye||rightEye;
      const turn=eyes?.77:.85;
      pose.d.head.premultiply(Q(pitch*turn,yaw*turn));
      if (eyes) {
        const eye=pose.d.head.clone().multiply(Q(pitch*.23,yaw*.23));
        if (leftEye) pose.d.leftEye=eye;
        if (rightEye) pose.d.rightEye=eye;
      }
    }
  };
}

export function createDriver(actor) {
  const rig = bind(actor);
  const face = expressionLayer(actor,rig);
  const human = actor.kind!=='demo';
  let last, previous, from, duration, elapsed, previousDistance, origin=0, start, support=0;
  return {
    rig,
    seatHeight:rig.seatHeight,
    legs:rig.limbs.filter(l=>l.leg).length,
    arms:rig.limbs.filter(l=>l.arm).length,
    reset() {
      actor.body.position.set(0,0,0);
      actor.body.quaternion.identity();
      actor.resetPose?.();
      face.reset();
      origin=0;
      previousDistance=undefined;
      support=0;
      last = previous = from = null;
    },
    pose({action='idle',time=0,distance=0,dt=0,ai,seat,style=0,gaze,expression,backrest=0}={}) {
      // MMD grants/physics modify bone state after our raw pose. Do not feed
      // their derived rotations back into the following frame.
      if (actor.mesh) actor.resetPose();
      const moving=action==='walk'||action==='run';
      if (last!==action) {
        duration = action==='sleep' || last==='sleep' ? .92 :
          action==='sit' || last==='sit' ? .6 : action==='jump' ? .09 :
          action==='walk' || action==='run' ? .16 : .28;
        from = previous;
        elapsed = 0;
        start = previousDistance ?? 0;
        if (moving) {
          // Preserve the support side on a walk/run change. Restart from
          // double neutral after stopping, even when travel is cumulative.
          const before = last==='walk'||last==='run';
          const cycles = before ? (start-origin)/strideLength(rig,last==='run',human) : 0;
          origin = start - cycles*strideLength(rig,action==='run',human);
        }
        last = action;
      }
      previousDistance=distance;
      support+=((action==='sit'?clamp(backrest,0,1):0)-support)*(1-Math.exp(-Math.max(0,dt)*6));
      const target = action==='ai' ? inferred(rig,ai,time) : procedural(rig,action,time,distance-origin,seat,style,human,support);
      face.update(target,gaze,action,Math.max(0,dt),style,expression);
      elapsed += Math.max(0,dt);
      if (elapsed>=duration) from=null;
      previous = from ? transition(from,target,smooth(elapsed/duration),moving ? distance-start : 0) : target;
      apply(actor,rig,previous);
    }
  };
}
