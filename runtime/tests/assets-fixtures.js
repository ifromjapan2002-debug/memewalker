// Hand-built tiny binary assets. No external model, dance or likeness.
function writer() {
  const data = []
  const bytes = (...values) => data.push(...values)
  const ints = (...v) => bytes(...new Uint8Array(new Uint32Array(v).buffer))
  const floats = (...v) => bytes(...new Uint8Array(new Float32Array(v).buffer))
  const zeros = n => bytes(...new Uint8Array(n))
  const fixed = (s,n) => { bytes(...new TextEncoder().encode(s)); zeros(n-s.length) }
  return { bytes, ints, floats, zeros, fixed, result: () => Uint8Array.from(data) }
}

export function pmx({ utf8=true, image='', skin=true, physical=true, twist=0 }={}) {
  const { bytes, ints, floats, zeros, fixed, result } = writer()
  const text = (s='') => {
    const a = utf8 ? new TextEncoder().encode(s) : new Uint8Array(Uint16Array.from(s, c=>c.charCodeAt(0)).buffer)
    ints(a.length)
    bytes(...a)
  }
  function names(n) { text(n); text() }
  fixed('PMX ',4); floats(2.1); bytes(8,+utf8,0,1,1,1,1,1,1)
  names('試験'); names('')
  ints(3)
  for (const [i,x,y] of [[0,-0.5,0],[1,0,1],[2,0.5,0]]) {
    floats(x,y,0, 0,0,-1, x+0.5,1-y)
    if (twist === 1 || twist === 3) {
      bytes(twist,0,1); floats(.5)
      if (twist === 3) zeros(36)
    } else if (twist === 4) { bytes(4,0,1,255,255); floats(.5,.5,0,0) }
    else if (skin && i === 0) { bytes(3,0,1); floats(0.8); zeros(36) }
    else if (skin && i === 1) { bytes(4,0,1,255,255); floats(0.8,0.2,0,0) }
    else bytes(0,0)
    floats(1)
  }
  ints(3); bytes(0,1,2)
  ints(image ? 1 : 0)
  if (image) text(image)
  ints(1); names('色'); floats(1,0.45,0.25,1, 0,0,0, 1, 0.4,0.4,0.4)
  bytes(1); zeros(20); bytes(image?0:255,255,0,1,0); text(); ints(3)
  ints(2)
  for (const i of [0,1]) {
    names(i?'揺れ':'root'); floats(0,twist?0:i*0.5,0); bytes(i?0:255); ints(0); bytes(0,0); zeros(12)
  }
  ints(1); names('eye'); bytes(1,1); ints(1); bytes(1); floats(0,0.1,0)
  ints(0) // display frames
  if (physical) {
    ints(2)
    for (const i of [0,1]) {
      names('球'); bytes(i,0,255,255,0)
      floats(0.05,0.05,0.05, 0,i*0.5,0, 0,0,0, i,0.6,0.5,0,0.5)
      bytes(i)
    }
    ints(1); names('ばね'); bytes(0,0,1)
    floats(0,0.25,0, 0,0,0, -0.05,-0.05,-0.05, 0.05,0.05,0.05,
      -0.5,-0.5,-0.5, 0.5,0.5,0.5, 0,0,0, 0.2,0.2,0.2)
  } else ints(0,0)
  ints(0)
  return result()
}

export function vmd(name = 'root', direction = 1) {
  const { bytes, ints, floats, zeros, fixed, result } = writer()
  fixed('Vocaloid Motion Data 0002',30); zeros(20); ints(name ? 2 : 0)
  if (name) for (const t of [0,30]) {
    fixed(name,15); ints(t); floats(direction*t/60,t/300,0, 0,0,0,1)
    bytes(...Array(8).fill(20), ...Array(8).fill(107)); zeros(48)
  }
  ints(2)
  for (const t of [0,30]) { fixed('eye',15); ints(t); floats(t/30) }
  ints(0,0,0,0)
  return result()
}

function binary(json, data) {
  json.buffers = [{ byteLength: data.byteLength }]
  const a = JSON.stringify(json)
  const utf8 = new TextEncoder().encode(a.padEnd(Math.ceil(a.length/4)*4, ' '))
  const {ints,bytes,result} = writer()
  ints(0x46546c67,2,28+utf8.length+data.byteLength,utf8.length,0x4e4f534a)
  bytes(...utf8); ints(data.byteLength,0x004e4942); bytes(...new Uint8Array(data.buffer))
  return result()
}

