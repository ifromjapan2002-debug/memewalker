import assert from 'node:assert/strict'
import test from 'node:test'
import {defaults,randomStyle,settings} from '../src/creator-parts.js'
import {editSession,library} from '../src/creator-state.js'

test('creator coalesces each drag into one undo, never sharing changes with the preset',()=>{
  const draft=editSession()
  draft.edit({height:165},'height')
  draft.edit({height:172},'height')
  draft.end()
  draft.edit({height:180},'height')
  draft.undo()
  assert.equal(draft.style.height,172)
  draft.undo()
  assert.equal(draft.style.height,158)
  assert.equal(draft.canUndo,false)
  assert.deepEqual(draft.style,defaults)
  const preset=randomStyle(()=>.1)
  draft.edit(preset)
  draft.edit({jacket:1})
  assert.notEqual(draft.style.jacket,preset.jacket)
  draft.load({style:preset})
  assert.equal(draft.canUndo,false)
  assert.deepEqual(draft.style,preset)
})

test('creator validates bounds, colors and choices before using saved data',()=>{
  const parsed=settings({height:999,iris:'#1234',jaw:-150,arms:NaN,heads:5.49,back:-1,fringe:3,brows:Infinity,other:1000})
  assert.deepEqual(parsed,{...defaults,height:210,jaw:-100,heads:5.5})
  for(let i=0;i<100;i++){
    const d=randomStyle()
    assert.deepEqual(settings(d),d)
  }
})

test('library preserves independent clones, reopens parameters only and rolls back failed writes',()=>{
  let data
  const storage={getItem:()=>data,setItem:(k,v)=>{data=v}}
  const open=()=>library(storage)
  const db=open()
  const a=db.save(null,'one',defaults)
  const b=db.save(null,'two',a.style)
  db.save(a.id,a.name,{...a.style,height:170})
  assert.deepEqual(open().records.map(x=>x.style.height),[170,158])
  db.remove(b.id)
  assert.equal(open().records.length,1)
  assert.deepEqual(Object.keys(open().records[0]),['id','name','style'])
  storage.setItem=()=>{throw Error('Quota')}
  assert.throws(()=>db.remove(a.id),/Quota/)
  assert.deepEqual(open().records,db.records)
  data='[{"id":1,"style":{}},{"id":1,"style":{}}]'
  assert.throws(open)
})

test('long hair is append-only and old records keep their original hair choice',()=>{
  for(let back=0;back<4;back++)assert.equal(settings({...defaults,back}).back,back)
  assert.equal(settings({back:4}).back,defaults.back)
  assert.equal(settings({height:170}).back,defaults.back)
})

test('old character records retain the legacy body and proportions',()=>{
  const storage={getItem:()=>JSON.stringify([{id:1,name:'old',style:{height:158,heads:4.8,jacket:2}}]),setItem:()=>{}}
  const old=library(storage).records[0].style
  assert.equal(old.bodyProfile,0);assert.equal(old.heads,4.8);assert.equal(old.jacket,2)
  assert.equal(settings({bodyProfile:1}).bodyProfile,1)
})

test('new adult shape sliders default safely for older records',()=>{
  const old=settings({bodyProfile:2,heads:6.5,shoes:0})
  assert.equal(old.chestFit,100);assert.equal(old.waistFit,100);assert.equal(old.hipFit,100)
  assert.equal(settings({waistFit:0}).waistFit,85)
  assert.equal(settings({shoes:3}).shoes,3)
})

test('independent body and skort are opt-in without migrating old records',()=>{
  assert.equal(settings({bodyProfile:2}).bodyProfile,2)
  assert.equal(settings({bodyProfile:2}).bottom,0)
  assert.equal(settings({bodyProfile:3,bottom:1}).bottom,1)
})

test('authored preset settings survive local save and legacy records do not opt in',()=>{
  const a=settings({assetBase:1,width:62,height:175,hair:'#be925d'})
  let json;const storage={getItem:()=>json,setItem:(k,v)=>{json=v}}
  library(storage).save(null,'authored',a)
  assert.deepEqual(library(storage).records[0].style,a)
  assert.equal(settings({height:170}).assetBase,0)
  assert.equal(randomStyle(()=>.99).assetBase,0)
})
