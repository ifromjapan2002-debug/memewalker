import test from 'node:test'
import assert from 'node:assert/strict'
import {gestureOf,livePose} from '../src/selfie.js'
test('reaction respects wrist visibility, the two arms and clapping distance',()=>{
  const p=Array.from({length:33},()=>({visibility:1,x:0,y:.2,z:0}))
  p[11].y=p[12].y=.5
  assert.equal(gestureOf(p),null)
  p[15].y=.7
  assert.equal(gestureOf(p),'wave')
  p[16].y=.65
  assert.equal(gestureOf(p),'cheer')
  p[15].visibility=p[16].visibility=.4
  assert.equal(gestureOf(p),null)
  p[15].visibility=p[16].visibility=.9
  p[15].y=p[16].y=.4
  assert.equal(gestureOf(p),'clap')
  p[16].z=.2
  assert.equal(gestureOf(p),null)
})
test('late camera frames are ignored after opt-out',async()=>{
  const live=livePose(assert.fail)
  live.start()
  live.stop()
  await live.push('delayed')
  assert.equal(live.sample('mirror'),null)
})
