// Reassemble the exact source binary from checked-in transport chunks.
// Git blob hash covers all bytes, including original textures and metadata.
import {readFileSync,writeFileSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
export function authoredBytes(){
  const b=Buffer.concat(Array.from({length:9},(_,i)=>readFileSync(new URL('./assets/cc0-shibu/'+String(i).padStart(2,'0')+'.bin',import.meta.url))))
  const sha=createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex')
  if(b.length!==17049284||sha!=='233c9070f7bc3e13d2e162774dacccf72baaf566')throw Error('CC0 base integrity failure')
  return b
}
// The independently CC0-released male beta sample, pinned to an exact
// upstream revision and Git blob. Fetch only during the build/test, never
// from the app. An explicit offline file is supported for reproducible builds.
const maleSHA='99839f8daf465bab05ac0ca7959373468bb9ce35'
const maleURL='https://raw.githubusercontent.com/madjin/vrm-samples/e16eb187100149a315ad92c3c9968f1d5baa6c7d/vroid/beta/Sakurada_Fumiriya.vrm'
export function authoredMaleBytes(){
  const verify=b=>{
    const sha=createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex')
    if(b.length!==19342280||sha!==maleSHA)throw Error('CC0 male base integrity failure')
    return b
  }
  if(process.env.MW_CC0_MALE_FILE)return verify(readFileSync(process.env.MW_CC0_MALE_FILE))
  const cache=join(tmpdir(),'mw-cc0-'+maleSHA+'.vrm')
  try{return verify(readFileSync(cache))}catch{}
  const b=verify(execFileSync('curl',['--proto','=https','--fail','--silent','--show-error','--retry','3','--max-time','90',maleURL],{maxBuffer:24_000_000}))
  writeFileSync(cache,b)
  return b
}
export const authoredBanner=()=>({js:'globalThis.__mwAuthoredBase='+JSON.stringify(authoredBytes().toString('base64'))+';globalThis.__mwAuthoredMale='+JSON.stringify(authoredMaleBytes().toString('base64'))+';'})
