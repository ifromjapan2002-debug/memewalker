import {authoredSpringScale} from './creator-spring-scale.js'
import * as T from 'three'
import { MMDLoader } from 'three/addons/loaders/MMDLoader.js'
import { createVRMAnimationClip } from '@pixiv/three-vrm-animation'
import { members, extension } from './archive.js'
import { glb, mmd, release } from './model.js'
import { mmdDynamics, vrmSprings } from './dynamics.js'
import {creatorClothFit} from './creator-cloth.js'
import { vmdToVRM, vrmaToMMD } from './retarget.js'

const parentNames = ['全ての親','すべての親','全親','master','root','全身親','全身','センター','center','hips','pelvis']
const key = s => s.normalize('NFKC').toLowerCase().replaceAll(' ', '')

export function vmdClip(bytes, mesh, rest) {
  if (bytes.length < 54 || !new TextDecoder().decode(bytes.slice(0,30)).startsWith('Vocaloid Motion Data 0002'))
    throw Error('VMD 0002 を選択してください')
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const count = view.getUint32(50, true)
  const next = 54 + 111 * count
  if (!count) throw Error('ボーンキーなし（カメラ・表情専用 VMD は対象外）')
  if (count > 180000 || next + 8 > bytes.length) throw Error('VMD のボーンキー数が不正です')
  const expressions = view.getUint32(next,true)
  const camera = next + 4 + 23 * expressions
  if (expressions > 100000 || camera + 4 > bytes.length || view.getUint32(camera,true) > 50000)
    throw Error('VMD の表情・カメラキー数が不正です')
  const loader = new MMDLoader()
  const source = bytes.byteLength === bytes.buffer.byteLength ? bytes.buffer
    : bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength)
  const data = loader._getParser().parseVmd(source, true)
  const dict = new Map()
  const bones = mesh.skeleton.bones.map((b,i) => {
    dict.set(key(b.name),b.name)
    return { name:b.name, position: rest[i].position }
  })
  const animated = new Set()
  data.motions = data.motions.filter(track => {
    const normalized = key(track.boneName)
    const name = dict.get(normalized) || dict.get(normalized.replace(/膝|ひざ|肘|ひじ/g,
      s=>({膝:'ひざ',ひざ:'膝',肘:'ひじ',ひじ:'肘'})[s]))
    if (!name || name in Object.prototype || /[[\]]/.test(name)) return false
    track.boneName = name
    animated.add(name)
    return true
  })
  data.morphs = data.morphs.filter(m => !(m.morphName in Object.prototype))
  data.metadata.motionCount = data.motions.length
  data.metadata.morphCount = data.morphs.length
  if (!data.motions.length) throw Error('VMD とモデルで一致するボーンがありません')
  // The Three builder adds offsets to current bone positions. Always pass a
  // view of bind positions, even when swapping motion during playback.
  const clip = loader.animationBuilder.build(data, {
    skeleton: { bones, getBoneByName: name => bones.find(b => b.name === name) },
    morphTargetDictionary: mesh.morphTargetDictionary
  })
  const parent = parentNames.map(n => dict.get(n)).find(n => animated.has(n))
  const index = bones.findIndex(b => b.name === parent)
  return { clip, index, label: 'VMD 一致 ' + animated.size + '骨' }
}

async function motion(file, model, rest, actor) {
  const files = await members(file)
  const { mesh, vrm, scene } = model
  // Prefer the matching format in a mixed archive. Fall back to retargeting
  // only when the archive has no same-format motion for this actor.
  const formats = mesh ? ['vmd','vrma'] : vrm ? ['vrma','glb','vmd'] : ['glb']
  const format = formats.find(ext => files.some(f => extension(f.name) === ext))
  if (!format) throw Error(mesh || vrm ? 'VMD または VRMA を選択してください' : 'GLB モーションを選択してください')
  const candidates = files.filter(f => extension(f.name) === format)
  if (candidates.length>1) throw Error('複数の振付入りZIPです。1つのZIPを選択し、振付を個別に指定してください')
  if (format === 'vmd') {
    let last
    for (const entry of candidates) {
      try {
        return mesh ? vmdClip(entry.read(), mesh, rest) : vmdToVRM(entry.read(), actor, vmdClip)
      } catch (e) { last = e }
    }
    throw last
  }
  const source = await glb(candidates[0].read(), true)
  try {
    const animation = source.userData.vrmAnimations?.[0]
    if (animation) {
      if (mesh) return vrmaToMMD(animation, actor)
      if (!vrm) throw Error('VRMA の再生には VRM モデルが必要です')
      const clip = createVRMAnimationClip(animation, vrm)
      return { clip, label: 'VRMA ' + clip.tracks.length + 'トラック' }
    }
    if (!vrm && !mesh && source.animations.length) {
      const tracks = source.animations[0].tracks.filter(track => {
        const { nodeName } = T.PropertyBinding.parseTrackName(track.name)
        return !!scene.getObjectByName(nodeName)
      })
      return { clip: new T.AnimationClip('GLB', -1, tracks), label: 'GLB 同名ボーン' }
    }
    throw Error('VRM Animation トラックがありません')
  } finally { release(source.scene) }
}

// Direct absolute sampling prevents drift between actors and allows scrubbing
// without mixing a previous physics pose into the new local transforms.
function sampler(clip, scene) {
  if (!clip?.tracks.length || !Number.isFinite(clip.duration) || clip.duration < 0) throw Error('動作トラックがありません')
  const tracks = clip.tracks.map(track => {
    if (!track.validate() || !track.values.every(Number.isFinite) ||
        !track.times.every(Number.isFinite)) throw Error('モーションの数値が不正です')
    const binding = new T.PropertyBinding(scene, track.name)
    return { binding, interpolant: track.createInterpolant() }
  })
  return time => {
    for (const { binding, interpolant } of tracks) binding.setValue(interpolant.evaluate(time),0)
  }
}

