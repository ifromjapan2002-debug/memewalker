// Reassemble the exact source binary from checked-in transport chunks.
// Git blob hash covers all bytes, including original textures and metadata.
import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
export function authoredBytes(){
  const b=Buffer.concat(Array.from({length:9},(_,i)=>readFileSync(new URL('./assets/cc0-shibu/'+String(i).padStart(2,'0')+'.bin',import.meta.url))))
  const sha=createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex')
  if(b.length!==17049284||sha!=='233c9070f7bc3e13d2e162774dacccf72baaf566')throw Error('CC0 base integrity failure')
  return b
}
export const authoredBanner=()=>({js:'globalThis.__mwAuthoredBase='+JSON.stringify(authoredBytes().toString('base64'))+';'})