export function vrm(legacy=false) {
  const nodes = [], humanBones = {}
  function add(name,p,x,y) {
    const id = nodes.length
    nodes.push({ name, translation:[x,y,0] })
    if (p != null) (nodes[p].children ??= []).push(id)
    humanBones[name]={node:id}
    return id
  }
  const hip = add('hips',null,0,0.5), spine=add('spine',hip,0,0.1)
  add('head',spine,0,0.3)
  for (const [prefix,s] of [['left',1],['right',-1]]) {
    const arm=add(prefix+'UpperArm',spine,0.1*s,0.2)
    const elbow=add(prefix+'LowerArm',arm,0.15*s,0)
    add(prefix+'Hand',elbow,0.15*s,0)
    const leg=add(prefix+'UpperLeg',hip,0.05*s,0)
    const knee=add(prefix+'LowerLeg',leg,0,-0.2)
    add(prefix+'Foot',knee,0,-0.25)
  }
  nodes[0].mesh=0
  const extension = legacy ? 'VRM' : 'VRMC_vrm'
  const ext = legacy ? {specVersion:'0.0',meta:{title:'Test',author:'Fixture'},
    humanoid:{humanBones:Object.entries(humanBones).map(([bone,{node}])=>({bone,node}))}}
    : {specVersion:'1.0',meta:{name:'Test',authors:['Fixture'],licenseUrl:'https://vrm.dev/licenses/1.0/'},humanoid:{humanBones}}
  return binary({asset:{version:'2.0'},scene:0,scenes:[{nodes:[0]}],nodes,
    meshes:[{primitives:[{attributes:{POSITION:0}}]}],
    bufferViews:[{buffer:0,byteLength:36}],
    accessors:[{bufferView:0,componentType:5126,count:3,type:'VEC3',min:[-0.5,-0.5,0],max:[0.5,0.5,0]}],
    extensionsUsed:[extension],extensions:{[extension]:ext}
  },new Float32Array([-0.5,-0.5,0, 0.5,-0.5,0, 0,0.5,0]))
}

export function vrma() {
  return binary({asset:{version:'2.0'},scene:0,scenes:[{nodes:[0]}],
    nodes:[{name:'hips',translation:[0,1,0]}],
    animations:[{samplers:[{input:0,output:1}],channels:[{sampler:0,target:{node:0,path:'translation'}}]}],
    bufferViews:[{buffer:0,byteLength:8},{buffer:0,byteOffset:8,byteLength:24}],
    accessors:[{bufferView:0,componentType:5126,count:2,type:'SCALAR',min:[0],max:[1]},
      {bufferView:1,componentType:5126,count:2,type:'VEC3'}],
    extensionsUsed:['VRMC_vrm_animation'],
    extensions:{VRMC_vrm_animation:{specVersion:'1.0',humanoid:{humanBones:{hips:{node:0}}}}}
  },new Float32Array([0,1,0,1,0,1,1.2,0]))
}

export function pmd(physical=true) {
  const { bytes, ints, floats, zeros, fixed, result } = writer()
  fixed('Pmd',3);floats(1);zeros(276)
  ints(3)
  for(const [x,y] of [[-.5,0],[0,1],[.5,0]]){
    floats(x,y,0, 0,0,-1, x+.5,1-y);bytes(0,0,1,0,50,0)
  }
  ints(3);bytes(0,0,1,0,2,0)
  ints(1);floats(1,.5,.25,1,1,0,0,0,.4,.4,.4);bytes(255,0);ints(3);zeros(20)
  bytes(2,0)
  for(const i of [0,1]){
    fixed(i?'top':'root',20)
    bytes(i?0:255,i?0:255);zeros(5);floats(0,i*.5,0)
  }
  zeros(10)
  if(physical){
    zeros(1001)
    ints(2)
    for(const i of [0,1]){
      zeros(20);bytes(i,0,0,255,255,0)
      floats(.05,.05,.05,0,0,0,0,0,0,i,.6,.5,0,.5);bytes(i)
    }
    ints(1);zeros(20);ints(0,1);zeros(96)
  }
  return result()
}
