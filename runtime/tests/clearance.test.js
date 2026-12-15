import test from 'node:test'
import assert from 'node:assert/strict'
import {Bone,Group,Vector3} from 'three'
import {createClearance} from '../src/clearance.js'

function fixture(label='Hair',yaw=0){
  const root=new Group(),body=new Group(),tip=new Bone(),pivot=new Bone()
  root.add(body)
  body.add(pivot)
  pivot.add(tip)
  pivot.name=label+'01'
  tip.name=label+'02'
  root.position.set(5,.45,-1)
  body.rotation.y=yaw
  pivot.position.y=.8
  tip.position.set(.1,-.18,0)
  root.updateMatrixWorld(true)
  const wall={kind:'wall',x:Math.cos(yaw)*.14,y:0,z:-Math.sin(yaw)*.14,w:.10,h:1,d:.6,yaw}
  const point=()=>tip.getWorldPosition(new Vector3()).sub(root.position)
  return {root,body,tip,pivot,point,wall}
}

test('wall clearance follows the anchor and yaw, stays bounded and restores spring and matrix',()=>{
  const c=createClearance()
  for(const yaw of [-.48,0,Math.PI/2]){
    const a=fixture('髪',yaw)
    a.pivot.matrixAutoUpdate=false
    const original=a.pivot.quaternion.clone(), matrix=a.pivot.matrix.clone(), before=a.point()
    const base=a.pivot.getWorldPosition(new Vector3()).sub(a.root.position)
    const len=before.distanceTo(base), away=new Vector3(-Math.cos(yaw),0,Math.sin(yaw))
    for(let i=0;i<40;i++){
      c.apply(a,[a.wall],a.root.position,1/60)
      assert.ok(original.angleTo(a.pivot.quaternion)<=.190001)
      assert.ok(Math.abs(a.point().distanceTo(base)-len)<1e-8)
      assert.ok(a.point().sub(before).dot(away)>.001)
      c.restore()
      assert.ok(a.pivot.quaternion.equals(original))
      assert.ok(a.pivot.matrix.equals(matrix))
      assert.ok(a.point().distanceTo(before)<1e-8)
    }
  }
})

test('secondary tips respect floor and furniture while rejecting ambiguous and protected joints',()=>{
  for(const name of ['Wing','尻尾','スカート','Sleeve','lockL','リボン']){
    const a=fixture(name),c=createClearance()
    const floor={kind:'floor',x:0,y:.63,z:0,w:1,h:.02,d:1}
    const before=a.point()
    c.apply(a,[floor],a.root.position,.05)
    assert.ok(a.point().y>before.y,name)
    c.restore()
    assert.ok(a.point().distanceTo(before)<1e-8)
  }
  for(const label of ['Hand','WingIK','HairControl','Unknown','Head','Tail']){
    const a=fixture(label),c=createClearance()
    if(label==='Tail')a.vrm={humanoid:{rawHumanBones:{hips:{node:a.pivot}}}}
    const before=a.point()
    c.apply(a,[a.wall],a.root.position,.05)
    assert.deepEqual(a.point(),before)
  }
})

test('skip branching and stretched rigs, paused clocks, conflicting walls and pose overrides',()=>{
  const a=fixture('Tail'),c=createClearance(),q=a.pivot.quaternion.clone()
  c.apply(a,[a.wall],a.root.position,0)
  assert.ok(a.pivot.quaternion.equals(q))
  const other=new Bone()
  a.pivot.add(other)
  c.apply(a,[a.wall],a.root.position,.1)
  assert.ok(a.pivot.quaternion.equals(q))
  const b=fixture('髪')
  b.body.scale.x=1.02
  c.apply(b,[b.wall],b.root.position,.1)
  assert.ok(b.pivot.quaternion.equals(q))
  b.body.scale.x=1
  c.restore()
  c.apply(b,[b.wall,{...b.wall,x:.045}],b.root.position,.1)
  assert.ok(b.pivot.quaternion.equals(q))
  c.restore()
  c.apply(b,[b.wall],b.root.position,.1)
  assert.ok(!b.pivot.quaternion.equals(q))
  b.pivot.rotation.x=.6
  const replacement=b.pivot.quaternion.clone()
  c.restore()
  assert.ok(b.pivot.quaternion.equals(replacement))
})

test('creator VRM keeps spring simulation transforms after rendering a near-wall strand',async()=>{
  const {loadModel}=await import('../src/assets.js')
  const {createDriver}=await import('../src/motion.js')
  const {avatarFile}=await import('../src/creator-model.js')
  const {defaults}=await import('../src/creator-parts.js')
  const a=await loadModel(avatarFile({...defaults,sides:1}))
  try{
    a.driver=createDriver(a)
    const c=createClearance(),pivot=a.root.getObjectByName('lockL1')
    assert.equal(pivot.matrixAutoUpdate,false)
    for(let i=0;i<5;i++){
      a.driver.pose({action:'idle',time:i/60,dt:1/60})
      a.update(1/60,i/60,true,true,false)
      const point=()=>pivot.children[0].getWorldPosition(new Vector3())
      const p=point(),q=pivot.quaternion.clone()
      const wall={kind:'wall',x:p.x+.02,y:p.y-.02,z:p.z,w:.05,h:.1,d:.1}
      c.apply(a,[wall],a.root.position,1/60)
      assert.ok(point().x<p.x)
      c.restore()
      assert.ok(pivot.quaternion.equals(q))
      assert.ok(point().distanceTo(p)<1e-8)
    }
  }finally{a.dispose()}
})
