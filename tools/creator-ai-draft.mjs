// Optional developer-only TripoSR adapter. Never imported by the application.
import {createHash} from 'node:crypto'
import {existsSync,mkdirSync,readFileSync,statSync,writeFileSync} from 'node:fs'
import {resolve,join} from 'node:path'
import {spawnSync} from 'node:child_process'

const help='Usage: node tools/creator-ai-draft.mjs --checkout DIR --weights DIR --image PNG --output NEW_DIR [--python EXE] [--device cpu|cuda:0] --confirm-input-rights'
const args=process.argv.slice(2)
if(args.includes('--help')){console.log(help);process.exit(0)}
const opts={},allowed=new Set(['--checkout','--weights','--image','--output','--python','--device'])
for(let i=0;i<args.length;i++){
  if(args[i]==='--confirm-input-rights'){opts.confirm=true;continue}
  const flag=args[i],v=args[++i]
  if(!allowed.has(flag)||!v||v.startsWith('--'))throw Error(help)
  opts[flag.slice(2)]=v
}
if(!opts.confirm||!['checkout','weights','image','output'].every(k=>opts[k]))throw Error(help)
const checkout=resolve(opts.checkout),weights=resolve(opts.weights),input=resolve(opts.image),output=resolve(opts.output)
const script=join(checkout,'run.py'),config=join(weights,'config.yaml'),weight=join(weights,'model.ckpt')
for(const f of [script,config,weight,input])if(!existsSync(f)||!statSync(f).isFile())throw Error('Missing local input: '+f)
if(!/\.(png|jpe?g|webp)$/i.test(input)||statSync(input).size>20*1024**2)throw Error('Provide a prepared image under 20 MiB')
if(existsSync(output))throw Error('Choose a new draft directory; nothing was overwritten')
const device=opts.device||'cpu'
if(!/^(cpu|cuda:\d+)$/.test(device))throw Error('Use cpu or a CUDA device index')
mkdirSync(output,{recursive:false})
const run=spawnSync(opts.python||'python',[
  script,input,'--device',device,'--pretrained-model-name-or-path',weights,
  '--no-remove-bg','--mc-resolution','192','--model-save-format','glb','--output-dir',output
],{cwd:checkout,stdio:'inherit',env:{...process.env,HF_HUB_OFFLINE:'1',TRANSFORMERS_OFFLINE:'1',HF_DATASETS_OFFLINE:'1'}})
if(run.error||run.status!==0)throw Error('Local TripoSR inference did not finish. Check installed dependencies and local weights.')
const mesh=join(output,'0','mesh.glb')
if(!existsSync(mesh)||!statSync(mesh).size)throw Error('The local runner did not return the expected draft GLB')
const model=readFileSync(mesh)
if(model.length<28||model.readUInt32LE(0)!==0x46546c67||model.readUInt32LE(4)!==2||model.readUInt32LE(8)!==model.length)throw Error('The local runner output is not GLB 2.0')
const provenance={status:'draft-only',tool:'VAST-AI-Research/TripoSR',toolSource:'https://github.com/VAST-AI-Research/TripoSR',
  sourceImageSha256:createHash('sha256').update(readFileSync(input)).digest('hex'),
  resultSha256:createHash('sha256').update(model).digest('hex'),
  rightToRelease:'unverified',review:'Check source-image rights, terms, mesh quality and intended original parts before bundling.'}
writeFileSync(join(output,'provenance.json'),JSON.stringify(provenance,null,2)+'\n')
console.log('Draft only:',mesh)
