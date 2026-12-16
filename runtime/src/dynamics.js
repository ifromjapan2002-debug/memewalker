import * as T from 'three'
import { MMDPhysics } from 'three/addons/animation/MMDPhysics.js'
import { MMDAnimationHelper } from 'three/addons/animation/MMDAnimationHelper.js'
import { ensureAmmo } from './ammo.js'

// A moving AR anchor, a resize, or a relocalization must not be mistaken
// for the velocity of the hair/cloth tips. Use the normalized body frame
// so the discontinuity threshold is the same fraction of every actor.
export function vrmSprings(body, springs, syncRadii) {
  const previous = new T.Vector3(), orientation = new T.Quaternion()
  const point = new T.Vector3(), rotation = new T.Quaternion(), scale = new T.Vector3()
  let height = 0, active = false
  return (dt, enabled, reset) => {
    if (!enabled && !active) return
    body.updateWorldMatrix(true, false)
    body.matrixWorld.decompose(point, rotation, scale)
    if (reset || enabled !== active || dt > .12 || Math.abs(scale.y-height) > 1e-6 ||
        point.distanceToSquared(previous) > (.25*height)**2 || orientation.angleTo(rotation) > .6) {
      body.updateMatrixWorld(true)
      syncRadii?.()
      springs.reset()
    }
    if (enabled && dt > 0) {
      const delta = Math.min(dt, .05), steps = Math.ceil(delta*60)
      for (let i = 0; i < steps; i++) springs.update(delta / steps)
    }
    previous.copy(point)
    orientation.copy(rotation)
    height = scale.y
    active = enabled
  }
}

// Three's MMDPhysics r169 does not expose dispose(). Track the actual C++
// allocations (including pooled temporaries) for this world only. Do not
// destroy borrowed pointers from accessor calls.
function ownedWorld(mesh, data) {
  const ammo = globalThis.Ammo
  const allocated = []
  const scoped = new Proxy(ammo, {
    get(target, key) {
      const value = target[key]
      if (typeof value !== 'function' || !String(key).startsWith('bt')) return value
      return new Proxy(value, {
        construct(constructor, args) {
          const object = Reflect.construct(constructor, args)
          allocated.push(object)
          return object
        }
      })
    }
  })
  function withOwner(fn) {
    // Synchronous only. Restore before the next actor or browser task runs.
    globalThis.Ammo = scoped
    try { return fn() } finally { globalThis.Ammo = ammo }
  }
  function dispose() {
    while (allocated.length) ammo.destroy(allocated.pop())
  }
  try {
    const physics = withOwner(() => new MMDPhysics(mesh, data.rigidBodies, data.constraints,
      { unitStep: 1 / 65, maxStepNum: 1 }))
    const zero = withOwner(() => new globalThis.Ammo.btVector3(0, 0, 0))
    return {
      physics, withOwner,
      reset() {
        physics.reset()
        for (const { body } of physics.bodies) {
          body.setLinearVelocity(zero)
          body.setAngularVelocity(zero)
          body.clearForces?.()
        }
      },
      dispose() {
        for (const joint of physics.constraints) physics.world.removeConstraint(joint.constraint)
        for (const rigid of physics.bodies) physics.world.removeRigidBody(rigid.body)
        dispose()
      }
    }
  } catch (error) { dispose(); throw error }
}

