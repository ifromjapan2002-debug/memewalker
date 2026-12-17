import {draftTitle} from './creator-heroine-outfit.js'
// three-vrm 3.4.2 transforms sphere offsets and tail lengths into world
// space, but compares both radii as raw distances. The authored VRM 0
// rigs use uniform scale. Cache their source values once per actor.
export function authoredSpringScale(vrm) {
  if (vrm?.meta?.metaVersion !== '0' || !['Meme Walker CC0 base edit',draftTitle].includes(vrm.meta.title)) return
  const springs = vrm.springBoneManager
  const radii = []
  function capture(node, target, key) {
    if (target[key] > 0) radii.push({node, target, key, source: target[key]})
  }
  for (const joint of springs.joints) capture(joint.bone, joint.settings, 'hitRadius')
  // The manager returns unique colliders even when several chains share one.
  for (const collider of springs.colliders) capture(collider, collider.shape, 'radius')
  return () => {
    for (const {node, target, key, source} of radii) {
      target[key] = source * node.matrixWorld.getMaxScaleOnAxis()
    }
  }
}
