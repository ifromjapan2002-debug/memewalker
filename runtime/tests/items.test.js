import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import {createDemo,createDriver} from '../src/motion.js'
import {createItems} from '../src/items.js'
import {ItemRig,reachWrist} from '../src/items-rig.js'

const V=(...args)=>new T.Vector3(...args)
const close=(a,b,tol=1e-6)=>assert.ok(Math.abs(a-b)<tol,`${a} ≠ ${b}`)
function setup(n=1,h=1.62){
  const world=new T.Group(), stage=new T.Group()
  world.position.set(1,.39,-2)
  world.rotation.y=.09
  world.add(stage)
  stage.rotation.y=-.21
  stage.position.set(-.07,-.35,.04)
  const camera=new T.PerspectiveCamera(56,.74,.01,90)
  camera.position.set(1,h+.21,1)
  camera.lookAt(1,h*.45,-2)
  camera.updateMatrixWorld()
  const cast=Array.from({length:n},(_,i)=>{
    const actor=createDemo()
    actor.driver=createDriver(actor)
    actor.root.scale.setScalar(h)
    actor.root.position.x=(i-(n-1)/2)*h*.46
    stage.add(actor.root)
    return actor
  })
  const messages=[]
  const items=createItems(world,s=>messages.push(s))
  const args={cast,camera,height:h,dt:1/60,actions:cast.map(()=>'sit'),floor:stage.position.y}
  let time=0
  function tick(count=1){
    for(let i=0;i<count;i++){
      time+=args.dt
      for(const [k,actor] of cast.entries()){
        actor.driver?.pose({action:args.actions[k],time,dt:args.dt,seat:.28})
      }
      items.update(args)
      cast.forEach(actor=>actor.update?.())
      if(items.focus)assert.ok(items.focus.toArray().every(Number.isFinite))
    }
  }
  tick()
  const screen=point=>{
    const p=point.clone().project(camera)
    return [(1+p.x)/2,(1-p.y)/2]
  }
  return {world,cast,stage,args,items,tick,messages,screen}
}

test('two bone reach is accurate with rotated scaled parents, and clamps an unreachable target',()=>{
  const {cast:[actor]}=setup()
  const chain=new ItemRig(actor).bones.arms[0]
  const {a,b,c}=chain
  const shoulder=a.getWorldPosition(V())
  const upper=shoulder.distanceTo(b.getWorldPosition(V()))
  const lower=b.getWorldPosition(V()).distanceTo(c.getWorldPosition(V()))
  const target=shoulder.clone().add(V(-.03,-.08,.25))
  const result=reachWrist(chain,target,V(0,-1,0))
  close(result.distanceTo(target),0)
  close(shoulder.distanceTo(b.getWorldPosition(V())),upper)
  const far=reachWrist(chain,shoulder.clone().add(V(0,0,99)),V(0,0,1))
  close(shoulder.distanceTo(far),upper+lower)
  close(reachWrist(chain,shoulder,V()).distanceTo(far),0)
})

test('seated offer, hand acceptance, self-feeding and handoff between actors in AR metres',()=>{
  const {world,cast,items,tick,args}=setup(2)
  assert.ok(items.spawn('food'))
  tick()
  assert.equal(items.owner,-1)
  assert.equal(world.children.length,2)
  assert.ok(items.do('offer',0))
  assert.ok(items.busy)
  tick(111)
  assert.equal(items.phase,'ready')
  assert.equal(items.owner,-1)
  assert.ok(items.do('give',0))
  tick(51)
  assert.equal(items.owner,0)
  const mesh=world.getObjectByName('prop-food')
  close(mesh.getWorldPosition(V()).distanceTo(items.focus),0)
  const arm=cast[0].driver.rig.joints.rightHand.b
  assert.ok(arm.getWorldPosition(V()).distanceTo(items.focus)<.055*args.height)
  const old=items.focus.y
  args.table=.42*args.height
  tick(12)
  assert.ok(items.focus.y>old)
  assert.ok(items.do('use',0))
  tick(70)
  const mouth=new ItemRig(cast[0])
  mouth.h=args.height
  mouth.species='human'
  assert.ok(items.focus.distanceTo(mouth.face())<.06*args.height)
  tick(75)
  assert.equal(items.phase,'held')
  assert.ok(items.do('pass',0,1))
  tick(82)
  assert.equal(items.owner,1)
  assert.equal(items.phase,'held')
  assert.ok(items.focus.distanceTo(cast[1].driver.rig.joints.rightHand.b.getWorldPosition(V()))<.07*args.height)
  assert.equal(items.do('pass',1,1),false)
})

