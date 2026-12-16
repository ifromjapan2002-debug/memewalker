import test from 'node:test'
import assert from 'node:assert/strict'
import {authoredSpringScale} from '../src/creator-spring-scale.js'

test('authored collisions follow normalization and repeated AR resizes without drift', () => {
  let scale = 1 / 1.62
  const matrixWorld = {getMaxScaleOnAxis: () => scale}
  const joint = {bone: {matrixWorld}, settings: {hitRadius: .006, stiffness: 1}}
  const shape = {radius: .081, offset: {y: -.1}}
  const sync = authoredSpringScale({
    meta: {metaVersion: '0', title: 'Meme Walker CC0 base edit'},
    springBoneManager: {joints: new Set([joint]), colliders: [{matrixWorld, shape}]}
  })
  sync()
  assert.ok(Math.abs(shape.radius - .05) < 1e-10)
  for (scale of [.25, .25, 2, 1]) {
    sync()
    assert.deepEqual(joint.settings, {hitRadius: .006 * scale, stiffness: 1})
    assert.deepEqual(shape, {radius: .081 * scale, offset: {y: -.1}})
  }
})

test('external VRM and generated VRM 1 rigs keep their existing simulation', () => {
  for (const meta of [{metaVersion:'0', title:'Other'}, {metaVersion:'1', title:'Meme Walker CC0 base edit'}]) {
    assert.equal(authoredSpringScale({meta}), undefined)
  }
})
