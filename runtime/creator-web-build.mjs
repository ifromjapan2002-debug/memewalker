import {build} from 'esbuild'
import {mkdir,copyFile,writeFile} from 'node:fs/promises'
import {resolve,join} from 'node:path'
import {authoredBytes,authoredMaleBytes,authoredDonorBytes,authoredMaleDonorPartBytes} from './creator-asset-build.mjs'
import {auditCreatorParts} from './creator-production.mjs'

const arg=process.argv[2]||'../dist-web'
const out=resolve(arg)
auditCreatorParts()
const binaries=[authoredBytes(),authoredMaleBytes(),authoredDonorBytes(),authoredMaleDonorPartBytes()]
await mkdir(join(out,'models'),{recursive:true})
await Promise.all([
  copyFile(new URL('./web-preview/index.html',import.meta.url),join(out,'index.html')),
  copyFile(new URL('./web-preview/preview.css',import.meta.url),join(out,'preview.css')),
  copyFile(new URL('./src/app.css',import.meta.url),join(out,'game.css')),
  ...binaries.map((data,i)=>writeFile(join(out,'models',(i+1)+'.bin'),data)),
  build({entryPoints:['src/creator-web-entry.js'],bundle:true,outfile:join(out,'creator.js'),
    format:'iife',target:['safari16','chrome102'],minify:true,legalComments:'eof'})
])
console.log('Built offline-capable creator web preview:',out)
