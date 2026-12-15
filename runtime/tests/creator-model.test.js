import {test} from 'node:test'
import {unzlibSync} from 'fflate'
import assert from 'node:assert/strict'
import {Vector3} from 'three'
import {loadModel} from '../src/assets.js'
import {createDriver} from '../src/motion.js'
import {avatarBytes,avatarFile,features,expressions} from '../src/creator-model.js'
import {connectedWardrobe} from '../src/creator-connected.js'
import {bodyLayers,pleatedSkort,seatedSkortOffset} from '../src/creator-layers.js'
import {rearHair,frontFringe} from '../src/creator-hair.js'
import {shade,mix} from '../src/creator-mesh.js'
import {fittedTorso,adultTorso} from '../src/creator-anatomy.js'
import {bounds,defaults,presets,settings} from '../src/creator-parts.js'
import {vmd,vrma} from './assets-fixtures.js'

// Node has no DOM image decoder. Decode the actual self-contained RGB PNG
// produced by the creator for structural/round-trip tests; Chromium still
// uses the native browser image decoder in creator-preview.yml.
function decodeRGB(bytes){
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength)
  assert.equal(view.getUint32(0),0x89504e47)
  const width=view.getUint32(16),height=view.getUint32(20)
  assert.equal(bytes[24],8);assert.equal(bytes[25],2)
  const chunks=[];let n=0
  for(let i=8;i+12<=bytes.length;){
    const len=view.getUint32(i),type=new TextDecoder().decode(bytes.subarray(i+4,i+8))
    if(type==='IDAT'){chunks.push(bytes.subarray(i+8,i+8+len));n+=len}
    i+=len+12
  }
  const packed=new Uint8Array(n);let at=0
  for(const c of chunks){packed.set(c,at);at+=c.length}
  const raw=unzlibSync(packed),stride=1+width*3
  assert.equal(raw.length,stride*height)
  const data=new Uint8ClampedArray(width*height*4)
  for(let y=0;y<height;y++){
    assert.equal(raw[y*stride],0)
    for(let x=0;x<width;x++){
      const p=y*stride+1+x*3,q=(y*width+x)*4
      data.set(raw.subarray(p,p+3),q);data[q+3]=255
    }
  }
  return {width,height,data,close(){}}
}
globalThis.self??=globalThis
globalThis.createImageBitmap??=async blob=>decodeRGB(new Uint8Array(await blob.arrayBuffer()))

const near=(a,b,tol=1e-5)=>assert.ok(Math.abs(a-b)<tol,a+' vs '+b)
const limit=i=>Object.fromEntries(Object.entries(bounds).map(([key,v])=>[key,v[i]]))

test('VRM export embeds one skin, aligned local buffers and expression targets on the face',()=>{
  const bytes=avatarBytes(defaults), view=new DataView(bytes.buffer)
  const read=i=>view.getUint32(i,true)
  const start=20+read(12)
  const doc=JSON.parse(new TextDecoder().decode(bytes.subarray(20,start)))
  assert.equal(read(8),bytes.length)
  assert.equal(read(start),doc.buffers[0].byteLength)
  assert.equal(start+8+read(start),bytes.length)
  assert.ok(!doc.buffers[0].uri&&!doc.images)
  assert.ok(doc.bufferViews.every(v=>v.byteOffset%4===0&&v.byteOffset+v.byteLength<=read(start)))
  const vrm=doc.extensions.VRMC_vrm
  assert.equal(vrm.specVersion,'1.0')
  assert.equal(doc.skins.length,1)
  const skin=doc.skins[0]
  assert.equal(doc.accessors[skin.inverseBindMatrices].count,skin.joints.length)
  assert.ok(Object.values(vrm.humanoid.humanBones).every(b=>skin.joints.includes(b.node)))
  const surfaces=doc.nodes.filter(n=>n.mesh!=null)
  assert.deepEqual(surfaces.map(n=>n.name),['Wardrobe','Face'])
  assert.ok(surfaces.every(n=>n.skin===0))
  for(const key of expressions){
    const [{node,index,weight}]=vrm.expressions.preset[key].morphTargetBinds
    assert.equal(doc.nodes[node],surfaces[1])
    assert.equal(doc.meshes[surfaces[1].mesh].extras.targetNames[index],key)
    assert.equal(weight,1)
  }
})

