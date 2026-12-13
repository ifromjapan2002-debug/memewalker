// Per-frame cross-format retargeting. Native VMD→MMD and VRMA→VRM are left
// to their own loaders. VMD has no bind skeleton or units, so its neutral
// arm angle and pelvis height are estimates; expose this in the diagnostics.
import { Quaternion, Vector3, MathUtils } from 'three';
import { bind, apply, reach } from './motion.js';

const V = (x,y,z) => new Vector3(x,y,z);
const I = () => new Quaternion();
const combine = (a,b) => a.clone().multiply(b);
const JP = {
  master:'全ての親',center:'センター',groove:'グルーブ',waist:'腰',
  hips:'下半身',spine:'上半身',chest:'上半身2',upperChest:'上半身3',neck:'首',head:'頭'
};
for (const [side,jp] of [['left','左'],['right','右']]) {
  for (const [suffix,bone] of Object.entries({
    Shoulder:'肩',UpperArm:'腕',ArmTwist:'腕捩',LowerArm:'ひじ',WristTwist:'手捩',Hand:'手首',
    UpperLeg:'足',LowerLeg:'ひざ',Foot:'足首',IK:'足IK',IKParent:'足IK親'
  })) JP[side+suffix]=jp+bone;
}
const expressions = {
  blink:'まばたき', happy:'笑い', angry:'怒り', sad:'困る', surprised:'びっくり',
  aa:'あ',ih:'い',ou:'う',ee:'え',oh:'お'
};

function checked(track,size) {
  if (!track.validate() || track.getValueSize()!==size || !track.values.every(Number.isFinite) ||
      !track.times.every(Number.isFinite)) throw Error('モーションのトラックが不正です');
  return track.createInterpolant();
}
function validDuration(duration) {
  if (!Number.isFinite(duration) || duration<0) throw Error('再生時間が不正です');
  return {duration};
}
function sampleMap(rotations,positions,time) {
  return {
    q(name) {
      const track=rotations.get(name);
      return track?I().fromArray(track.evaluate(time)).normalize():I();
    },
    v(name) {
      const track=positions.get(name);
      return track?V().fromArray(track.evaluate(time)):V();
    }
  };
}
function upperChain(pose,rig,q) {
  const spine=q('spine'), chest=combine(spine,q('chest'));
  const upper=combine(chest,q('upperChest')), neck=combine(upper,q('neck'));
  pose.d.spine = rig.joints.chest ? spine : rig.joints.upperChest ? chest : upper;
  pose.d.chest=rig.joints.upperChest ? chest : upper;
  pose.d.upperChest=upper;
  pose.d.neck=neck;
  pose.d.head=combine(neck,q('head'));
  return upper;
}

function corrections(rig,fromMMD) {
  // Account for the target's actual rest directions instead of imposing
  // a fixed elbow offset on the imported skeleton.
  const angle=fromMMD ? Math.PI*.21 : 0;
  return rig.limbs.map(({arm,leg,s})=>{
    const armNeutral=V(s*Math.cos(angle),-Math.sin(angle),0);
    const legNeutral=V(0,-1,0);
    const axes=(limb,axis)=>limb && {
      a:I().setFromUnitVectors(limb.u,axis),
      b:I().setFromUnitVectors(limb.v,axis)
    };
    return {side:s>0?'left':'right',arm,leg,armAxes:axes(arm,armNeutral),legAxes:axes(leg,legNeutral)};
  });
}
function fk(pose,chain,q,torso) {
  const {side,arm,leg,armAxes,legAxes}=chain;
  const collar=combine(torso,q(side+'Shoulder'));
  pose.d[side+'Shoulder']=collar;
  if (arm) {
    const upper=combine(collar,q(side+'UpperArm'));
    const twist=combine(upper,q(side+'ArmTwist'));
    const lower=combine(twist,q(side+'LowerArm'));
    const wrist=combine(lower,q(side+'WristTwist'));
    pose.d[arm.a.name]=combine(upper,armAxes.a);
    pose.d[arm.b.name]=combine(lower,armAxes.b);
    pose.d[arm.c.name]=combine(wrist,q(side+'Hand')).multiply(armAxes.b);
  }
  if (leg) {
    const upper=combine(pose.d.hips,q(side+'UpperLeg'));
    const lower=combine(upper,q(side+'LowerLeg'));
    pose.d[leg.a.name]=combine(upper,legAxes.a);
    pose.d[leg.b.name]=combine(lower,legAxes.b);
    pose.d[leg.c.name]=combine(lower,q(side+'Foot'));
  }
}
function vmdTracks(bytes,vmdClip) {
  // Synthetic bone descriptors only supply a neutral position to the VMD
  // parser. Keys, frame times, and Bézier interpolation come from the file.
  const nameMap = new Map(Object.entries(JP).map(([en,jp])=>[jp,en]));
  nameMap.set('すべての親','master').set('左膝','leftLowerLeg').set('右膝','rightLowerLeg');
  nameMap.set('左肘','leftLowerArm').set('右肘','rightLowerArm');
  const bones=Array.from(nameMap.keys(),name=>({name,position:V()}));
  const lookup=Object.create(null);
  Object.values(expressions).forEach((name,i)=>lookup[name]=i);
  const source=vmdClip(bytes,{skeleton:{bones},morphTargetDictionary:lookup},bones);
  const rotations=new Map(), positions=new Map(), faces=new Map();
  for (const t of source.clip.tracks) {
    const match=/^\.bones\[(.+)\]\.(position|quaternion)$/.exec(t.name);
    if (match) {
      const key=nameMap.get(match[1]);
      if (!key) continue;
      if (match[2]==='position') positions.set(key,checked(t,3));
      else rotations.set(key,checked(t,4));
    } else {
      const face=/^\.morphTargetInfluences\[(\d+)\]$/.exec(t.name);
      if (face) faces.set(Object.keys(expressions)[+face[1]],checked(t,1));
    }
  }
  if (!rotations.size) throw Error('転用できる標準 MMD ボーンがありません');
  return {rotations,positions,faces,clip:validDuration(source.clip.duration)};
}