test('cheers creates one additional cup, tilts to sip and releases geometry on cancel',()=>{
  const {world,items,tick}=setup()
  items.spawn('drink')
  items.do('cheers')
  tick(65)
  assert.equal(world.children.length,3)
  const mugs=world.children.slice(1)
  assert.ok(mugs.every(m=>m.visible))
  assert.ok(mugs[0].position.distanceTo(mugs[1].position)>.05)
  tick(69)
  assert.equal(world.children.length,2)
  assert.equal(items.owner,0)
  items.do('use')
  tick(68)
  assert.ok(V(0,1,0).applyQuaternion(mugs[0].quaternion).y<.92)
  let released=0
  mugs[0].geometry.addEventListener('dispose',()=>released++)
  mugs[0].material.addEventListener('dispose',()=>released++)
  items.do('clear')
  assert.equal(released,2)
  assert.equal(world.children.length,1)
  assert.equal(items.focus,null)
  assert.equal(items.kind,null)
})

test('a ball returns by tap, and the item can be dragged onto a face but never in split view',()=>{
  const {cast,items,tick,args,screen}=setup()
  items.spawn('ball')
  tick()
  const first=items.focus.clone()
  const pointer=(type,point=items.focus)=>items.pointer(type,...screen(point))
  assert.ok(pointer('down'))
  assert.ok(pointer('up'))
  tick(26)
  const top=items.focus.y
  tick(27)
  assert.ok(top>(first.y+items.focus.y)*.5)
  assert.equal(items.owner,0)
  assert.ok(items.do('throw'))
  tick(55)
  assert.equal(items.owner,-1)
  assert.equal(items.phase,'ready')
  items.spawn('food')
  args.split=true
  tick()
  assert.equal(pointer('down'),false)
  args.split=false
  tick()
  assert.ok(pointer('down'))
  const face=new ItemRig(cast[0])
  face.begin('human','sit',2)
  const target=face.face()
  assert.ok(pointer('move',target))
  tick()
  const projected=screen(items.focus),expected=screen(target)
  close(projected[0],expected[0])
  close(projected[1],expected[1])
  assert.ok(pointer('up',target))
  assert.equal(items.phase,'use')
})

test('no joint or expression overwrite during external animation or tracking loss',()=>{
  const {items,args,tick,cast,world}=setup()
  const mesh={morphTargetDictionary:{あ:0,笑い:1},morphTargetInfluences:[.05,.23]}
  cast[0].mesh=mesh
  items.spawn('food')
  items.do('use')
  tick(60)
  assert.ok(mesh.morphTargetInfluences[0]>.6)
  const prior=items.focus.clone()
  args.valid=false
  tick(180)
  close(prior.distanceTo(items.focus),0)
  assert.equal(world.children[1].visible,false)
  assert.deepEqual(mesh.morphTargetInfluences,[.05,.23])
  args.valid=true
  args.actions=['external']
  const head=cast[0].driver.rig.joints.head.b
  head.rotation.x=.42
  const rotation=head.quaternion.clone()
  items.update(args)
  assert.ok(head.quaternion.equals(rotation))
  assert.equal(world.children[1].visible,false)
  args.actions=['idle']
  tick(100)
  assert.equal(items.phase,'ready')
  args.cast=[]
  items.update(args)
  assert.equal(items.kind,null)
})

test('feeding an unrigged pet or dragon with a snout uses no fabricated humanoid arm',()=>{
  const {items,args,world,tick}=setup()
  const root=new T.Group(),body=new T.Group()
  root.add(body)
  world.add(root)
  const pet={root,body}
  args.cast=[pet]
  args.species=['animal']
  args.actions=['idle']
  tick()
  assert.match(items.hint(pet),/手IKなし/)
  items.spawn('feed')
  items.do('use')
  tick(150)
  assert.equal(items.phase,'ready')
  function bone(name,x,y,z){
    const b=new T.Bone()
    body.add(b)
    b.name=name
    b.position.set(x,y,z)
    return b
  }
  const tail=bone('Tail.001',0,.45,-.12)
  const wing=bone('wing_L',.13,.67,0)
  const mouth=bone('Snout',0,.51,.3)
  args.cast=[{root,body}]
  args.species=['dragon']
  tick()
  items.spawn('feed')
  items.do('use')
  tick(67)
  assert.match(items.hint(args.cast[0]),/口骨.*尻尾.*翼/)
  assert.ok(mouth.getWorldPosition(V()).distanceTo(items.focus)<.065)
  assert.ok(Math.abs(wing.rotation.z)>.001)
  assert.ok(Math.abs(tail.rotation.y)>.001)
  items.clear()
  close(wing.rotation.z,0)
  close(tail.rotation.y,0)
})

test('a user-held prop stays visible during an autonomous greeting but not external playback',()=>{
  const {items,args,world,tick}=setup()
  items.spawn('drink')
  args.actions=['wave']
  tick(2)
  assert.equal(world.children[1].visible,true)
  assert.equal(items.owner,-1)
  assert.ok(items.focus)
  args.blocked=true
  tick(1)
  assert.equal(world.children[1].visible,false)
})
