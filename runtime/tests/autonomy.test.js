import test from 'node:test'
import assert from 'node:assert/strict'
import {createAutonomy,moveSafely,planPath,seatPlacement} from '../src/autonomy.js'
import {distance,radius} from '../src/autonomy-space.js'

const actor={id:'one',x:0,z:0,height:1.6,yaw:0}
const floor={kind:'floor',x:0,z:0,w:8,d:10,y:0,h:.02}
const wall={kind:'wall',x:0,z:1.5,w:1,d:.04,y:0,h:2}
const seat={kind:'seat',manual:true,x:0,z:-1,w:.84,d:.6,y:.2,h:.24}
const user={x:0,z:3.9,y:1.54}
const moved=(x,z)=>({...actor,x,z})
const close=(x,y,eps=1e-5)=>assert.ok(Math.abs(x-y)<eps,x+' vs '+y)
function scenario(options={}){
  const brain=createAutonomy({seed:4})
  const w={actors:[{...actor,personality:'social'}],mode:'full',tracking:true,trusted:true,
    user,dt:.05,boxes:[floor],...options}
  function tick(){
    const poses=brain.step(w)
    for(const [i,p] of poses.entries())if(p)Object.assign(w.actors[i],{x:p.x,z:p.z,yaw:p.yaw})
    return poses
  }
  return {brain,w,tick,run:n=>Array.from({length:n},()=>tick()[0])}
}

test('swept move stops before a thin rotated wall, never tunnels or discards heading',()=>{
  const r=radius(actor)
  const box={...wall,x:1,z:0,yaw:Math.PI/2}
  const hit=moveSafely(actor,{x:4,z:0,yaw:-1},{boxes:[box]})
  assert.equal(hit.yaw,-1)
  assert.ok(hit.blocked)
  close(hit.x,1-r-.02-.002)
  const diagonal={...box,yaw:Math.PI/4,x:1,z:1}
  const p=moveSafely(actor,moved(2,2),{boxes:[diagonal]})
  close(distance(actor,p),Math.SQRT2-.02-r-.002)
  assert.ok(!moveSafely(actor,moved(0,4),{boxes:[{...wall,y:2}]}).blocked)
  assert.ok(!moveSafely(actor,moved(0,4),{boxes:[{...wall,y:-3}]}).blocked)
})

test('player, goggles safety margin and moving peer radii respect self, allow escape',()=>{
  const to=moved(0,6)
  const normal=moveSafely(actor,to,{user}),split=moveSafely(actor,to,{user,split:true})
  assert.ok(split.blocked&&normal.blocked&&split.z<normal.z)
  const peer={...moved(0,2),id:'two',height:.5}
  const hit=moveSafely(actor,to,{actors:[{...actor},peer]})
  close(hit.z,2-radius(actor)-radius(peer)-.032)
  assert.ok(!moveSafely(actor,moved(0,-1),{user:moved(0,.1)}).blocked)
  assert.ok(moveSafely(actor,to,{user:moved(0,.1)}).blocked)
})

test('floor support checked along swept segments, incl. disconnected, elevated and joined surfaces',()=>{
  const to=moved(0,3)
  const a={...floor,d:3},b={...a,z:3.1}
  assert.ok(moveSafely(actor,to,{boxes:[a,b],requireFloor:true}).blocked)
  assert.ok(moveSafely(actor,to,{boxes:[{...floor,y:.19}],requireFloor:true}).blocked)
  assert.ok(!moveSafely(actor,to,{boxes:[a,{...b,z:2.3}],requireFloor:true}).blocked)
  assert.ok(!moveSafely(actor,to).blocked)
  assert.deepEqual(planPath(actor,to),[])
  assert.deepEqual(planPath(actor,to,{boxes:[a,b]}),[])
})

test('bounded search detours around furniture, validates every edge and reports unreachable spaces',()=>{
  const goal=moved(0,3),boxes=[floor,wall]
  const path=planPath(actor,goal,{boxes})
  assert.ok(path.length>=2)
  let prev=actor
  for(const next of path){
    assert.equal(moveSafely({...actor,...prev},next,{boxes,requireFloor:true}).blocked,false)
    prev=next
  }
  assert.equal(distance(prev,goal),0)
  assert.deepEqual(planPath(actor,goal,{boxes:[floor,{...wall,w:9}]}),[])
})

test('manual, locked, missing tracking, semi, untrusted, no floor and goggles all inhibit translation',()=>{
  for(const opts of [{mode:'manual'},{actors:[{...actor,locked:true}]},{tracking:false},
      {mode:'semi'},{trusted:false},{boxes:[]},{split:true},{user:null}]){
    const sim=scenario(opts)
    const results=sim.run(320)
    assert.ok(results.every(p=>!p||distance(actor,p)===0))
    if(opts.mode==='manual'||opts.actors)assert.ok(results.every(p=>p===null))
  }
})

test('full mode follows at a distance and stops on tracking loss, lock and manual override',()=>{
  const sim=scenario()
  const poses=sim.run(110)
  assert.ok(poses.some(p=>p.action==='walk'))
  const p=poses.at(-1)
  assert.ok(distance(actor,p)>1&&distance(p,user)>radius(actor)+.35)
  sim.w.tracking=false
  assert.ok(sim.run(20).every(q=>distance(q,p)===0&&q.reason==='tracking'))
  sim.w.tracking=true
  sim.w.actors[0].locked=true
  assert.equal(sim.tick()[0],null)
  sim.w.actors[0].locked=false
  assert.equal(sim.tick()[0].action,'idle')
  sim.w.mode='manual'
  assert.equal(sim.tick()[0],null)
})

