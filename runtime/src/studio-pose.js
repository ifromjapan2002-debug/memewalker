// MediaPipe world landmarks are hip-centered in metres. Keep image estimates
// separate: the camera must be stationary, and monocular depth is not a path.
const clamp = (value, low, high) => Math.max(low, Math.min(high, value))
const length = (a,b) => Math.hypot(a.x-b.x, a.y-b.y, a.z-b.z)
const mix = (a,b,r) => a + (b-a)*r
const lerp = (a,b,r) => ({x:mix(a.x,b.x,r), y:mix(a.y,b.y,r), z:mix(a.z,b.z,r)})
const blend = (a,b,r) => ({...lerp(a,b,r), visibility:mix(a.visibility,b.visibility,r)})
const median = values => values.sort((a,b) => a-b)[Math.floor(values.length/2)]
const finiteVector = (p, bound=5) => p && [p.x,p.y,p.z].every(v => Number.isFinite(v) && Math.abs(v) < bound)
const validPoint = p => finiteVector(p) && Number.isFinite(p.visibility) && p.visibility >= 0 && p.visibility <= 1
const bones = [[11,13],[13,15],[12,14],[14,16],[23,25],[25,27],[24,26],[26,28]]
export const studioFPS = 15
export const maxSeconds = 60

export function measurePose(result, aspect) {
  const world = result.worldLandmarks?.[0]
  const img = result.landmarks?.[0]
  if (world?.length !== 33 || img?.length !== 33 || !world.every(validPoint) || !img.every(p=>finiteVector(p,10))) return null
  if ([11,12,23,24].some(i=>world[i].visibility < 0.45)) return null
  const landmarks = world.map(({x,y,z,visibility}) => ({x, y:-y, z:-z, visibility}))
  const hips = lerp(img[23],img[24],.5)
  const shoulders = lerp(img[11],img[12],.5)
  // Torso in image as fraction of standing height. Median over the clip
  // prevents squatting from changing the scale at each frame.
  const span = Math.hypot((hips.x-shoulders.x)*aspect,hips.y-shoulders.y)
  return { landmarks, center:{x:hips.x*aspect, y:-hips.y, z:0}, span }
}

// Fill occluded joints with temporal interpolation. Reject prolonged loss
// of the whole subject instead of hallucinating a missing dance sequence.
function repair(samples, ok, combine) {
  let last = -1, maxGap = 0
  for (let i = 0; i <= samples.length; ++i) {
    if (i < samples.length && !ok(samples[i])) continue
    maxGap = Math.max(maxGap, i-last-1)
    if (last < 0 && i === samples.length) return samples.length
    for (let j=last+1; j<i; ++j) {
      samples[j] = last < 0 ? samples[i] : i === samples.length ? samples[last] :
        combine(samples[last],samples[i],(j-last)/(i-last))
    }
    last = i
  }
  return maxGap
}

function smooth(series, base) {
  // Bidirectional adaptive IIR. Fast limbs retain detail, a quiet held pose
  // is filtered more heavily. Two passes limit the phase lag of a single EMA.
  let prev
  for (let pass=0; pass<2; ++pass) {
    prev = series[0]
    for (let i=1; i<series.length; ++i) {
      const p = series[i]
      const alpha = clamp(base + length(p,prev)*3, base, 0.9)
      prev = series[i] = {...p, ...lerp(prev,p,alpha)}
    }
    series.reverse()
  }
}

export function compilePose(measurements, duration) {
  const valid = measurements.filter(Boolean)
  const count = measurements.length
  if (valid.length < Math.max(4,count*.6)) throw Error('全身を検出できません。明るい場所で1人だけ映してください。')
  const kept = measurements.slice()
  const gap = repair(kept, Boolean, (a,b,r) => ({
    center:lerp(a.center,b.center,r),
    // A missing frame cannot be more trustworthy than either endpoint.
    landmarks:a.landmarks.map((p,j)=>({...lerp(p,b.landmarks[j],r),
      visibility:Math.min(p.visibility,b.landmarks[j].visibility)}))
  }))
  if (gap > studioFPS) throw Error('1秒を超えて人物が隠れています。動画を短く切り出してください。')
  const height = clamp(median(valid.map(m=>m.span)) / .3, .18, 2.5)
  const centers = kept.map(m=>m.center)
  smooth(centers,.32)
  const frames = centers.map(center=>({
    root:{x:(center.x-centers[0].x)/height,y:(center.y-centers[0].y)/height,z:0},
    landmarks:[]
  }))
  let lowConfidence = 0
  for (let j=0; j<33; ++j) {
    const series = kept.map(m=>m.landmarks[j])
    lowConfidence += series.filter(p=>p.visibility<.4).length
    repair(series, p=>p.visibility>=.4, blend)
    smooth(series,.4)
    series.forEach((p,i)=>frames[i].landmarks.push({...p}))
  }
  // Preserve measured limb directions with per-clip median segment lengths.
  for (const [a,b] of bones) {
    const lengths = frames.map(({landmarks:p})=>length(p[a],p[b]))
    const target = median(lengths)
    if (target<.04 || target>.9) continue
    for (const {landmarks:p} of frames) {
      const d = length(p[a],p[b])
      if (d<.015) continue
      const end = lerp(p[a],p[b],target/d)
      const chain = ({13:[13,15,17,19,21],14:[14,16,18,20,22],15:[15,17,19,21],16:[16,18,20,22],
        25:[25,27,29,31],26:[26,28,30,32],27:[27,29,31],28:[28,30,32]})[b]
      const delta = {x:end.x-p[b].x, y:end.y-p[b].y, z:end.z-p[b].z}
      for (const i of chain) for (const axis of ['x','y','z']) p[i][axis] += delta[axis]
    }
  }
  const clip = {kind:'mwpose/1', fps:studioFPS, duration, frames,
    detected:valid.length, lowConfidence:Math.round(100*lowConfidence/(count*33))}
  return validatePose(clip)
}

export function validatePose(clip) {
  if (clip?.kind !== 'mwpose/1' || clip.fps !== studioFPS || !Number.isFinite(clip.duration) ||
      clip.duration <= 0 || clip.duration > maxSeconds || !Array.isArray(clip.frames) ||
      clip.frames.length < 4 || clip.frames.length !== Math.ceil(clip.duration*studioFPS) ||
      !clip.frames.every(f=>finiteVector(f?.root,10) && Array.isArray(f.landmarks) &&
        f.landmarks.length===33 && f.landmarks.every(validPoint))) throw Error('モーション形式が正しくありません。')
  return clip
}

export function sampleStudio(clip, timeInSeconds, rootMotion=true) {
  const index = clamp(timeInSeconds * clip.fps, 0, clip.frames.length-1)
  const a = clip.frames[Math.floor(index)], b = clip.frames[Math.ceil(index)]
  const r = index % 1
  const root = lerp(a.root,b.root,r)
  if (!rootMotion) { root.x=0; root.z=0 }
  return {root, landmarks:a.landmarks.map((p,j)=>blend(p,b.landmarks[j],r))}
}
