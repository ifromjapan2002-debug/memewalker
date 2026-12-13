// PMX 2.0 / 2.1 binary reader for the Three MMD mesh builder. The r169
// bundled reader assumes UTF-16LE and loses SDEF/QDEF fields and UV records.
function requirePMX(condition) {
  if (!condition) throw Error('PMX の形式または参照先が不正です')
}

export function readPmx(bytes) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let p = 0
  function take(n) {
    const start = p
    p += n
    requirePMX(p <= v.byteLength)
    return start
  }
  const byte = () => v.getUint8(take(1))
  const uint = () => v.getUint32(take(4), true)
  function count(max) {
    const n = uint()
    if (n > max) throw Error('PMX のデータ数が多すぎます（上限 ' + max + '）')
    return n
  }
  function scalar() {
    const f = v.getFloat32(take(4), true)
    requirePMX(Number.isFinite(f))
    return f
  }
  const list = (n, read) => {
    const values = []
    for (let i = 0; i < n; i++) values.push(read(i))
    return values
  }
  function index(unsigned = false) {
    const width = byte()
    requirePMX([1,2,4].includes(width))
    const method = 'get' + (unsigned ? 'Uint' : 'Int') + width * 8
    return () => v[method](take(width), true)
  }
  requirePMX(uint() === 0x20584d50)
  const version = Math.round(scalar() * 100)
  requirePMX([200,210].includes(version) && byte() === 8)
  const encoding = byte(), additionalUV = byte()
  requirePMX(encoding < 2 && additionalUV <= 4)
  const vertex = index(true), texture = index(), material = index(), bone = index(), morph = index(), rigid = index()
  const decoder = new TextDecoder(encoding ? 'utf-8' : 'utf-16le', { fatal: true })
  function text() {
    const size = count(1024 * 1024)
    return decoder.decode(bytes.subarray(take(size), p)).replace(/\0+$/, '')
  }
  const names = () => ({ name: text(), englishName: text() })
  const vec = () => [scalar(), scalar(), scalar()]
  const quad = () => [...vec(), scalar()]
  const metadata = { format: 'pmx', coordinateSystem: 'left', version: version / 100,
    modelName: text(), englishModelName: text(), comment: text(), englishComment: text() }
  const vertices = list(count(300000), () => {
    const position = vec(), normal = vec(), uv = [scalar(), scalar()]
    take(16 * additionalUV)
    const type = byte()
    requirePMX(type <= 4)
    const skinIndices = list([1, 2, 4, 2, 4][type], bone)
    const skinWeights = type === 0 ? [1] : skinIndices.length === 2 ? [scalar()] : quad()
    if (skinIndices.length === 2) skinWeights.push(1 - skinWeights[0])
    const sdef = type === 3 ? [vec(), vec(), vec()] : null
    take(4)
    return { position, normal, uv, type, skinIndices, skinWeights, sdef }
  })
  const n = count(1800000)
  requirePMX(n % 3 === 0)
  const faces = list(n / 3, () => ({ indices: [vertex(), vertex(), vertex()] }))
  const textures = list(count(2048), text)
  const materials = list(count(2048), () => {
    const m = { ...names(), diffuse: quad(), specular: vec(), shininess: scalar(), ambient: vec(), flag: byte(),
      edgeColor: quad(), edgeSize: scalar(), textureIndex: texture(), envTextureIndex: texture(),
      envFlag: byte(), toonFlag: byte() }
    requirePMX(m.toonFlag <= 1)
    m.toonIndex = m.toonFlag ? byte() : texture()
    text()
    m.faceCount = uint() / 3
    requirePMX(Number.isInteger(m.faceCount))
    return m
  })
  const bones = list(count(4096), () => {
    const b = { ...names(), position: vec(), parentIndex: bone(), transformationClass: uint(), flag: v.getUint16(take(2),true) }
    const f = b.flag
    if (f & 1) bone()
    else take(12)
    if (f & 0x300) b.grant = { isLocal: !!(f & 0x80), affectRotation: !!(f & 0x100),
      affectPosition: !!(f & 0x200), parentIndex: bone(), ratio: scalar() }
    if (f & 0x400) take(12)
    if (f & 0x800) take(24)
    if (f & 0x2000) take(4)
    if (f & 0x20) {
      b.ik = { effector: bone(), iteration: uint(), maxAngle: scalar(), linkCount: count(128) }
      b.ik.links = list(b.ik.linkCount, () => {
        const link = { index: bone(), angleLimitation: byte() }
        if (link.angleLimitation) {
          link.lowerLimitationAngle = vec()
          link.upperLimitationAngle = vec()
        }
        return link
      })
    }
    return b
  })
  let total = 0
  const morphs = list(count(2048), () => {
    const m = { ...names(), panel: byte(), type: byte(), elementCount: count(400000) }
    total += m.elementCount
    requirePMX(total <= 800000)
    m.elements = list(m.elementCount, () => {
      switch (m.type) {
        case 0: case 9: return { index: morph(), ratio: scalar() }
        case 1: return { index: vertex(), position: vec() }
        case 2: return { index: bone(), position: vec(), rotation: quad() }
        case 3: case 4: case 5: case 6: case 7: return { index: vertex(), uv: quad() }
        case 8: {
          const result = { index: material(), type: byte(), diffuse: quad(), specular: vec(), shininess: scalar(), ambient: vec() }
          take(17 * 4)
          return result
        }
        case 10: rigid(); take(25); return null
        default: throw Error('未対応の PMX モーフです')
      }
    })
    return m
  })
  for (let f = count(4096); f; f--) {
    names(); byte()
    for (let i = count(16384); i; i--) byte() ? morph() : bone()
  }
  const rigidBodies = list(count(4096), () => ({
    ...names(), boneIndex: bone(), groupIndex: byte(), groupTarget: v.getUint16(take(2), true),
    shapeType: byte(), width: scalar(), height: scalar(), depth: scalar(), position: vec(), rotation: vec(),
    weight: scalar(), positionDamping: scalar(), rotationDamping: scalar(), restitution: scalar(), friction: scalar(), type: byte()
  }))
  const constraints = list(count(8192), () => ({
    ...names(), type: byte(), rigidBodyIndex1: rigid(), rigidBodyIndex2: rigid(),
    position: vec(), rotation: vec(), translationLimitation1: vec(), translationLimitation2: vec(),
    rotationLimitation1: vec(), rotationLimitation2: vec(), springPosition: vec(), springRotation: vec()
  }))
  // PMX 2.1 soft bodies are outside the rigid-body solver's supported set.
  metadata.softBodyCount = version === 210 && p + 4 <= bytes.length ? uint() : 0
  Object.assign(metadata, {
    vertexCount: vertices.length, faceCount: faces.length, textureCount: textures.length,
    materialCount: materials.length, boneCount: bones.length, morphCount: morphs.length,
    rigidBodyCount: rigidBodies.length, constraintCount: constraints.length
  })
  return { metadata, vertices, faces, textures, materials, bones, morphs, rigidBodies, constraints }
}

