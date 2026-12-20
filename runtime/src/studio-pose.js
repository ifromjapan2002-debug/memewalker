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
const critical = new Set([11,12,13,14,15,16,23,24,25,26,27,28])
// Process proximal joints before their descendants. Use the parent joint as
// the origin when repairing an occluded arm/leg so it follows body motion.
const parents = [null,0,1,2,0,4,5,3,6,0,0,null,null,11,12,13,14,15,16,15,16,15,16,null,null,23,24,25,26,27,28,27,28]
const add = (a,b)=>({x:a.x+b.x,y:a.y+b.y,z:a.z+b.z})
const sub = (a,b)=>({x:a.x-b.x,y:a.y-b.y,z:a.z-b.z})
const zero = {x:0,y:0,z:0}
const observed = p=>p && p.visibility>=.4
const shortGap = fps=>Math.floor(fps*.6)
const recovery = fps=>Math.max(2,Math.round(fps*.25))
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

// A symmetric, motion-adaptive 3-tap filter avoids phase lag and leaves
// fast changes almost intact. In a still pose it attenuates small jitter.
// It also avoids pulling a reliable frame toward a guessed/occluded point.
function smooth(series, fps, unit=1) {
  const src=series.slice()
  for(let i=1;i<src.length-1;i++){
    const a=src[i-1], p=src[i], b=src[i+1]
    if(p.visibility>=.4 && (a.visibility<.4 || b.visibility<.4)) continue
    const speed=(length(p,a)+length(p,b))*.5*fps/unit
    const weight=.24/(1+(speed/.48)**2)
    series[i]={...p,...lerp(p,lerp(a,b,.5),2*weight)}
  }
}

// Do not turn a low-confidence landmark into a confident detection. Short
// losses use interpolation relative to the parent. A long partial loss holds
// the last measured relative pose and eases only near the recovery; it is
// explicitly marked as provisional (not a recovered dance motion).
function repairJoint(series, reliable, parent, fps) {
  let longest=0,last=-1
  for(let i=0;i<=series.length;i++){
    if(i<series.length&&!reliable[i])continue
    const gap=i-last-1
    longest=Math.max(longest,gap)
    if(!gap){last=i;continue}
    if(last<0&&i===series.length){
      for(let j=0;j<i;j++)series[j]={...series[j],visibility:0}
      return longest
    }
    const left=last<0?i:last,right=i===series.length?last:i
    const a=sub(series[left],parent?.[left]||zero)
    const b=sub(series[right],parent?.[right]||zero)
    for(let j=last+1;j<i;j++){
      let w=left===right?0:(j-last)/(i-last)
      if(gap>shortGap(fps)&&left!==right){
        const u=clamp((j-(i-recovery(fps)))/recovery(fps),0,1)
        w=u*u*(3-2*u)
      }
      series[j]={...add(lerp(a,b,w),parent?.[j]||zero),
        visibility:gap>shortGap(fps)?.18:.35}
    }
    last=i
  }
  return longest
}

export function compilePose(measurements, duration, fps=studioFPS) {
  const valid = measurements.filter(Boolean)
  const count = measurements.length
  if (valid.length < Math.max(4,count*.6)) throw Error('全身を検出できません。明るい場所で1人だけ映してください。')
  const kept = measurements.slice()
  const gap = repair(kept, Boolean, (a,b,r) => ({
    center:lerp(a.center,b.center,r),
    landmarks:a.landmarks.map((p,j)=>({...lerp(p,b.landmarks[j],r),
      visibility:Math.min(p.visibility,b.landmarks[j].visibility)}))
  }))
  if (gap > fps) throw Error('1秒を超えて人物が隠れています。動画を短く切り出してください。')
  const height = clamp(median(valid.map(m=>m.span)) / .3, .18, 2.5)
  const centers = kept.map(m=>({...m.center}))
  smooth(centers,fps,height)
  const frames = centers.map(center=>({
    root:{x:(center.x-centers[0].x)/height,y:(center.y-centers[0].y)/height,z:0},
    landmarks:[]
  }))
  let lowConfidence = 0
  const jointGaps=[], processed=[]
  for (let j=0; j<33; ++j) {
    const series = kept.map(m=>({...m.landmarks[j]}))
    // A missing entire frame counts as missing for every joint. Do not
    // calculate confidence from already-interpolated points.
    const reliable=measurements.map(m=>observed(m?.landmarks[j]))
    const missing=reliable.filter(v=>!v).length
    lowConfidence += missing
    if(critical.has(j)&&missing===count)
      throw Error('腕や脚を検出できません。全身が映る動画を選択してください。')
    const longest=repairJoint(series,reliable,processed[parents[j]],fps)
    jointGaps.push(longest)
    smooth(series,fps)
    processed.push(series)
    series.forEach((p,i)=>frames[i].landmarks.push({...p}))
  }
  // Preserve measured limb directions with per-clip median segment lengths.
  for (const [a,b] of bones) {
    const reliableLengths = valid.filter(({landmarks:p})=>observed(p[a])&&observed(p[b]))
      .map(({landmarks:p})=>length(p[a],p[b]))
    const target = median(reliableLengths.length?reliableLengths:frames.map(({landmarks:p})=>length(p[a],p[b])))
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
  const clip = {kind:'mwpose/1', fps, duration, frames,
    detected:valid.length, lowConfidence:Math.round(1000*lowConfidence/(count*33))/10, quality:{jointGaps}}
  return validatePose(clip)
}

export function validatePose(clip) {
  if (clip?.kind !== 'mwpose/1' || ![studioFPS,30].includes(clip.fps) || !Number.isFinite(clip.duration) ||
      clip.duration <= 0 || clip.duration > maxSeconds || !Array.isArray(clip.frames) ||
      clip.frames.length < 4 || clip.frames.length !== Math.ceil(clip.duration*clip.fps) ||
      !clip.frames.every(f=>finiteVector(f?.root,10) && Array.isArray(f.landmarks) &&
        f.landmarks.length===33 && f.landmarks.every(validPoint))) throw Error('モーション形式が正しくありません。')
  if(clip.quality!==undefined && (!Array.isArray(clip.quality?.jointGaps)||
    clip.quality.jointGaps.length!==33||
    !clip.quality.jointGaps.every(n=>Number.isInteger(n)&&n>=0&&n<=clip.frames.length)))
    throw Error('モーション形式が正しくありません。')
  return clip
}

export function qualityWarning(clip) {
  if(!clip?.quality)return ''
  const names=[[13,'左ひじ'],[14,'右ひじ'],[15,'左手首'],[16,'右手首'],[25,'左ひざ'],[26,'右ひざ'],[27,'左足首'],[28,'右足首']]
  const flagged=names.filter(([i])=>clip.quality.jointGaps[i]>shortGap(clip.fps))
  return flagged.length ? '長い遮蔽：'+flagged.map(([i,name])=>name+' '+(clip.quality.jointGaps[i]/clip.fps).toFixed(1)+'秒').join('、')+'。欠落区間は推定のため、動作を確認してください。' : ''
}

export function sampleStudio(clip, timeInSeconds, rootMotion=true) {
  const index = clamp(timeInSeconds * clip.fps, 0, clip.frames.length-1)
  const a = clip.frames[Math.floor(index)], b = clip.frames[Math.ceil(index)]
  const r = index % 1
  const root = lerp(a.root,b.root,r)
  if (!rootMotion) { root.x=0; root.z=0 }
  return {root, landmarks:a.landmarks.map((p,j)=>blend(p,b.landmarks[j],r))}
}
