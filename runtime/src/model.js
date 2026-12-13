import { readPmd } from './pmd.js'
import { installSkinning } from './skinning.js'
import * as T from 'three'
import { MMDLoader } from 'three/addons/loaders/MMDLoader.js'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { VRMLoaderPlugin, VRMUtils } from '@pixiv/three-vrm'
import { VRMAnimationLoaderPlugin } from '@pixiv/three-vrm-animation'
import { MB, extension, textureFor } from './archive.js'
import { readPmx, validateRig } from './pmx.js'

function imageInfo(bytes, suffix) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const magic = v.getUint16(0)
  if (magic === 0x8950) return ['png', v.getUint32(16), v.getUint32(20)]
  if (magic === 0x424d) return ['bmp', v.getUint32(18,true), Math.abs(v.getInt32(22,true))]
  if (suffix === 'tga') return ['tga', v.getUint16(12,true), v.getUint16(14,true)]
  if (magic === 0xffd8) {
    for (let p = 2; p + 9 < bytes.length && bytes[p] === 255;) {
      if ([192,193,194,195].includes(bytes[p+1])) return ['jpeg', v.getUint16(p+7), v.getUint16(p+5)]
      p += v.getUint16(p+2) + 2
    }
  }
  if (magic === 0x5249 && v.getUint32(8) === 0x57454250) {
    switch (v.getUint32(12)) {
      case 0x56503858: return ['webp', 1 + (v.getUint32(24,true) & 0xffffff), 1 + (v.getUint32(27,true) & 0xffffff)]
      case 0x5650384c: return ['webp', 1 + (v.getUint16(21,true) & 16383), 1 + ((v.getUint32(21,true) >>> 14) & 16383)]
      case 0x56503820: return ['webp', v.getUint16(26,true) & 16383, v.getUint16(28,true) & 16383]
    }
  }
  throw Error('未対応のテクスチャです')
}

function imageBudget() {
  let pixels = 0
  return (bytes, suffix) => {
    const [format,w,h] = imageInfo(bytes, suffix)
    pixels += w * h
    if (!w || !h || w > 8192 || h > 8192 || pixels > 48 * MB) throw Error('テクスチャの総画素数が多すぎます')
    return format
  }
}

// The binary container must be self-contained. No network/file URLs supplied
// by the asset are passed to the WebView or Three's loaders.
export async function glb(bytes, motion) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const u32 = i => view.getUint32(i, true)
  if (bytes.length < 20 || u32(0) !== 0x46546c67 || u32(4) !== 2 || u32(8) !== bytes.length ||
      u32(16) !== 0x4e4f534a || u32(12) > 10 * MB) throw Error('GLB 2.0 コンテナが不正です')
  const end = 20 + u32(12)
  const json = JSON.parse(new TextDecoder().decode(bytes.subarray(20,end)))
  if ((json.nodes?.length || 0) > 10000 || (json.images?.length || 0) > 512 ||
      (json.accessors || []).reduce((n,a) => n+a.count,0) > 10000000) throw Error('GLB のデータ数が多すぎます')
  if ([...(json.buffers || []), ...(json.images || [])].some(item => item.uri !== undefined))
    throw Error('外部 URI は使えません。画像を内蔵した GLB を選択してください')
  const check = imageBudget()
  for (const image of json.images || []) {
    const record = json.bufferViews[image.bufferView]
    const offset = end + 8 + (record.byteOffset || 0)
    check(bytes.subarray(offset, offset + record.byteLength))
  }
  const manager = new T.LoadingManager().setURLModifier(url => {
    if (!url.startsWith('blob:')) throw Error('外部ファイル参照は無効です')
    return url
  })
  const loader = new GLTFLoader(manager)
  if (motion) loader.register(p => new VRMAnimationLoaderPlugin(p))
  else loader.register(p => new VRMLoaderPlugin(p))
  const result = await loader.parseAsync(bytes.buffer, '')
  if (result.userData.vrm) VRMUtils.rotateVRM0(result.userData.vrm)
  return result
}

