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
  const roles=specs.map(s=>[files.indexOf(s.model),files.indexOf(s.motion)])
  return withStore('readwrite',s=>s.put({records,roles},'cast'))
}
export async function loadSet(){
  const set=await withStore('readonly',s=>s.get('cast'))
  if(!set)throw Error('保存済みのセットがありません')
  const files=set.records.map(r=>new File([r.data],r.name))
  return set.roles.map(([m,a])=>({model:files[m],motion:files[a]}))
}
export const forgetSet=()=>withStore('readwrite',s=>s.delete('cast'))
