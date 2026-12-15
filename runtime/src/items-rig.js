import {Vector3, Quaternion, Euler, MathUtils} from 'three'

const V=(...args)=>new Vector3(...args)
const Q=(...args)=>new Quaternion(...args)
const clamp=MathUtils.clamp
const position=bone=>bone.getWorldPosition(V())
const rotation=bone=>bone.getWorldQuaternion(Q())
const canonical=name=>name.normalize('NFKC').toLowerCase().replace(/[\s._:-]/g,'').replace(/^(mixamorig\d*|jbip|bip\d*|armature|def)/,'')
const relative=(node,v)=>node.localToWorld(v)
const dictionary={
  aa:['あ','口開け','aa','jawOpen'],
  happy:['笑い','にこり','にっこり','happy','smile'],
  surprised:['びっくり','驚き','surprised']
}

function landmarks(actor){
  const all=new Map()
  actor.body.traverse(b=>{if(b.isBone)all.set(canonical(b.name),b)})
  const match=(...names)=>names.map(n=>all.get(canonical(n))).find(Boolean)
  const find=(name,...aliases)=>actor.vrm?.humanoid?.getNormalizedBoneNode(name)
    ||actor.driver?.rig?.joints[name]?.b||match(name,...aliases)
  const arms=[]
  for(const [s,side,jp] of [[-1,'right','右'],[1,'left','左']]){
    const a=find(side+'UpperArm',jp+'腕',side+'Arm')
    const b=find(side+'LowerArm',jp+'ひじ',jp+'肘',side+'Forearm')
    const c=find(side+'Hand',jp+'手首',side+'Wrist')
    if(a&&b&&c){
      // VRM normalized finger axes follow the T pose. Avoid assuming the
      // same local axes on arbitrary imported skeletons.
      const fingers=[]
      if(actor.vrm)for(const digit of ['Index','Middle','Ring','Little']){
        for(const [part,bend] of [['Proximal',.45],['Intermediate',.58],['Distal',.27]]){
          const bone=actor.vrm.humanoid.getNormalizedBoneNode(side+digit+part)
          if(bone)fingers.push({bone,bend:-s*bend})
        }
      }
      arms.push({a,b,c,s,fingers})
    }
  }
  return {
    arms,
    head:find('head','頭','頭部','face','skull','head01','headend'),
    chest:find('chest','上半身2','spine1')||find('spine','上半身'),
    mouth:match('mouth','口','muzzle','snout','くちばし','beak','nose','鼻先'),
    jaw:match('jaw','lowerjaw','あご','顎','下顎','chin'),
    tail:match('tail','tail1','tail01','tail001','尻尾','しっぽ','尻尾1','尾','尾1','尾01'),
    wings:[match('leftwing','wingl','wingl01','lwing','左翼','左羽'),match('rightwing','wingr','wingr01','rwing','右翼','右羽')]
  }
}

// Solve each limb in world space using the lengths of its current skeleton,
// including imported arm twists, the current seat pose and AR scaling.
// Commit local rotations only. Never scale bones to satisfy a distant target.
export function reachWrist({a,b,c},target,pole,mix=1){
  const start=position(a), elbow=position(b), wrist=position(c)
  const upper=start.distanceTo(elbow), lower=elbow.distanceTo(wrist)
  const delta=target.clone().sub(start)
  if(Math.min(upper,lower,delta.length())<1e-6||mix<=0)return wrist
  const dir=delta.clone().normalize()
  const d=clamp(delta.length(),Math.abs(upper-lower)+1e-7,upper+lower-1e-7)
  const along=(upper*upper-lower*lower+d*d)/(2*d)
  const side=pole.clone().addScaledVector(dir,-pole.dot(dir))
  if(side.lengthSq()<1e-8)side.crossVectors(dir,Math.abs(dir.x)>.8?V(0,0,1):V(1,0,0))
  const bend=side.normalize().multiplyScalar(Math.sqrt(Math.max(0,upper*upper-along*along)))
  const intermediate=start.clone().addScaledVector(dir,along).add(bend)
  const end=start.clone().addScaledVector(dir,d)
  const qa=a.quaternion.clone(),qb=b.quaternion.clone()
  function steer(node,child,at){
    const origin=position(node)
    const current=position(child).sub(origin).normalize()
    const dest=at.clone().sub(origin).normalize()
    const q=Q().setFromUnitVectors(current,dest).multiply(rotation(node))
    node.quaternion.copy(rotation(node.parent).invert().multiply(q)).normalize()
  }
  steer(a,b,intermediate)
  steer(b,c,end)
  if(mix<1){
    a.quaternion.slerp(qa,1-mix)
    b.quaternion.slerp(qb,1-mix)
  }
  return position(c)
}