test('live facial controls interpolate individual vertices independently of expression weights',async()=>{
  const actor=await loadModel(avatarFile(defaults))
  try{
    const face=actor.root.getObjectByName('Face')
    const ids=face.morphTargetDictionary, weights=face.morphTargetInfluences
    const deltas=face.geometry.morphAttributes.position
    for(const key of features){
      const index=ids[key],delta=deltas[index]
      const v=Math.floor(delta.array.findIndex(n=>Math.abs(n)>1e-4)/3)
      assert.ok(v>=0,key)
      const pos=t=>{weights[index]=t;return face.getVertexPosition(v,new Vector3())}
      const low=pos(-1),high=pos(1)
      assert.ok(low.distanceTo(high)>1e-4,key)
      near(pos(0).distanceTo(low.lerp(high,.5)),0)
    }
    // Ear controls must not move the blush, freckles or eyelashes.
    const ear=deltas[ids.ears]
    for(let i=0;i<ear.count;i++)if(ear.getX(i)!==0)
      assert.ok(Math.abs(face.geometry.attributes.position.getX(i))>.06)
    // Blinking moves the irises back and brings the closed lids forward.
    const blink=deltas[ids.blink]
    assert.ok(blink.array.some((v,i)=>i%3===2&&v>.005))
    assert.ok(blink.array.some((v,i)=>i%3===2&&v<-.01))
  }finally{actor.dispose()}
})

test('extreme proportions, clothing and hair survive re-import, springs, gait and seated playback',async()=>{
  for(const style of [limit(0),limit(1),presets[2][1]]){
    const d=settings(style)
    const actor=await loadModel(avatarFile(d))
    try{
      const driver=createDriver(actor)
      assert.equal(driver.arms,2)
      assert.equal(driver.legs,2)
      assert.ok(actor.vrm.springBoneManager.joints.size>=4)
      const suit=actor.root.getObjectByName('Wardrobe'),face=actor.root.getObjectByName('Face')
      const {skinIndex,skinWeight,position,color}=suit.geometry.attributes
      assert.ok(color.array.every(c=>c>=0&&c<=1))
      near(Math.max(...position.array.filter((v,i)=>i%3===1)),d.height/100,.005)
      for(let i=0;i<skinIndex.count;i++){
        let sum=0
        for(let j=4*i;j<4*i+4;j++){
          const bone=skinIndex.array[j],weight=skinWeight.array[j]
          assert.ok(bone<suit.skeleton.bones.length)
          assert.ok(weight>=0&&weight<=1&&(weight>0||bone===0))
          sum+=weight
        }
        near(sum,1)
      }
      for(const action of ['walk','run','sit','dance']){
        for(let i=0;i<10;i++){
          driver.pose({action,time:i/30,distance:i/30,dt:1/30,expression:'happy'})
          actor.update(1/30,i/30,false,true,false)
        }
        actor.root.updateMatrixWorld(true)
        for(const bone of suit.skeleton.bones)assert.ok(bone.matrixWorld.elements.every(Number.isFinite))
      }
      assert.ok(face.morphTargetInfluences[face.morphTargetDictionary.happy]>.5)
      for(const key of features)near(face.morphTargetInfluences[face.morphTargetDictionary[key]],d[key]/100)
    }finally{actor.dispose()}
  }
})

test('creator avatars accept both VMD and VRMA without losing custom facial morphs',async()=>{
  const d=presets[1][1],actor=await loadModel(avatarFile(d))
  try{
    const motion=vmd()
    for(const i of [54,165])motion.set([0x83,0x5a,0x83,0x93,0x83,0x5e,0x81,0x5b],i) // センター
    for(const [bytes,ext] of [[motion,'vmd'],[vrma(),'vrma']]){
      await actor.setMotion(new File([bytes],'sample.'+ext))
      actor.update(.016,.5,false,true,true)
      assert.equal(actor.duration,1)
      const face=actor.root.getObjectByName('Face')
      near(face.morphTargetInfluences[face.morphTargetDictionary.width],d.width/100)
      if(ext==='vmd')assert.ok(actor.body.position.x>0)
      else assert.ok(actor.vrm.humanoid.getNormalizedBoneNode('hips').position.x>0)
    }
  }finally{actor.dispose()}
})

