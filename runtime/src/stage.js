import {Matrix4} from 'three'
const check=new Matrix4()
// Metres in AR, actor heights in the pose driver. Both use Y-up and +Z forward.
export function advance(time,dt,speed,duration,loop){
  const next=time+dt*speed
  if (!duration || next<duration) return {time:next,playing:true}
  return loop ? {time:next%duration,playing:true}:{time:duration,playing:false}
}
export function stride(x,y,yaw,run,height,dt){
  const length=Math.min(1,Math.hypot(x,y))
  if (length<0.12) return null
  const heading=yaw+Math.atan2(x,y)
  const distance=dt*length*(run?1.65:0.70)
  return {heading,distance,x:height*distance*Math.sin(heading),z:height*distance*Math.cos(heading)}
}
export function lane(index,count,mode,spacing){
  if(mode==='original') return [0,0]
  const columns=mode==='rows'?Math.ceil(count/2):count
  const row=Math.floor(index/columns)
  const n=Math.min(count-row*columns,columns)
  return [spacing*(index%columns-(n-1)/2),-row*spacing]
}
export function validFrame(f){
  const matrix=m=>Array.isArray(m)&&m.length===16&&m.every(Number.isFinite)&&Math.abs(check.fromArray(m).determinant())>1e-10
  return !!f&&matrix(f.projection)&&matrix(f.view)&&(f.anchor==null||matrix(f.anchor))
}
// Keep the previous cast intact until every new asset is ready.
export async function prepare(specs,create){
  if(!specs.length||specs.length>8)throw Error('人数は1〜8人です')
  const staged=[]
  try{
    for (const spec of specs) staged.push(await create(spec))
    return staged
  }catch(error){
    for (const actor of staged) actor.dispose()
    throw error
  }
}