function actorFor(model) {
  const { scene, mesh, vrm, info } = model
  scene.traverse(n => { if (n.isMesh) n.frustumCulled = false })
  const box = new T.Box3().setFromObject(scene, true)
  const height = box.max.y - box.min.y
  if (!(height > 0.0001 && Number.isFinite(height))) throw Error('表示可能なモデルの高さを取得できません')
  const root = new T.Group(), body = new T.Group(), unit = new T.Group()
  const c = box.getCenter(new T.Vector3())
  root.add(body)
  body.add(unit)
  unit.scale.setScalar(1 / height)
  unit.position.set(-c.x / height, -box.min.y / height, -c.z / height)
  unit.add(scene)
  root.updateMatrixWorld(true)

  const targets = mesh ? mesh.skeleton.bones : []
  if (!vrm && !mesh) scene.traverse(n => targets.push(n))
  const rest = targets.map(b => ({ position:b.position.clone(), quaternion:b.quaternion.clone(), scale:b.scale.clone() }))
  const dynamics = mesh && mmdDynamics(mesh, rest)
  const hips = vrm?.humanoid.getNormalizedBoneNode('hips')
  const hipRest = hips?.position.clone()
  const fitCloth=creatorClothFit(scene,vrm)
  let clothReport=null
  const springs = vrm?.springBoneManager
  const updateSprings = springs?.joints.size ? vrmSprings(body, springs, authoredSpringScale(vrm)) : null
  let action, lastTime = 0, lastMode, lastCenter, springOn = false, detached = false
  function resetPose() {
    targets.forEach((b,i) => {
      b.position.copy(rest[i].position)
      b.quaternion.copy(rest[i].quaternion)
      b.scale.copy(rest[i].scale)
    })
    if (mesh) mesh.morphTargetInfluences.fill(0)
    vrm?.humanoid.resetNormalizedPose()
    vrm?.expressionManager?.resetValues()
  }
  function clearMotion() {
    action = null
    body.position.set(0,0,0)
    body.quaternion.identity()
    lastMode = undefined
    resetPose()
    model.process?.()
  }
  return {
    root, body, mesh, vrm, resetPose, clearMotion,
    kind: mesh ? 'mmd' : vrm ? 'vrm' : 'glb',
    get duration() { return action?.clip.duration || 0 },
    get clothFitReport(){return clothReport},
    get report() {
      return [info, action?.label, dynamics?.report, vrm && ('Spring Bone ' + (springs?.joints.size || 0) + ' ' + (springOn ? 'ON' : 'OFF'))]
        .filter(Boolean).join(' / ')
    },
    // Prepare every role before committing any changes to the cast. Do not
    // recreate textures, meshes and physics worlds when only a clip changes.
    async prepareMotion(file) {
      const candidate = await motion(file, model, rest, this)
      const sample = candidate.sample || sampler(candidate.clip, scene)
      if (detached) throw Error('モデルは削除されました')
      return () => {
        clearMotion()
        action = { ...candidate, sample }
      }
    },
    async setMotion(file) {
      const commit = await this.prepareMotion(file)
      commit()
    },
    update(dt, time, center, physics, playingMotion) {
      const dance = !!(playingMotion && action)
      const reset = dance !== lastMode || center !== lastCenter ||
        (dance && (time < lastTime || time - lastTime > 0.25))
      lastMode = dance
      lastTime = time
      lastCenter = center
      if (dance) {
        body.position.set(0,0,0)
        body.quaternion.identity()
        resetPose()
        action.sample(time, center)
        if (center && !action.skipIK) {
          const bone = hips || targets[action.index]
          const base = hipRest || rest[action.index]?.position
          if (bone && base) {
            bone.position.x = base.x
            bone.position.z = base.z
          }
        }
      }
      model.process?.()
      // Retargeted tracks already solve limb angles without MMD IK targets.
      dynamics?.update(dt, physics, dance && !action.skipIK, reset)
      if (vrm) {
        // Split spring simulation from the rest of VRM.update so disabling
        // physics doesn't disable humanoid, gaze or expression updates.
        vrm.springBoneManager = null
        try { vrm.update(dt) } finally { vrm.springBoneManager = springs }
        updateSprings?.(dt,physics,reset)
        springOn = !!(updateSprings && physics)
        clothReport=fitCloth?.(physics)??null
      }
    },
    dispose() {
      if (detached) return
      detached = true
      root.removeFromParent()
      dynamics?.dispose()
      release(scene)
    }
  }
}

export async function loadModel(file) {
  const files = await members(file)
  const entry = files.find(f => ['pmx','pmd','vrm','glb'].includes(extension(f.name)))
  if (!entry) throw Error('PMX / PMD / VRM / GLB または素材 ZIP を選択してください')
  const ext = extension(entry.name)
  let model
  if (ext === 'pmx' || ext === 'pmd') model = await mmd(files, entry)
  else {
    const result = await glb(entry.read(), false)
    const vrm = result.userData.vrm
    if (ext === 'vrm' && !vrm) {
      release(result.scene)
      throw Error('VRM の人型ボーン情報を取得できません')
    }
    model = { scene: result.scene, vrm, info: vrm ? 'VRM ' + vrm.meta.metaVersion : 'GLB' }
  }
  try { return actorFor(model) }
  catch (e) { release(model.scene); throw e }
}