test('long hair round trips with independent spring chains and a continuous nose morph',async()=>{
  for(const heads of [4,7]){
    const d=settings({...defaults,back:3,heads,nose:80})
    const actor=await loadModel(avatarFile(d))
    try{
      const suit=actor.root.getObjectByName('Wardrobe')
      const face=actor.root.getObjectByName('Face')
      for(let k=0;k<5;k++){
        for(let j=0;j<3;j++)assert.ok(suit.skeleton.bones.some(b=>b.name==='longBack'+k+'_'+j))
      }
      assert.ok(actor.vrm.springBoneManager.joints.size>=10)
      for(const g of [suit.geometry,face.geometry]){
        for(const key of ['position','normal','color','skinWeight'])
          assert.ok(g.attributes[key].array.every(Number.isFinite),key)
        assert.ok(g.index.array.every(i=>i<g.attributes.position.count))
      }
      const delta=face.geometry.morphAttributes.position[face.morphTargetDictionary.nose]
      const pos=face.geometry.attributes.position
      let affected=0
      for(let i=0;i<delta.count;i++)if(delta.getZ(i)>.0001){
        affected++
        assert.ok(pos.getZ(i)>0,'nose must not affect the rear skull')
      }
      assert.ok(affected>20,'nose must deform the continuous facial surface')
      near(face.morphTargetInfluences[face.morphTargetDictionary.nose],.8)
      const driver=createDriver(actor)
      for(const action of ['walk','sit','dance']){
        for(let i=0;i<15;i++){
          driver.pose({action,time:i/30,distance:i/30,dt:1/30,expression:'happy'})
          actor.update(1/30,i/30,false,true,false)
        }
      }
      actor.root.updateMatrixWorld(true)
      assert.ok(suit.skeleton.bones.every(b=>b.matrixWorld.elements.every(Number.isFinite)))
    }finally{actor.dispose()}
  }
})

test('CC0-derived body profile is opt-in and has a complete VRM finger rig',async()=>{
  for(const d of [presets[3][1],settings({...presets[3][1],height:110,heads:4,build:125,legs:112,shoulders:80}),settings({...presets[3][1],height:210,heads:7,build:78,legs:88,shoulders:120})]){
    const actor=await loadModel(avatarFile(d))
    try{
      const suit=actor.root.getObjectByName('Wardrobe'),g=suit.geometry
      for(const side of ['left','right']){
        for(const digit of ['Index','Middle','Ring','Little'])for(const part of ['Proximal','Intermediate','Distal'])
          assert.ok(actor.vrm.humanoid.getNormalizedBoneNode(side+digit+part))
        for(const part of ['Metacarpal','Proximal','Distal'])assert.ok(actor.vrm.humanoid.getNormalizedBoneNode(side+'Thumb'+part))
      }
      assert.ok(g.attributes.position.count<65536)
      for(const attr of ['position','normal','skinWeight'])assert.ok(g.attributes[attr].array.every(Number.isFinite))
      for(let i=0;i<g.attributes.skinWeight.count;i++){
        let total=0
        for(let j=0;j<4;j++){const k=i*4+j;total+=g.attributes.skinWeight.array[k];assert.ok(g.attributes.skinIndex.array[k]<suit.skeleton.bones.length)}
        near(total,1)
      }
      const driver=createDriver(actor)
      for(const action of ['walk','run','sit','dance']){
        for(let i=0;i<20;i++){driver.pose({action,time:i/30,dt:1/30,distance:i/30});actor.update(1/30,i/30,false,true,false)}
        actor.root.updateMatrixWorld(true)
        assert.ok(suit.skeleton.bones.every(b=>b.matrixWorld.elements.every(Number.isFinite)))
      }
      await actor.setMotion(new File([vrma()],'test.vrma'))
      actor.update(.016,.5,false,true,true)
      near(actor.duration,1)
    }finally{actor.dispose()}
  }
})

