import assert from 'node:assert/strict'
import test from 'node:test'
import {previewGeometryKey,editSession,library} from '../src/creator-state.js'
import {settings} from '../src/creator-parts.js'
const features=['width','jaw','eyeSize','eyeSpace','angle','nose','lips','brows','ears']
const key=d=>previewGeometryKey(d,features)
test('authored female baked geometry edits invalidate preview',()=>{
  const d=settings({assetBase:1})
  for(const [k,v] of Object.entries({authoredHair:1,authoredOutfit:1,fringeLength:120,sideLength:120,backLength:120,width:30,height:175,hair:'#abcdef',iris:'#abcdef',jacketColor:'#abcdef',trim:'#abcdef'})){
    assert.notEqual(key(d),key({...d,[k]:v}),k)
  }
  const donor={...d,authoredHair:1}
  assert.equal(key(donor),key({...donor,backLength:120}))
  assert.notEqual(key(donor),key({...donor,authoredOutfit:1}))
})
test('authored male width and height reload, procedural morphs stay live',()=>{
  const d=settings({assetBase:2})
  for(const [k,v] of Object.entries({width:30,height:175,hair:'#abcdef',iris:'#abcdef',jacketColor:'#abcdef',trim:'#abcdef'}))
    assert.notEqual(key(d),key({...d,[k]:v}),k)
  assert.equal(key(d),key({...d,authoredHair:1,backLength:120}))
  const legacy=settings({assetBase:0})
  assert.equal(key(legacy),key({...legacy,width:30,jaw:40,height:175}))
  assert.notEqual(key(legacy),key({...legacy,assetBase:1}))
  assert.notEqual(key(legacy),key({...legacy,back:99}))
})

test('new authored facial, tint and long hair settings invalidate only applicable previews',()=>{
  for(const assetBase of [1,2]){
    const base=settings({assetBase})
    for(const [k,v] of Object.entries({jaw:75,nose:75,lips:-75,authoredSkin:'#ffe0c0',authoredBottomMode:1,authoredBottom:'#c0a080',authoredShoes:'#997755'}))
      assert.notEqual(key(base),key({...base,[k]:v}),k)
    assert.equal(key(base),key({...base,authoredLongLength:115}))
  }
  const long=settings({assetBase:1,authoredHair:1})
  assert.notEqual(key(long),key({...long,authoredLongLength:115}))
  assert.equal(settings({}).authoredLongLength,100)
  assert.equal(settings({}).authoredBottomMode,0)
  assert.equal(settings({}).authoredSkin,'#ffffff')
})

test('male part replacement reloads male previews and preserves old part defaults',()=>{
  const male=settings({assetBase:2}),female=settings({assetBase:1})
  for(const k of ['authoredMaleHair','authoredMaleOutfit']){
    assert.equal(male[k],0)
    assert.notEqual(key(male),key({...male,[k]:1}))
    assert.equal(key(female),key({...female,[k]:1}))
  }
  const old=settings({assetBase:2,authoredHair:1,authoredOutfit:1})
  assert.equal(old.authoredMaleHair,0);assert.equal(old.authoredMaleOutfit,0)
  assert.equal(key(male),key(old))
})

test('authored eye sliders have neutral legacy defaults and only reload authored bases',()=>{
  for(const k of ['authoredEyeWidth','authoredEyeHeight','authoredEyeTilt']){
    assert.equal(settings({})[k],0)
    assert.equal(settings({[k]:1000})[k],100)
    assert.equal(settings({[k]:-1000})[k],-100)
    for(const assetBase of [0,1,2]){
      const a=settings({assetBase}),b=settings({assetBase,[k]:75})
      if(assetBase)assert.notEqual(key(a),key(b),k)
      else assert.equal(key(a),key(b),k)
    }
  }
})

test('authored eye settings persist independently and undo to the previous shape',()=>{
  const session=editSession({assetBase:2})
  session.edit({authoredEyeWidth:60,authoredEyeHeight:-50,authoredEyeTilt:45})
  const data=new Map(),storage={getItem:k=>data.get(k)||null,setItem:(k,v)=>data.set(k,v)}
  library(storage).save(null,'Eye edit',session.style)
  const reopened=library(storage).records[0]
  assert.equal(reopened.style.authoredEyeWidth,60)
  assert.equal(reopened.style.authoredEyeHeight,-50)
  assert.equal(reopened.style.authoredEyeTilt,45)
  session.undo()
  assert.equal(session.style.authoredEyeWidth,0)
  assert.equal(session.style.authoredEyeHeight,0)
  assert.equal(session.style.authoredEyeTilt,0)
  session.load(reopened)
  assert.equal(session.style.authoredEyeTilt,45)
})

test('authored body controls preserve old saves, invalidate authored preview only and persist',()=>{
  const keys=['authoredShoulders','authoredWaist','authoredHipWidth','authoredLegLength']
  for(const k of keys){
    assert.equal(settings({})[k],0)
    assert.equal(settings({[k]:1000})[k],100)
    assert.equal(settings({[k]:-1000})[k],-100)
    for(const assetBase of [0,1,2]){
      const a=settings({assetBase}),b=settings({assetBase,[k]:75})
      if(assetBase)assert.notEqual(key(a),key(b),k)
      else assert.equal(key(a),key(b),k)
    }
  }
  const session=editSession({assetBase:1,height:162})
  session.edit({authoredShoulders:65,authoredWaist:-50,authoredHipWidth:40,authoredLegLength:80})
  const data=new Map(),storage={getItem:k=>data.get(k)||null,setItem:(k,v)=>data.set(k,v)}
  library(storage).save(null,'Body edit',session.style)
  const saved=library(storage).records[0].style
  assert.deepEqual(keys.map(k=>saved[k]),[65,-50,40,80]);assert.equal(saved.height,162)
  session.undo();assert.deepEqual(keys.map(k=>session.style[k]),[0,0,0,0])
})
