// Validate counts and section boundaries before the legacy PMD parser creates
// arrays. Earlier exporters omit the optional English, toon or physics blocks.
export function readPmd(bytes,parser) {
  const data=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength)
  let p=283, append=0
  const requirePMD=ok=>{ if(!ok)throw Error('PMD のデータ数または形式が不正です') }
  function take(n){
    const offset=p
    p+=n
    requirePMD(p<=bytes.length)
    return offset
  }
  function count(n,limit){
    const value=data['getUint'+(n*8)](take(n),true)
    requirePMD(value<=limit)
    return value
  }
  requirePMD(bytes.length>=283 && data.getUint8(0)===80 && data.getUint8(1)===109 && data.getUint8(2)===100)
  take(count(4,65536)*38)
  const indices=count(4,1800000)
  requirePMD(indices%3===0)
  take(indices*2)
  take(count(4,2048)*70)
  const bones=count(2,4096)
  take(bones*39)
  for(let i=count(2,4096);i;i--){
    take(4)
    take(6+count(1,128)*2)
  }
  const morphs=count(2,2048)
  let total=0
  for(let i=morphs;i;i--){
    take(20)
    const n=count(4,400000)
    total+=n
    requirePMD(total<=800000)
    take(1+n*16)
  }
  take(count(1,255)*2)
  const frames=count(1,255)
  take(frames*50)
  take(count(4,32768)*3)
  if(p===bytes.length) append=1009
  else {
    if(count(1,1)) take(276+bones*20+Math.max(0,morphs-1)*20+frames*50)
    if(p===bytes.length) append=1008
    else {
      take(1000)
      if(p===bytes.length) append=8
      else {
        take(count(4,4096)*83)
        take(count(4,8192)*124)
      }
    }
  }
  const full=new Uint8Array(p+append)
  full.set(bytes.subarray(0,p))
  const model=parser.parsePmd(full.buffer,true)
  // All PMD joints use the PMX type-0 spring constraint.
  for (const c of model.constraints)c.type=0
  for (const [i,t] of model.toonTextures.entries())
    if(!t.fileName)t.fileName='toon'+String(i+1).padStart(2,'0')+'.bmp'
  return model
}