export class ItemRig {
  constructor(actor){
    this.actor=actor
    this.bones=landmarks(actor)
    this.changed=[]
    this.facial=[]
    this.weight=0
    this.previousGoal=null
    this.side=-1
  }
  hint(){
    const {arms,head,mouth,jaw,tail,wings}=this.bones
    return [arms.length?'手IK '+arms.length:'手IKなし',mouth||jaw?'口骨':head?'口位置推定':'口位置は仮',tail?'尻尾':'',wings.some(Boolean)?'翼':''].filter(Boolean).join(' / ')
  }
  // Hand back only channels that we still own. A fresh authored pose takes
  // precedence over last frame's item adjustments, including after a pause.
  reset(){
    for(let i=this.changed.length-1;i>=0;i--){
      const [b,prior,last]=this.changed[i]
      if(b.quaternion.equals(last))b.quaternion.copy(prior)
    }
    for(const [get,set,prior,last] of this.facial)if(get()===last)set(prior)
    this.changed.length=this.facial.length=0
  }
  expression(name,value){
    if(value<=0)return
    const manager=this.actor.vrm?.expressionManager
    const mesh=this.actor.mesh||(this.actor.kind==='demo'?this.actor.body.children[0]:null)
    let get,set
    if(manager?.getExpression(name)){
      get=()=>manager.getValue(name)
      set=n=>manager.setValue(name,n)
    }else if(mesh?.morphTargetInfluences){
      const i=dictionary[name].map(n=>mesh.morphTargetDictionary?.[n]).find(Number.isInteger)
      if(i==null)return
      get=()=>mesh.morphTargetInfluences[i]
      set=n=>{mesh.morphTargetInfluences[i]=n}
    }else return
    const prior=get()||0
    set(Math.max(prior,value))
    this.facial.push([get,set,prior,get()])
  }
  twist(b,x,y,z){
    if(!b)return
    const before=b.quaternion.clone()
    b.quaternion.multiply(Q().setFromEuler(new Euler(x,y,z,'YXZ'))).normalize()
    this.changed.push([b,before,b.quaternion.clone()])
  }
  begin(species,action,clock){
    this.reset()
    this.species=species||'human'
    this.active=action==='idle'||action==='sit'
    this.seated=action==='sit'
    this.h=this.actor.root.getWorldScale(V()).y
    this.table=-Infinity
    this.grasp=false
    if(!this.active)return
    const {tail,wings}=this.bones
    if(this.species!=='human'){
      this.twist(tail,0,Math.sin(clock*3.8)*.20,.085*Math.sin(clock*2.3))
      wings.forEach((wing,i)=>this.twist(wing,.035*Math.sin(clock*2.1),0,(i?1:-1)*.10*Math.sin(clock*1.6)))
    }
  }
  face(){
    const {head,mouth,jaw}=this.bones
    if(mouth)return position(mouth)
    const axis=rotation(this.actor.body)
    if(jaw)return position(jaw).add(V(0,.012,.048).applyQuaternion(axis).multiplyScalar(this.h))
    if(!head)return relative(this.actor.body,V(0,this.species==='human'?.89:.635,.19))
    const origin=position(head)
    const demo=this.actor.kind==='demo'
    // Use bind height even while seated. Account for head rotation relative
    // to the imported neutral pose, as well as the actor's world heading.
    const joint=this.actor.driver?.rig?.joints?.head
    const belowTop=1-(joint?.p.y??this.actor.root.worldToLocal(origin.clone()).y)
    const orientation=joint?rotation(head).multiply(joint.parentQ.clone().multiply(joint.rest).invert()):axis
    const z=demo?.122:this.species==='dragon'?.155:this.species==='animal'?.136:clamp(.5*belowTop,.047,.092)
    const y=demo?.068:this.species==='human'?clamp(.08*belowTop,.005,.018):0
    return origin.add(V(0,y,z).applyQuaternion(orientation).multiplyScalar(this.h))
  }
  react({focus,happy=0,bite=0,surprise=0,sip=0,interest=0,t=0}){
    if(!this.active)return
    const {head,jaw,chest,tail,wings}=this.bones
    const {body}=this.actor
    const target=focus.clone().sub(this.face()).applyQuaternion(rotation(body).invert())
    const pitch=clamp(-Math.atan2(target.y,Math.hypot(target.x,target.z)), -.35,.36)
    const yaw=clamp(Math.atan2(target.x,target.z),-.61,.61)
    this.twist(chest,.088*interest-.045*sip,.16*interest*yaw,0)
    this.twist(head,interest*pitch+.14*bite-.26*sip-.08*surprise,interest*yaw,.08*happy)
    this.twist(jaw,.26*bite,0,0)
    if(this.species!=='human'){
      this.twist(tail,0,.22*happy*Math.sin(t*13),0)
      wings.forEach((wing,i)=>this.twist(wing,0,0,(i?1:-1)*(.28*happy+.19*surprise)))
    }
    this.expression('aa',.82*bite+.26*sip)
    this.expression('happy',happy*.64)
    this.expression('surprised',surprise*.52)
  }
  aim(at,s=-1){
    const {arms}=this.bones
    this.side=arms.find(arm=>arm.s===s)?.s||arms[0]?.s||s
    this.grasp=true
    this.previousGoal=at.clone()
  }
  // Position in the actor frame, anchored to the moving shoulder.
  handGoal(side=-1,lift=0,extension=0){
    const {arms,head}=this.bones
    const arm=arms.find(a=>a.s===side)||arms[0]
    if(!arm)return this.face().add(V(0,-.012,.042).applyQuaternion(rotation(this.actor.body)).multiplyScalar(this.h))
    const origin=position(arm.a)
    const rel=V(.018*side,-.095+lift,.19+extension)
    origin.add(rel.applyQuaternion(rotation(this.actor.body)).multiplyScalar(this.h))
    const ceiling=(head?position(head).y:origin.y)+.045*this.h
    origin.y=Math.max(origin.y,Math.min(ceiling,this.table+.08*this.h))
    return origin
  }
  placePalm(dt){
    const h=this.h
    if(!this.active||!this.previousGoal){this.weight=0;return null}
    this.weight=clamp(this.weight+(this.grasp?1:-1)*dt*4.8,0,1)
    if(this.weight<=0&&!this.grasp){this.previousGoal=null;return null}
    const arm=this.bones.arms.find(a=>a.s===this.side)
    if(!arm)return this.previousGoal.clone()
    const direction=rotation(this.actor.body)
    const toward=V(-arm.s*.012,.038,.018).applyQuaternion(direction).multiplyScalar(h)
    const pole=V(arm.s*.52,-1,-.15).applyQuaternion(direction)
    const goal=this.previousGoal.clone().sub(toward)
    const qa=arm.a.quaternion.clone(),qb=arm.b.quaternion.clone()
    const wrist=reachWrist(arm,goal,pole,MathUtils.smoothstep(this.weight,0,1))
    this.changed.push([arm.a,qa,arm.a.quaternion.clone()],[arm.b,qb,arm.b.quaternion.clone()])
    for(const {bone,bend} of arm.fingers)this.twist(bone,0,0,bend*this.weight)
    return wrist.add(toward)
  }
}
