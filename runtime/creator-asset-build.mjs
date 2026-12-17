// Reassemble the exact source binary from checked-in transport chunks.
// Git blob hash covers all bytes, including original textures and metadata.
import {readFileSync,writeFileSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
import {compactMaleDonor} from './creator-donor-build.mjs'
export function authoredBytes(){
  const b=Buffer.concat(Array.from({length:9},(_,i)=>readFileSync(new URL('./assets/cc0-shibu/'+String(i).padStart(2,'0')+'.bin',import.meta.url))))
  const sha=createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex')
  if(b.length!==17049284||sha!=='233c9070f7bc3e13d2e162774dacccf72baaf566')throw Error('CC0 base integrity failure')
  return b
}
// The independently CC0-released male beta sample, pinned to an exact
// upstream revision and Git blob. Fetch only during the build/test, never
// from the app. An explicit offline file is supported for reproducible builds.
const revision='https://raw.githubusercontent.com/madjin/vrm-samples/e16eb187100149a315ad92c3c9968f1d5baa6c7d/vroid/beta/'
function pinnedBytes(name,sha1,size,override){
  const verify=b=>{
    const sha=createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex')
    if(b.length!==size||sha!==sha1)throw Error('CC0 asset integrity failure: '+name)
    return b
  }
  if(override)return verify(readFileSync(override))
  const cache=join(tmpdir(),'mw-cc0-'+sha1+'.vrm')
  try{return verify(readFileSync(cache))}catch{}
  if(process.env.MW_CREATOR_OFFLINE==='1')throw Error('Missing pinned offline creator asset: '+name)
  const b=verify(execFileSync('curl',['--proto','=https','--fail','--silent','--show-error','--retry','3','--max-time','90',revision+name+'.vrm'],{maxBuffer:24_000_000}))
  writeFileSync(cache,b)
  return b
}
export const authoredMaleBytes=()=>pinnedBytes('Sakurada_Fumiriya','99839f8daf465bab05ac0ca7959373468bb9ce35',19342280,process.env.MW_CC0_MALE_FILE)
export const authoredDonorBytes=()=>pinnedBytes('Sendagaya_Shino','91f7c9e9ec990efb9de305e4c1d0e32a46498830',15074328,process.env.MW_CC0_DONOR_FILE)
// HairSample_Male is explicitly named in pixiv's historical CC0 list.
export const authoredMaleDonorBytes=()=>pinnedBytes('HairSample_Male','46e8c583ce5df3b8ee167141b59ba3ad583a2687',18481892,process.env.MW_CC0_MALE_DONOR_FILE)
export const authoredMaleDonorPartBytes=()=>compactMaleDonor(authoredMaleDonorBytes())
export const authoredBanner=()=>({js:'globalThis.__mwAuthoredBase='+JSON.stringify(authoredBytes().toString('base64'))+';globalThis.__mwAuthoredMale='+JSON.stringify(authoredMaleBytes().toString('base64'))+';globalThis.__mwAuthoredDonor='+JSON.stringify(authoredDonorBytes().toString('base64'))+';globalThis.__mwAuthoredMaleDonor='+JSON.stringify(authoredMaleDonorPartBytes().toString('base64'))+';'})