export function release(scene) {
  const resources = new Set()
  scene.traverse(node => {
    if (node.geometry) resources.add(node.geometry)
    if (node.skeleton) resources.add(node.skeleton)
    for (const material of [].concat(node.material || [])) {
      resources.add(material)
      for (const entry of [...Object.values(material), ...Object.values(material.uniforms || {}).map(u => u.value)]) {
        if (entry?.isTexture) resources.add(entry)
      }
    }
  })
  for (const r of resources) {
    if (r.isTexture) r.image?.close?.()
    r.dispose()
  }
}

const blank = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII='

function textures(files, entry) {
  const manager = new T.LoadingManager()
  const cache = new Map(), missing = new Set(), check = imageBudget()
  const paths = new Map()
  manager.setURLModifier(path => {
    if (path.startsWith('data:image/png;base64,')) return path // bundled toon strips
    const name = path.slice(2) // prefix ./
    const image = textureFor(files, entry, name)
    if (!image) { missing.add(name); return blank }
    if (!cache.has(image)) {
      const bytes = image.read()
      const format = check(bytes, extension(image.name))
      const url = URL.createObjectURL(new Blob([bytes], { type: 'image/' + format }))
      cache.set(image, url)
      paths.set(url, name)
    }
    return cache.get(image)
  })
  manager.onError = url => missing.add(paths.get(url) || '画像')
  let done
  const loaded = new Promise(resolve => { done = resolve })
  manager.onLoad = done
  manager.itemStart('model')
  return {
    manager, missing,
    async wait() {
      let timer
      manager.itemEnd('model')
      try {
        await Promise.race([loaded, new Promise((_, reject) => {
          timer = setTimeout(() => reject(Error('テクスチャの読み込みがタイムアウトしました')), 20000)
        })])
      } finally { clearTimeout(timer) }
    },
    free() { for (const url of cache.values()) URL.revokeObjectURL(url) }
  }
}

// Inspect each shared texture once with bounded scratch space. r169's default
// transparently clones a full image for every material that references it.
function applyAlpha(materials) {
  const seen=new Map()
  const canvas=document.createElement('canvas')
  const ctx=canvas.getContext('2d',{willReadFrequently:true})
  for(const mat of materials) {
    const image=mat.map?.image
    if(mat.transparent||!image?.width)continue
    if(!seen.has(image)){
      let pixels=image.data
      if(!pixels){
        canvas.width=Math.min(256,image.width)
        canvas.height=Math.min(256,image.height)
        ctx.imageSmoothingEnabled=false
        ctx.drawImage(image,0,0,canvas.width,canvas.height)
        pixels=ctx.getImageData(0,0,canvas.width,canvas.height).data
      }
      let blend=false
      for(let i=3;i<pixels.length;i+=4){
        if(pixels[i]>5&&pixels[i]<253){blend=true;break}
      }
      seen.set(image,blend)
    }
    if(seen.get(image))mat.transparent=true
  }
}