export function mmdDynamics(mesh, rest) {
  const data = mesh.geometry.userData.MMD
  const helper = new MMDAnimationHelper({ sync: false, pmxAnimation: true })
  helper.add(mesh, { physics: false })
  const { ikSolver, grantSolver } = helper.objects.get(mesh)
  // Compile dependencies once. Three r169's PMX helper skips local and
  // positional grants. A second pass for those would leave a sleeve driven
  // by a mixed chain one operation behind its parent, including during IK.
  const ordered = [], visited = new Set()
  function visit(b) {
    if (visited.has(b) || !(b.grant || b.ik)) return
    visited.add(b)
    if (b.grant) visit(data.bones[b.grant.parentIndex])
    ordered.push(b)
  }
  if (data.format === 'pmx') helper._sortBoneDataArray(data.bones.slice()).forEach(visit)
  const delta = new T.Vector3(), rotation = new T.Quaternion(), source = new T.Quaternion()
  const bones = mesh.skeleton.bones
  function solve(ik) {
    if (data.format === 'pmx') {
      for (const b of ordered) {
        const g = b.grant
        if (g) applyGrant(g)
        if (ik && b.ik) {
          mesh.updateWorldMatrix(true, true)
          ikSolver.updateOne(b.ik)
        }
      }
    } else if (ik && data.iks.length) {
      mesh.updateWorldMatrix(true, true)
      ikSolver.update()
    }
  }
  function applyGrant(g) {
    const dest = bones[g.index], src = bones[g.parentIndex], origin = rest[g.parentIndex]
    if (g.affectPosition) {
      delta.copy(src.position).sub(origin.position)
      if (!g.isLocal) {
        delta.applyQuaternion(src.parent.getWorldQuaternion(rotation))
          .applyQuaternion(dest.parent.getWorldQuaternion(rotation).invert())
      }
      dest.position.addScaledVector(delta, g.ratio)
    }
    if (g.affectRotation) {
      const q = g.isLocal ? source.copy(origin.quaternion).invert().multiply(src.quaternion) : src.quaternion
      grantSolver.addGrantRotation(dest, q, g.ratio)
      dest.quaternion.normalize()
    }
  }

  let world, loading = false, error = '', disposed = false, active = false
  const bodies = data.rigidBodies
  if (!bodies.some(b => b.type && b.boneIndex >= 0)) error = '動的剛体なし'
  else if (bodies.length > 450 || data.constraints.length > 800) error = '剛体・ジョイント数が上限超過'
  else if (bodies.some(b => b.shapeType > 2 || b.type > 2 || b.groupIndex > 15 ||
    ![b.width,b.depth,b.height,b.weight,...b.position,...b.rotation].every(Number.isFinite) ||
    b.weight < 0 || b.width <= 0)) error = '剛体パラメータ異常'
  function prepare() {
    loading = true
    ensureAmmo().then(() => {
      if (disposed) return
      // Build the joint frames using the bind pose, never an in-flight pose.
      const before = bones.map(b => [b.position.clone(), b.quaternion.clone()])
      const parent = mesh.parent
      try {
        bones.forEach((b, i) => {
          b.position.copy(rest[i].position)
          b.quaternion.copy(rest[i].quaternion)
        })
        world = ownedWorld(mesh, data)
      } finally {
        mesh.parent = parent
        bones.forEach((b, i) => {
          b.position.copy(before[i][0])
          b.quaternion.copy(before[i][1])
        })
        mesh.updateMatrixWorld(true)
      }
    }).catch(e => { error = '初期化失敗 ' + e.message })
  }
  let steps = 0, ms = 0, debt = 0, scale = 0
  const position = new T.Vector3(), origin = new T.Vector3(), size = new T.Vector3()
  const orientation = new T.Quaternion(), lastRotation = new T.Quaternion(), lastPosition = new T.Vector3()
  const localPosition = new T.Vector3(), localRotation = new T.Quaternion(), localScale = new T.Vector3()
  function advance(dt, reset) {
    const start = performance.now()
    mesh.updateWorldMatrix(true, false)
    mesh.matrixWorld.decompose(position, orientation, size)
    if (reset || !active || dt > 0.12 || Math.abs(size.y - scale) > 1e-6 ||
       position.distanceTo(lastPosition) > scale * 4 || orientation.angleTo(lastRotation) > 0.6) {
      reset = true
      origin.copy(position)
      scale = size.y
      debt = 0
    }
    lastPosition.copy(position)
    lastRotation.copy(orientation)
    // Simulate in authoring units relative to a nearby origin. This retains
    // inertia when walking or turning without scaling collider geometry.
    const parent = mesh.parent
    localPosition.copy(mesh.position)
    localRotation.copy(mesh.quaternion)
    localScale.copy(mesh.scale)
    try {
      mesh.parent = null
      mesh.position.copy(position).sub(origin).divideScalar(scale)
      mesh.quaternion.copy(orientation)
      mesh.scale.setScalar(1)
      mesh.updateMatrixWorld(true)
      world.withOwner(() => {
        if (reset) world.reset()
        const physics = world.physics
        const step = physics.unitStep
        debt = Math.min(debt + dt, 3 * step)
        if (debt < step) physics._updateBones()
        while (debt >= step) {
          physics.update(step)
          debt -= step
          steps++
        }
      })
      for (const { bone } of world.physics.bodies) {
        if (bone && !Number.isFinite(bone.position.lengthSq() + bone.quaternion.lengthSq())) throw Error('数値異常')
      }
    } finally {
      mesh.parent = parent
      mesh.position.copy(localPosition)
      mesh.quaternion.copy(localRotation)
      mesh.scale.copy(localScale)
      mesh.updateMatrixWorld(true)
    }
    ms = performance.now() - start
  }
  return {
    get report() {
      return error || (active ? '物理 ' + steps + '回 ' + ms.toFixed(1) + 'ms' :
        loading && !world ? '物理準備中' : '物理OFF')
    },
    update(dt, enabled, ik, reset) {
      if (enabled && !loading && !error) prepare()
      const on = !!(enabled && world && !error)
      if (on !== active) helper.enable('physics', on)
      solve(ik)
      if (on) {
        try { advance(dt, reset) }
        catch (e) {
          error = '物理停止 ' + e.message
          bones.forEach((b, i) => {
            b.position.copy(rest[i].position)
            b.quaternion.copy(rest[i].quaternion)
          })
        }
      }
      active = on
    },
    dispose() {
      disposed = true
      helper.remove(mesh)
      world?.dispose()
    }
  }
}