test('connected garment shares edges at shoulders and crotch without nonmanifold seams',()=>{
  const rows=fittedTorso(.46,.82,1,1,false).slice(1)
  const limbs=[-1,1].map((sign,i)=>({sign,arm:3+i*4,lower:4+i*4,leg:5+i*4,shin:6+i*4,elbow:.25,wrist:.39,x:.05,knee:.26,ankle:.05}))
  const {vertices,triangles}=connectedWardrobe(rows,{hip:0,spine:1,chest:2,limbs},{h:.487,y:.82,a:.1,build:1,width:1},defaults)
  const edges=new Map(),adj=vertices.map(()=>new Set())
  for(const f of triangles)for(let i=0;i<3;i++){
    const a=f[i],b=f[(i+1)%3],key=[Math.min(a,b),Math.max(a,b)].join(':')
    assert.notEqual(a,b);const e=edges.get(key)||[0,0];e[0]++;e[1]+=a<b?1:-1;edges.set(key,e)
    adj[a].add(b);adj[b].add(a)
  }
  const seen=new Set([0]),stack=[0]
  while(stack.length)for(const v of adj[stack.pop()])if(!seen.has(v)){seen.add(v);stack.push(v)}
  assert.equal(seen.size,vertices.length)
  for(const [count,direction] of edges.values()){assert.ok(count<=2);if(count===2)assert.equal(direction,0)}
  assert.equal([...edges.values()].filter(([n])=>n===1).length,32+40+48)
  assert.ok(vertices.every(v=>v.p.every(Number.isFinite)))
})
test('one-piece profile imports and runs walk, sit and dance at extreme proportions',async()=>{
  for(const d of [presets[4][1],settings({...presets[4][1],heads:4,legs:112,shoulders:80,build:125}),settings({...presets[4][1],heads:7,legs:88,shoulders:120,build:78})]){
    const actor=await loadModel(avatarFile(d))
    try{
      const driver=createDriver(actor),suit=actor.root.getObjectByName('Wardrobe')
      assert.equal(driver.legs,2);assert.equal(driver.arms,2)
      for(const attr of ['position','normal','skinWeight'])assert.ok(suit.geometry.attributes[attr].array.every(Number.isFinite))
      for(const action of ['walk','sit','dance']){
        for(let i=0;i<20;i++){driver.pose({action,time:i/30,dt:1/30,distance:i/30});actor.update(1/30,i/30,false,true,false)}
        actor.root.updateMatrixWorld(true)
        const pos=suit.geometry.attributes.position
        for(let i=0;i<pos.count;i+=23)assert.ok(suit.getVertexPosition(i,new Vector3()).toArray().every(Number.isFinite))
      }
    }finally{actor.dispose()}
  }
})

test('tailored one-piece adult exports a finite surface and retains the selected garment',async()=>{
  const d=settings({...presets[4][1],jacket:3})
  assert.equal(d.jacket,3)
  const actor=await loadModel(avatarFile(d))
  try{
    const g=actor.root.getObjectByName('Wardrobe').geometry
    assert.ok(g.attributes.position.array.every(Number.isFinite))
    assert.ok(g.attributes.normal.array.every(Number.isFinite))
  }finally{actor.dispose()}
})

test('adult anatomical sliders alter the intended regions and the collar leaves space for the chin',()=>{
  const d=presets[4][1],size=.46/d.heads,center=1-1.13*size,shoulder=center-1.84*size
  assert.ok(center-size-(shoulder+.032)>.01)
  const rows=(patch)=>adultTorso(.44,shoulder,1,1,false,{...defaults,...patch})
  const width=(r,j)=>Math.max(...r[j].map(p=>Math.abs(p[0])))
  const base=rows({})
  assert.ok(width(rows({hipFit:115}),0)>width(base,0)*1.10)
  assert.ok(width(rows({waistFit:85}),12)<width(base,12)*.91)
  assert.ok(width(rows({chestFit:112}),20)>width(base,20)*1.09)
  for(const r of [base,rows({hipFit:115,waistFit:85,chestFit:112})])
    assert.ok(r.every(row=>row.every(p=>p.every(Number.isFinite))))
})
test('fitted loafers and adult proportions survive VRM reload and seated playback',async()=>{
  const d=settings({...presets[4][1],shoes:3,chestFit:112,waistFit:85,hipFit:115})
  const actor=await loadModel(avatarFile(d))
  try{
    const driver=createDriver(actor),suit=actor.root.getObjectByName('Wardrobe')
    for(const action of ['idle','sit','walk','dance']){
      driver.pose({action,time:.6,distance:.2,dt:.016});actor.update(.016,.6,false,true,false)
      actor.root.updateMatrixWorld(true)
      for(let i=0;i<suit.geometry.attributes.position.count;i+=19)
        assert.ok(suit.getVertexPosition(i,new Vector3()).toArray().every(Number.isFinite))
    }
    assert.equal(d.shoes,3)
  }finally{actor.dispose()}
})

test('tailored projected panels keep the adult surface within the 16-bit vertex budget',()=>{
  const d=settings({...presets[4][1],chestFit:112,waistFit:85,hipFit:115})
  const bytes=avatarBytes(d),size=new DataView(bytes.buffer).getUint32(12,true)
  const gltf=JSON.parse(new TextDecoder().decode(bytes.subarray(20,20+size)))
  for(const m of gltf.meshes)for(const p of m.primitives){
    assert.ok(gltf.accessors[p.attributes.POSITION].count<65536)
  }
})