export function vmdToVRM(bytes,actor,vmdClip) {
  const {rotations,positions,faces,clip}=vmdTracks(bytes,vmdClip);
  const rig=bind(actor);
  const chains=corrections(rig,true);
  const unit=MathUtils.clamp(rig.hip.y/10,.025,.085);
  const hasIK=chains.some(c=>c.leg && positions.has(c.side+'IK'));
  return {
    clip,skipIK:true,
    label:'VMD → VRM（推定骨格）'+rotations.size+'骨 '+(hasIK?'足IK':'FK'),
    sample(time,center) {
      const {q,v}=sampleMap(rotations,positions,time);
      const parent=q('master'), core=q('center'), coreTranslation=v('center').multiplyScalar(unit);
      const global=v('master').multiplyScalar(unit);
      const local=coreTranslation.clone().add(v('groove').multiplyScalar(unit).applyQuaternion(core));
      core.multiply(q('groove'));
      local.add(v('waist').multiplyScalar(unit).applyQuaternion(core));
      core.multiply(q('waist'));
      local.add(rig.hip).sub(rig.hip.clone().applyQuaternion(core));
      const shift=local.clone().applyQuaternion(parent).add(global);
      if (center) {
        const remove=positions.has('master')?global:coreTranslation;
        shift.x-=remove.x;
        shift.z-=remove.z;
      }
      const pose={shift,turn:combine(parent,core),d:{hips:q('hips')}};
      const torso=upperChain(pose,rig,q);
      for (const chain of chains) {
        fk(pose,chain,q,torso);
        const {side,leg}=chain;
        if (!leg || !positions.has(side+'IK')) continue;
        // Target is in the root frame, not the rotating center frame. Keep
        // all IK offsets relative to each destination ankle's bind position.
        const basis=q(side+'IKParent'), inv=core.clone().invert();
        const target=v(side+'IK').multiplyScalar(unit);
        target.y+=leg.c.p.y;
        target.applyQuaternion(basis).add(v(side+'IKParent').multiplyScalar(unit));
        target.x+=leg.c.p.x;
        target.z+=leg.c.p.z;
        target.sub(local).applyQuaternion(inv);
        const pivot=rig.joints.hips?.p || rig.hip;
        const joint=leg.a.p.clone().sub(pivot).applyQuaternion(pose.d.hips).add(pivot);
        reach(pose,leg,target.sub(joint),V(0,0,1).applyQuaternion(pose.d.hips));
        pose.d[leg.c.name]=inv.multiply(basis).multiply(q(side+'IK'));
      }
      apply(actor,rig,pose);
      if (actor.vrm.expressionManager) for (const [name,track] of faces) {
        actor.vrm.expressionManager.setValue(name,MathUtils.clamp(track.evaluate(time)[0],0,1));
      }
    }
  };
}

export function vrmaToMMD(animation,actor) {
  const clip=validDuration(animation.duration);
  const rotations=new Map(), positions=new Map(), faces=new Map();
  for (const [key,track] of animation.humanoidTracks.rotation) {
    if (Object.hasOwn(JP,key)) rotations.set(key,checked(track,4));
  }
  const hips=animation.humanoidTracks.translation.get('hips');
  const rest=animation.restHipsPosition;
  if (hips) {
    if (!(rest?.y>.001) || ![rest.x,rest.y,rest.z].every(Number.isFinite))
      throw Error('VRMA の腰の基準位置が不正です');
    positions.set('hips',checked(hips,3));
  }
  for (const [key,track] of animation.expressionTracks?.preset || []) {
    const index=actor.mesh.morphTargetDictionary?.[expressions[key]];
    if (Number.isInteger(index)) faces.set(index,checked(track,1));
  }
  const rig=bind(actor);
  const matched=Array.from(rotations.keys()).filter(k=>rig.joints[k] || k==='hips').length;
  if ((!matched && !hips) || !rig.ordered.length) throw Error('対応する人型ボーンがありません');
  const chains=corrections(rig,false);
  return {
    clip,skipIK:true,label:'VRMA → MMD（人型FK）'+matched+'骨',
    sample(time,center) {
      const {q,v}=sampleMap(rotations,positions,time);
      const turn=q('hips');
      const shift=hips ? v('hips').sub(rest).multiplyScalar(rig.hip.y/rest.y) : V();
      if (center) { shift.x=0; shift.z=0; }
      shift.add(rig.hip).sub(rig.hip.clone().applyQuaternion(turn));
      const pose={shift,turn,d:{hips:I()}};
      const torso=upperChain(pose,rig,q);
      for (const chain of chains) fk(pose,chain,q,torso);
      apply(actor,rig,pose);
      for (const [index,track] of faces)
        actor.mesh.morphTargetInfluences[index]=MathUtils.clamp(track.evaluate(time)[0],0,1);
    }
  };
}
