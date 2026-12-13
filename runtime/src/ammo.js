// Load locally, on first demand. No wasm fetch or WebView network permission.
let pending
export async function ensureAmmo() {
  if (!pending) pending = new Promise((resolve,reject)=>{
    const tag=document.createElement('script')
    tag.src='ammo.wasm.js'
    tag.onload=async()=>{
      try {
        globalThis.Ammo=await window.initMWAmmo()
        resolve(globalThis.Ammo)
      } catch (error) { reject(error) }
    }
    tag.onerror=()=>reject(new Error('物理エンジンを読み込めません'))
    document.head.append(tag)
  })
  return pending
}