test('independent heroine surfaces and MToon round trip with face expressions',async()=>{
  const d=presets[5][1],bytes=avatarBytes(d),size=new DataView(bytes.buffer).getUint32(12,true)
  const json=JSON.parse(new TextDecoder().decode(bytes.subarray(20,20+size)))
  assert.ok(json.extensionsUsed.includes('VRMC_materials_mtoon'))
  const names=['Body','Jacket','Bottom','Socks','Skort','Hair','Face','Wardrobe']
  for(const name of names)assert.ok(json.nodes.some(n=>n.name===name))
  for(const name of ['Jacket','Bottom','Socks','Skort']){
    const node=json.nodes.find(n=>n.name===name),p=json.meshes[node.mesh].primitives[0]
    assert.equal(json.materials[p.material].extensions.VRMC_materials_mtoon.specVersion,'1.0')
    assert.equal(p.attributes.COLOR_0,undefined)
  }
  const actor=await loadModel(avatarFile(d))
  try{
    const driver=createDriver(actor)
    assert.equal(driver.arms,2);assert.equal(driver.legs,2)
    for(const name of names)assert.ok(actor.root.getObjectByName(name))
    assert.ok(actor.root.getObjectByName('Jacket').material.isMToonMaterial)
    for(const action of ['idle','sit','dance','walk']){
      for(let i=0;i<20;i++){driver.pose({action,time:i/30,dt:1/30,distance:i/30});actor.update(1/30,i/30,false,true,false)}
      actor.root.updateMatrixWorld(true)
      for(const name of ['Body','Jacket','Bottom','Socks','Skort','Hair']){
        const m=actor.root.getObjectByName(name),g=m.geometry
        assert.ok(g.attributes.position.count>0)
        for(let i=0;i<g.attributes.position.count;i+=17)assert.ok(m.getVertexPosition(i,new Vector3()).toArray().every(Number.isFinite))
      }
    }
    const face=actor.root.getObjectByName('Face')
    assert.ok(face.morphTargetDictionary.blink>=0)
    await actor.setMotion(new File([vrma()],'sample.vrma'))
    actor.update(.016,.5,false,true,true)
    near(actor.duration,1)
  }finally{actor.dispose()}
})
test('skort shell has closed seams and independently weighted shorts',()=>{
  const rows=adultTorso(.46,.82,1,1,false,defaults)
  const h=.487,knee=.26
  const limbs=[-1,1].map((sign,i)=>({sign,arm:3+i*4,lower:4+i*4,leg:5+i*4,shin:6+i*4,elbow:.25,wrist:.39,x:.05,knee,ankle:.05}))
  const style={...defaults,bottom:1},surface=connectedWardrobe(rows,{hip:0,spine:1,chest:2,limbs},{h,y:.82,a:.1,build:1,width:1},style)
  const fit=bodyLayers(surface,h,knee,style),skirt=pleatedSkort(rows,h,0,limbs,style)
  assert.equal(fit.body.triangles.length,surface.triangles.length)
  assert.ok(fit.shorts.triangles.length>0&&fit.socks.triangles.length>0)
  assert.ok(fit.shorts.vertices.every(v=>v.p[1]>=h-.111-1e-7))
  const edges=new Map()
  for(const f of skirt.triangles)for(let i=0;i<3;i++){const a=f[i],b=f[(i+1)%3],key=[Math.min(a,b),Math.max(a,b)].join(':');edges.set(key,(edges.get(key)||0)+1)}
  assert.ok([...edges.values()].every(n=>n===2))
  for(const limb of limbs)assert.ok(skirt.vertices.some(v=>v.bone.some(([id,w])=>id===limb.leg&&w>.5)))
  for(const v of skirt.vertices)near(v.bone.reduce((a,[,w])=>a+w,0),1)
  assert.ok(skirt.vertices.some(v=>v.bone.filter(([,w])=>w>.1).length===3))
})