test('a new obstacle invalidates the next step of a previously safe route',()=>{
  const sim=scenario()
  for(let n=0;n<100;n++)if(sim.tick()[0].action==='walk')break
  const a=sim.w.actors[0]
  const z=a.z+.37
  sim.w.boxes=[floor,{...wall,w:12,z}]
  assert.ok(sim.run(240).every(p=>p.z<=z-.02-radius(actor)))
})

test('autonomy looks at items and peers, varies response by species and respects gesture cooldowns',()=>{
  const item={x:.3,y:1,z:.3,kind:'drink'}
  const sim=scenario({mode:'semi',item,actors:[{...actor,personality:'curious'},
    {...moved(.85,.2),id:'two',species:'dragon',personality:'social'}]})
  const sequence=Array.from({length:800},sim.tick)
  const starts=[]
  for(const [i,[p,q]] of sequence.entries()){
    assert.ok(!['kiss','pat'].includes(p.action)&&!['kiss','pat','cheer','sit','clap'].includes(q.action))
    if(p.reason==='item'){
      assert.equal(p.expression,'happy')
      assert.equal(p.action,'cheer')
      close(p.gaze.y,1)
      if(sequence[i-1]?.[0].reason!=='item')starts.push(i)
    }
  }
  assert.ok(starts.length>=2)
  assert.ok(starts.slice(1).every((k,i)=>k-starts[i]>=159))
  assert.ok(sequence.some(([p,q])=>p.reason==='social'||q.reason==='social'))
  assert.ok(sequence.some(([p,q])=>p.reason!==q.reason))
})

test('manual seating constrains the body, respects the front and offers left/right sofa slots',()=>{
  const sofa={...seat,w:2,yaw:Math.PI/2}
  const place=side=>seatPlacement(actor,sofa,{boxes:[sofa],side})
  close(place(0).seat,.44)
  close(place(0).yaw,sofa.yaw)
  assert.ok(place(1).z<place(0).z&&place(-1).z>place(0).z)
  assert.equal(seatPlacement(actor,{...sofa,manual:false}),null)
  assert.equal(seatPlacement(actor,{...sofa,w:.12}),null)
  assert.equal(seatPlacement(actor,sofa,{user:place(0)}),null)
  assert.equal(seatPlacement(actor,sofa,{actors:[{...place(0),height:1.6,id:'busy'}]}),null)
})

test('calm actors approach confirmed furniture, sit and stand smoothly, never sit on ambiguous seats',()=>{
  const setup={actors:[{...actor,personality:'calm'}],user:{...user,z:1.7}}
  const sim=scenario({...setup,boxes:[floor,seat]})
  const poses=sim.run(400)
  const i=poses.findIndex(p=>p.action==='sit')
  assert.ok(i>0)
  close(poses[i+24].seat,.44)
  close(poses[i+24].z,seatPlacement(actor,seat).z)
  assert.ok(poses.slice(i).some(p=>p.reason==='stand'))
  for(let j=1;j<poses.length;j++)assert.ok(distance(poses[j],poses[j-1])<.075)
  const uncertain=scenario({boxes:[floor,{...seat,manual:false}]})
  assert.ok(uncertain.run(400).every(p=>p.action!=='sit'))
})

test('two actors converge without interpenetration, support per-actor modes and deterministic reset',()=>{
  const sim=scenario({actors:[{...moved(-.45,0),id:'left'},{...moved(.45,0),id:'right'}]})
  for(let i=0;i<420;i++){
    const [a,b]=sim.tick()
    assert.ok(distance(a,b)>=radius(actor)*2+.03)
  }
  sim.w.actors[0].mode='manual'
  assert.equal(sim.tick()[0],null)
  sim.brain.reset()
  const fresh=scenario({actors:sim.w.actors.map(p=>({...p}))})
  assert.deepEqual(sim.tick(),fresh.tick())
})

test('a wall discovered on top of the cast permits a retreat, never a shortcut through it',()=>{
  const start=moved(0,wall.z-.08)
  assert.ok(!moveSafely(start,moved(0,0),{boxes:[wall]}).blocked)
  assert.ok(moveSafely(start,moved(0,2),{boxes:[wall]}).blocked)
  assert.ok(moveSafely(start,moved(.3,start.z),{boxes:[wall]}).blocked)
  assert.deepEqual(planPath(start,moved(0,0),{boxes:[floor,wall]}),[])
})

test('interrupting a seat transition suspends contact until tracking is reliable',()=>{
  const sim=scenario({actors:[{...actor,personality:'calm'}],user:{...user,z:1.7},boxes:[floor,seat]})
  for(let k=0;k<240;k++)if(sim.tick()[0].action==='sit')break
  const seated=sim.run(4).at(-1)
  assert.equal(seated.action,'sit')
  sim.w.trusted=false
  assert.ok(sim.run(100).every(p=>distance(p,seated)===0))
  sim.w.trusted=true
  sim.w.boxes=[floor]
  assert.ok(sim.run(30).every(p=>distance(p,seated)===0))
  sim.w.boxes=[floor,{...seat}]
  close(sim.run(30).at(-1).z,seatPlacement(actor,{...seat},{boxes:[seat]}).z)
})

test('a held cup pauses just the participant while other characters still move and avoid them',()=>{
  const held={...actor,id:'two',x:1.4,paused:true}
  const sim=scenario({actors:[{...actor,personality:'social'},{...held}]})
  const positions=Array.from({length:120},()=>sim.tick())
  assert.ok(positions.every(([p,q])=>distance(q,held)===0&&distance(p,q)>radius(held)+radius(actor)))
  assert.ok(positions.some(([p])=>p.action==='walk'))
})
