// A single, atomic, local snapshot. Store each shared File only once.
// ArrayBuffers also work in WebKit versions without persistent Blob support.
async function withStore(mode,fn) {
  const db=await new Promise((resolve,reject)=>{
    const req=indexedDB.open('mw-cast',1)
    req.onupgradeneeded=()=>req.result.createObjectStore('sets')
    req.onsuccess=()=>resolve(req.result)
    req.onerror=()=>reject(req.error)
  })
  try {
    return await new Promise((resolve,reject)=>{
      const tx=db.transaction('sets',mode)
      const req=fn(tx.objectStore('sets'))
      tx.oncomplete=()=>resolve(req.result)
      tx.onabort=()=>reject(tx.error)
    })
  } finally {db.close()}
}
export async function saveSet(specs){
  const files=[...new Set(specs.flatMap(s=>[s.model,s.motion]).filter(Boolean))]
  if(files.reduce((n,f)=>n+f.size,0)>180*1024*1024)throw Error('保存上限は合計180 MBです')
  const records=[]
  for(const f of files)records.push({name:f.name,data:await f.arrayBuffer()})
  const roles=specs.map(s=>[files.indexOf(s.model),files.indexOf(s.motion),profile(s)])
  return withStore('readwrite',s=>s.put({records,roles},'cast'))
}
export async function loadSet(){
  const set=await withStore('readonly',s=>s.get('cast'))
  if(!set)throw Error('保存済みのセットがありません')
  const files=set.records.map(r=>new File([r.data],r.name))
  return set.roles.map(([m,a,details])=>({model:files[m],motion:files[a],...profile(details)}))
}
// Version 1 snapshots contain just the two file indexes.
export function profile(value){
  const out={}
  if(Number.isInteger(value?.cm)&&value.cm>=5&&value.cm<=1000)out.cm=value.cm
  if(['calm','curious','social'].includes(value?.personality))out.personality=value.personality
  if(['human','mascot','dragon'].includes(value?.species))out.species=value.species
  return out
}
export const forgetSet=()=>withStore('readwrite',s=>s.delete('cast'))