test('refined heroine retains live face morphs and bounded skirt geometry',async()=>{
  const actor=await loadModel(avatarFile(presets[5][1]))
  try{
    const face=actor.root.getObjectByName('Face')
    for(const key of ['blink','eyeSize','eyeSpace','nose','jaw','aa']){
      const i=face.morphTargetDictionary[key]
      assert.ok(i>=0)
      assert.ok(face.geometry.morphAttributes.position[i].array.some(v=>Math.abs(v)>1e-5))
    }
    const skirt=actor.root.getObjectByName('Skort')
    assert.ok(skirt.geometry.attributes.position.count<5000)
    const driver=createDriver(actor)
    for(const action of ['sit','dance'])for(let i=0;i<40;i++){
      driver.pose({action,time:i/30,dt:1/30,distance:i/30})
      actor.update(1/30,i/30,false,true,false)
      actor.root.updateMatrixWorld(true)
      for(let j=0;j<skirt.geometry.attributes.position.count;j+=89)assert.ok(skirt.getVertexPosition(j,new Vector3()).toArray().every(Number.isFinite))
    }
  }finally{actor.dispose()}
})

test('creator-only skirt correction stays bounded and reduces sampled capsule penetration',async()=>{
  const actor=await loadModel(avatarFile(presets[5][1]))
  try{
    const driver=createDriver(actor),skirt=actor.root.getObjectByName('Skort')
    const base=skirt.geometry.attributes.position.array.slice()
    let corrections=0,before=0,after=0
    for(const action of ['sit','dance','walk'])for(let i=0;i<12;i++){
      driver.pose({action,time:i/20,dt:.05,distance:i/20})
      actor.update(.05,i/20,false,true,false)
      const report=actor.clothFitReport
      assert.ok(report)
      corrections+=report.corrected;before=Math.max(before,report.before);after=Math.max(after,report.after)
      assert.ok(skirt.geometry.attributes.position.array.every(Number.isFinite))
    }
    assert.ok(corrections>0)
    assert.ok(after<=before+1e-5)
    actor.update(.016,1,false,false,false)
    assert.deepEqual(skirt.geometry.attributes.position.array,base)
  }finally{actor.dispose()}
})

test('long hairstyle has one closed connected scalp-to-hem surface',()=>{
  const {vertices,triangles}=rearHair(0,1,'#e6b66c',shade,mix)
  const edges=new Map(),adj=vertices.map(()=>new Set())
  for(const f of triangles)for(let i=0;i<3;i++){
    const a=f[i],b=f[(i+1)%3],key=[Math.min(a,b),Math.max(a,b)].join(':')
    const e=edges.get(key)||[0,0];e[0]++;e[1]+=a<b?1:-1;edges.set(key,e)
    adj[a].add(b);adj[b].add(a)
  }
  for(const [n,d] of edges.values()){assert.equal(n,2);assert.equal(d,0)}
  const seen=new Set([0]),stack=[0]
  while(stack.length)for(const n of adj[stack.pop()])if(!seen.has(n)){seen.add(n);stack.push(n)}
  assert.equal(seen.size,vertices.length)
  assert.ok(vertices.every(v=>v.p.every(Number.isFinite)))
  assert.ok(vertices.length<11000)
})


test('adult fringe is closed, consistently wound and nondegenerate for all presets',()=>{
  const hems=[]
  for(const fringe of [0,1,2]){
    const {vertices,triangles}=frontFringe(0,'#e6b66c',shade,mix,{fringe})
    const edges=new Map(),adj=vertices.map(()=>new Set())
    assert.ok(vertices.length<5000)
    assert.ok(vertices.every(v=>v.p.every(Number.isFinite)&&v.bone===0))
    for(const f of triangles){
      const [a,b,c]=f.map(i=>new Vector3(...vertices[i].p))
      assert.ok(b.sub(a).cross(c.sub(a)).length()>1e-9)
      for(let i=0;i<3;i++){
        const a=f[i],b=f[(i+1)%3],key=[Math.min(a,b),Math.max(a,b)].join(':')
        const e=edges.get(key)||[0,0];e[0]++;e[1]+=a<b?1:-1;edges.set(key,e)
        adj[a].add(b);adj[b].add(a)
      }
    }
    for(const [n,d] of edges.values()){assert.equal(n,2);assert.equal(d,0)}
    const seen=new Set([0]),stack=[0]
    while(stack.length)for(const n of adj[stack.pop()])if(!seen.has(n)){seen.add(n);stack.push(n)}
    assert.equal(seen.size,vertices.length)
    hems.push(vertices[24*85+42].p[1])
  }
  assert.equal(new Set(hems).size,3)
})

