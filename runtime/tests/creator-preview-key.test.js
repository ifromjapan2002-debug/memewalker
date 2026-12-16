import assert from 'node:assert/strict'
import test from 'node:test'
import {previewGeometryKey} from '../src/creator-state.js'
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