export function validateRig(data) {
  const { bones, rigidBodies, constraints, vertices, faces, materials } = data
  if (!bones.length || bones.length > 4096 || !vertices.length || !faces.length || !materials.length ||
      materials.reduce((n, m) => m.faceCount + n, 0) !== faces.length ||
      faces.some(f => f.indices.some(i => !vertices[i]))) throw Error('モデルの頂点・材質・骨格が不正です')
  for (const v of vertices) {
    if (![...v.position,...v.normal,...v.uv].every(Number.isFinite) ||
        !v.skinWeights.every(w=>Number.isFinite(w)&&w>=0&&w<=1)) throw Error('頂点が不正です')
    for (let i = 0; i < v.skinIndices.length; i++) {
      if (!bones[v.skinIndices[i]]) {
        if (v.skinWeights[i] > 1e-6) throw Error('頂点のボーン参照が不正です')
        v.skinIndices[i] = 0
      }
    }
  }
  for (const b of bones) {
    if (!b.position.every(Number.isFinite)) throw Error('ボーンの座標が不正です')
    let node = b
    for (let n = 0; node.parentIndex !== -1; n++) {
      node = bones[node.parentIndex]
      if (!node || n > 256) throw Error('ボーンの階層が深すぎるか循環しています')
    }
    node = b
    for (let n=0;node.grant;n++){
      node=bones[node.grant.parentIndex]
      if(!node||n>256)throw Error('ボーンの付与親が不正です')
    }
  }
  const chains = data.iks || bones.map(b => b.ik).filter(Boolean)
  for (const ik of chains) {
    if (!bones[ik.effector] || ik.links.some(link => !bones[link.index]) ||
        (ik.target != null && !bones[ik.target])) throw Error('IK のボーン参照が不正です')
    ik.iteration = Math.min(ik.iteration, 80)
  }
  if (chains.reduce((n, k) => n + k.iteration * k.links.length, 0) > 12000) throw Error('IK の計算量が大きすぎます')
  if (rigidBodies.some(b => b.boneIndex !== -1 && !bones[b.boneIndex])) throw Error('剛体のボーン参照が不正です')
  // Unconnected joints are ignored rather than dereferenced by the mesh builder.
  data.constraints = constraints.filter(c => c.type === 0 && rigidBodies[c.rigidBodyIndex1] &&
    rigidBodies[c.rigidBodyIndex2] && c.rigidBodyIndex1 !== c.rigidBodyIndex2)
  data.metadata.constraintCount = data.constraints.length
}