test('adult face and hair export embedded RGB textures, UVs and MToon without changing legacy exports',async()=>{
  const bytes=avatarBytes(presets[5][1]),size=new DataView(bytes.buffer).getUint32(12,true)
  const doc=JSON.parse(new TextDecoder().decode(bytes.subarray(20,20+size)))
  assert.equal(doc.images.length,2)
  for(const name of ['Face','Hair']){
    const node=doc.nodes.find(n=>n.name===name),p=doc.meshes[node.mesh].primitives[0],m=doc.materials[p.material]
    assert.equal(p.attributes.COLOR_0,undefined)
    assert.equal(doc.accessors[p.attributes.TEXCOORD_0].count,doc.accessors[p.attributes.POSITION].count)
    const uv=doc.bufferViews[doc.accessors[p.attributes.TEXCOORD_0].bufferView]
    const coords=new Float32Array(bytes.buffer,28+size+uv.byteOffset,uv.byteLength/4)
    assert.ok(coords.every(x=>Number.isFinite(x)&&x>=0&&x<=1))
    const tex=m.pbrMetallicRoughness.baseColorTexture.index
    assert.equal(m.extensions.VRMC_materials_mtoon.shadeMultiplyTexture.index,tex)
    const img=doc.images[doc.textures[tex].source],v=doc.bufferViews[img.bufferView]
    assert.equal(img.mimeType,'image/png');assert.equal(img.uri,undefined)
    const decoded=decodeRGB(bytes.subarray(28+size+v.byteOffset,28+size+v.byteOffset+v.byteLength))
    assert.ok(decoded.width<=2048&&decoded.height<=2048)
    assert.ok(new Set(decoded.data).size>30)
  }
  const actor=await loadModel(avatarFile(presets[5][1]))
  try{
    for(const name of ['Face','Hair']){
      const m=actor.root.getObjectByName(name)
      assert.ok(m.material.isMToonMaterial&&m.material.map)
      assert.ok(m.geometry.attributes.uv)
    }
    assert.ok(actor.root.getObjectByName('Face').morphTargetDictionary.blink>=0)
  }finally{actor.dispose()}
})

test('scalp and fringe provide explicit flow UV coordinates independent of camera projection',()=>{
  const rear=rearHair(0,1,'#e6b66c',shade,mix),front=frontFringe(0,'#e6b66c',shade,mix,{fringe:0})
  for(const hair of [rear,front]){
    assert.ok(hair.vertices.every(v=>v.uv.length===3&&v.uv.every(n=>Number.isFinite(n)&&n>=0&&n<=1)))
    assert.ok(hair.vertices.some(v=>v.uv[2]===0))
    assert.ok(hair.vertices.some(v=>v.uv[2]===1))
  }
  assert.ok(rear.vertices.some(v=>v.p[2]<-.9&&v.uv[1]<.4))
  assert.equal(front.vertices[0].uv[1],1)
  assert.equal(front.vertices[24*85].uv[1],0)
})
test('refined mouth retains a substantial vertical aa morph and all facial controls',async()=>{
  const actor=await loadModel(avatarFile(presets[5][1]))
  try{
    const face=actor.root.getObjectByName('Face'),g=face.geometry
    const aa=g.morphAttributes.position[face.morphTargetDictionary.aa]
    assert.ok(aa.array.every(Number.isFinite))
    assert.ok(aa.array.some((x,i)=>i%3===1&&x>.005))
    assert.ok(aa.array.some((x,i)=>i%3===1&&x<-.005))
    for(const key of [...features,...expressions])assert.ok(face.morphTargetDictionary[key]>=0)
  }finally{actor.dispose()}
})

test('seated skort exports a local corrective morph and activates only on bent forward thighs',async()=>{
  const actor=await loadModel(avatarFile(presets[5][1]))
  try{
    const skirt=actor.root.getObjectByName('Skort'),driver=createDriver(actor)
    const i=skirt.morphTargetDictionary.sitDrape
    assert.ok(i>=0)
    const a=skirt.geometry.morphAttributes.position[i]
    assert.ok(a.array.every(Number.isFinite))
    assert.ok(a.array.some((x,j)=>j%3===1&&x<-.03))
    assert.ok(a.array.some((x,j)=>j%3===1&&x>.03))
    const sample=action=>{
      for(let j=0;j<35;j++){
        driver.pose({action,time:j/30,dt:1/30,distance:j/30})
        actor.update(1/30,j/30,false,true,false)
      }
      return skirt.morphTargetInfluences[i]
    }
    assert.ok(sample('sit')>.55,'seated activation')
    assert.ok(sample('idle')<.05,'standing reset')
    assert.ok(sample('walk')<.15,'walking isolation')
    actor.update(.016,1,false,false,false)
    assert.equal(skirt.morphTargetInfluences[i],0)
  }finally{actor.dispose()}
})

