import {build} from 'esbuild'
import {authoredBanner} from './creator-asset-build.mjs'
import {auditCreatorParts} from './creator-production.mjs'
import {readFile,writeFile,mkdir,copyFile} from 'node:fs/promises'
const dist='../dist/'
auditCreatorParts()
await mkdir(dist,{recursive:true})
for (const name of ['index.html','app.css']) await copyFile('src/'+name,dist+name)
const read=path=>readFile(path,'utf8')
const docs={}
for(const file of ['THIRD_PARTY_NOTICES','docs/Privacy','docs/Terms']){
  docs[file.split('/').pop()]=await read('../'+file+'.md')
}
const lib='node_modules/three/examples/jsm/libs/ammo.wasm.'
await writeFile(dist+'ammo.wasm.js',await read(lib+'js')+'\n// Meme Walker addition: local binary initialization.\nwindow.initMWAmmo=()=>Ammo({wasmBinary:Uint8Array.from(atob("'+(await readFile(lib+'wasm')).toString('base64')+'"),c=>c.charCodeAt(0))});\n')
await build({
  entryPoints:['src/app.js'],bundle:true,outfile:dist+'app.js',format:'iife',
  target:['safari16','chrome102'],legalComments:'eof',minify:true,
  banner:authoredBanner(),define:{MW_DOCS:JSON.stringify(docs)}
})