export async function mmd(files, entry) {
  const bytes = entry.read(), ext = extension(entry.name)
  if (bytes.length > 40 * MB) throw Error('PMX / PMD 本体は 40 MB までです')
  const resources = textures(files, entry)
  const loader = new MMDLoader(resources.manager)
  const parser = loader._getParser()
  let mesh
  try {
    let model
    if (ext === 'pmx') {
      model = readPmx(bytes)
      parser.leftToRightModel(model)
    } else {
      model = readPmd(bytes, parser)
    }
    validateRig(model)
    // Dense vertexCount × morphCount buffers exceed mobile GPU budgets.
    // Instead evaluate sparse morph deltas on the active vertices only.
    const morphs = model.morphs
    model.morphs = []
    model.metadata.morphCount = 0
    loader.meshBuilder.materialBuilder._checkImageTransparency = () => {}
    mesh = loader.meshBuilder.build(model, './')
    delete mesh.geometry.morphAttributes.position
    mesh.normalizeSkinWeights()
    mesh.morphTargetDictionary = Object.create(null)
    morphs.forEach((m, i) => { mesh.morphTargetDictionary[m.name] = i })
    mesh.morphTargetInfluences = morphs.map(() => 0)
    for (const mat of mesh.material) {
      mat.blending = T.NormalBlending
      mat.alphaTest = 0.02
      if (mat.uniforms.alphaTest) mat.uniforms.alphaTest.value = mat.alphaTest
    }
    const process = morphDriver(mesh, morphs, ext)
    await resources.wait()
    applyAlpha(mesh.material)
    const d = mesh.geometry.userData.MMD
    const note = [ext.toUpperCase(), d.bones.length+'骨', d.iks.length+'IK', d.grants.length+'付与',
      d.rigidBodies.length+'剛体', d.constraints.length+'関節']
    if (ext === 'pmx') {
      const skinning = installSkinning(mesh, model.vertices)
      if (skinning) note.push(skinning)
    }
    if (resources.missing.size) note.push('画像不足 ' + resources.missing.size + '件 ' + [...resources.missing].slice(0,3).join('・'))
    if (model.metadata.softBodyCount) note.push('軟体未対応')
    return { scene: mesh, mesh, process, info: note.join(' ') }
  } catch (error) {
    if (mesh) release(mesh)
    throw error
  } finally { resources.free() }
}

function morphDriver(mesh, morphs, ext) {
  const { position, uv } = mesh.geometry.attributes
  const original = position.array.slice(), baseUV = uv.array.slice()
  const bones = mesh.skeleton.bones, rotation = new T.Quaternion(), turn = new T.Quaternion()
  const weights = new Float32Array(morphs.length)
  const initial = mesh.material.map(m => ({ opacity: m.opacity, diffuse: m.diffuse.clone() }))
  let dirty = false
  return () => {
    const active = mesh.morphTargetInfluences.some(w => w !== 0)
    if (!dirty && !active) return
    position.array.set(original)
    uv.array.set(baseUV)
    mesh.material.forEach((m,i) => {
      m.opacity = initial[i].opacity
      m.diffuse.copy(initial[i].diffuse)
    })
    weights.set(mesh.morphTargetInfluences)
    if (ext === 'pmx') morphs.forEach((m, i) => {
      if (!weights[i] || m.type !== 0) return
      for (const e of m.elements) weights[e.index] += weights[i] * e.ratio
    })
    morphs.forEach((m,i) => {
      const w = weights[i]
      if (!w || (ext === 'pmd' && !i)) return
      for (const e of m.elements) {
        if (ext === 'pmd' || m.type === 1) {
          const index = ext === 'pmd' ? morphs[0].elements[e.index]?.index : e.index
          for (let j = 0; j < 3; j++) position.array[index * 3 + j] += e.position[j] * w
        } else if (m.type === 2 && bones[e.index]) {
          const b = bones[e.index], [x,y,z] = e.position, [qx,qy,qz,qw] = e.rotation
          b.position.x += x * w
          b.position.y += y * w
          b.position.z -= z * w
          b.quaternion.multiply(turn.identity().slerp(rotation.set(-qx,-qy,qz,qw),w)).normalize()
        } else if (m.type === 3) {
          uv.array[e.index*2] += e.uv[0] * w
          uv.array[e.index*2+1] += e.uv[1] * w
        } else if (m.type === 8) {
          for (const mat of e.index === -1 ? mesh.material : [mesh.material[e.index]]) {
            if (!mat) continue
            const blend = (base, value) => e.type ? base + w*value : base*(1 + w*(value-1))
            mat.opacity = T.MathUtils.clamp(blend(mat.opacity, e.diffuse[3]), 0, 1)
            for (const [j,k] of ['r','g','b'].entries()) mat.diffuse[k] = blend(mat.diffuse[k], e.diffuse[j])
            if (!mat.transparent && mat.opacity < 1) { mat.transparent = true; mat.needsUpdate = true }
          }
        }
      }
    })
    position.needsUpdate = uv.needsUpdate = true
    dirty = active
  }
}