test('seated drape relaxes pleats while keeping the paired fabric walls aligned',()=>{
  const h=.47,a=.2,t=1,s=Math.sin(a),c=Math.cos(a),y=h-.119
  const delta=fold=>seatedSkortOffset([s*(.13+fold),y,.008+c*(.114+fold)],h,a,fold)
  const ridge=delta(.0075),valley=delta(-.0075)
  const radial=(ridge[0]-valley[0])*s+(ridge[2]-valley[2])*c
  near(radial,-.012,1e-5)
  assert.ok(ridge[1]<-.05)
  for(const a of [0,.5,1.5,3.14]){
    const p=[Math.sin(a)*.13,y,.008+Math.cos(a)*.114]
    const inner=[p[0]-.002*Math.sin(a),p[1],p[2]-.002*Math.cos(a)]
    assert.deepEqual(seatedSkortOffset(p,h,a,.0075),seatedSkortOffset(inner,h,a,.0075))
  }
})

import {headBasis,shapeHead,basisRelief} from '../src/creator-head-asset.js'
test('CC0-derived fixed head template has stable topology and nonzero signed shape deltas',()=>{
  const {positions,indices}=headBasis
  assert.ok(positions.length/3>5000&&positions.length/3<10000)
  assert.ok(positions.every(Number.isFinite)&&indices.every(i=>i<positions.length/3))
  const p=[.43,-.53,.74]
  assert.deepEqual(shapeHead(p,0),p)
  // Some artist targets share the same local offsets. Test the surface,
  // not an arbitrary cheek point, and require a meaningful nonzero difference.
  let distinct=0,maxDifference=0
  for(let y=-.9;y<.65;y+=.035)for(let x=0;x<=.9;x+=.025){
    const a=shapeHead([x,y,.8],-100),b=shapeHead([x,y,.8],100)
    const diff=Math.hypot(...a.map((v,i)=>v-b[i]))
    if(diff>1e-5)distinct++
    maxDifference=Math.max(maxDifference,diff)
  }
  assert.ok(distinct>100&&maxDifference>.025)
  assert.ok(Math.abs(basisRelief(.45,-.30))>.00001)
  assert.ok(shapeHead(p,100).every(Number.isFinite))
})
test('new basis preset retains existing face controls and changes its fixed mesh with shape blending',async()=>{
  const d=presets[6][1]
  assert.equal(settings({}).faceBasis,0)
  const a=await loadModel(avatarFile({...d,faceShape:-100})),b=await loadModel(avatarFile({...d,faceShape:100}))
  try{
    const f=a.root.getObjectByName('Face'),g=b.root.getObjectByName('Face')
    assert.equal(f.geometry.attributes.position.count,g.geometry.attributes.position.count)
    assert.deepEqual(f.geometry.index.array,g.geometry.index.array)
    assert.notDeepEqual(f.geometry.attributes.position.array,g.geometry.attributes.position.array)
    for(const key of [...features,...expressions])assert.ok(f.morphTargetDictionary[key]>=0)
  }finally{a.dispose();b.dispose()}
})
test('hair length and volume controls change geometry without changing topology',()=>{
  const a=rearHair(0,1,'#e6b66c',shade,mix,{backLength:70,backVolume:85}),b=rearHair(0,1,'#e6b66c',shade,mix,{backLength:130,backVolume:120})
  assert.deepEqual(a.triangles,b.triangles)
  assert.ok(Math.min(...a.vertices.map(v=>v.p[1]))>Math.min(...b.vertices.map(v=>v.p[1])))
  assert.ok(Math.max(...a.vertices.map(v=>Math.abs(v.p[0])))<Math.max(...b.vertices.map(v=>Math.abs(v.p[0]))))
  const s=frontFringe(0,'#e6b66c',shade,mix,{fringe:0,fringeLength:80}),l=frontFringe(0,'#e6b66c',shade,mix,{fringe:0,fringeLength:120})
  assert.deepEqual(s.triangles,l.triangles)
  assert.ok(s.vertices[24*85+42].p[1]>l.vertices[24*85+42].p[1])
})
