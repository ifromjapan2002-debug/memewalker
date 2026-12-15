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
