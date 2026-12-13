// PMX SDEF and QDEF are rigid transforms in mesh space. Remove the parent
// transform (including the actor's AR scale) before extracting bone rotation.
import { BufferAttribute } from 'three'

const declarations = /* glsl */`
attribute vec4 mwCenter; // xyz=SDEF pivot, w=deformation type
attribute vec3 mwRadiusA;
attribute vec3 mwRadiusB;
vec4 mwRotation(mat4 m) {
  float a=m[0][0], b=m[1][1], c=m[2][2];
  if (a+b+c > 0.) return normalize(vec4(m[1][2]-m[2][1],m[2][0]-m[0][2],m[0][1]-m[1][0],1.+a+b+c));
  if (a>=b && a>=c) return normalize(vec4(1.+a-b-c,m[0][1]+m[1][0],m[0][2]+m[2][0],m[1][2]-m[2][1]));
  if (b>=c) return normalize(vec4(m[0][1]+m[1][0],1.-a+b-c,m[1][2]+m[2][1],m[2][0]-m[0][2]));
  return normalize(vec4(m[0][2]+m[2][0],m[1][2]+m[2][1],1.-a-b+c,m[0][1]-m[1][0]));
}
vec3 mwRotate(vec4 q,vec3 p) {
  return p+2.*cross(q.xyz,cross(q.xyz,p)+q.w*p);
}
vec4 mwMultiply(vec4 a,vec4 b) {
  return vec4(a.w*b.xyz+b.w*a.xyz+cross(a.xyz,b.xyz),a.w*b.w-dot(a.xyz,b.xyz));
}
void mwAccumulate(mat4 m,float weight,inout vec4 realQ,inout vec4 dualQ) {
  if (weight<=0.) return;
  vec4 q=mwRotation(m);
  q*=dot(realQ,q)<0.?-weight:weight;
  realQ+=q;
  dualQ+=mwMultiply(vec4(m[3].xyz,0.),q)*.5;
}
`

const normals = /* glsl */`
vec4 mwQ;
vec3 mwShift;
if (mwCenter.w < 2.5) {
  #include <skinnormal_vertex>
} else {
  mat4 a=bindMatrixInverse*boneMatX*bindMatrix;
  mat4 b=bindMatrixInverse*boneMatY*bindMatrix;
  if (mwCenter.w < 3.5) {
    vec4 qa=mwRotation(a), qb=mwRotation(b);
    if (dot(qa,qb)<0.) qb=-qb;
    float cosine=clamp(dot(qa,qb),0.,1.);
    vec2 w=skinWeight.xy;
    if (cosine<.9995) w=sin(w*acos(cosine));
    mwQ=normalize(qa*w.x+qb*w.y);
    mwShift=(a*vec4(mwRadiusA,1.)).xyz*skinWeight.x
           +(b*vec4(mwRadiusB,1.)).xyz*skinWeight.y-mwRotate(mwQ,mwCenter.xyz);
  } else {
    vec4 realQ=vec4(0.), dualQ=vec4(0.);
    mwAccumulate(a,skinWeight.x,realQ,dualQ);
    mwAccumulate(b,skinWeight.y,realQ,dualQ);
    mwAccumulate(bindMatrixInverse*boneMatZ*bindMatrix,skinWeight.z,realQ,dualQ);
    mwAccumulate(bindMatrixInverse*boneMatW*bindMatrix,skinWeight.w,realQ,dualQ);
    float inv=inversesqrt(max(dot(realQ,realQ),1.e-8));
    mwQ=realQ*inv;
    mwShift=2.*mwMultiply(dualQ*inv,vec4(-mwQ.xyz,mwQ.w)).xyz;
  }
  objectNormal=mwRotate(mwQ,objectNormal);
}
`

const positions = /* glsl */`
if (mwCenter.w < 2.5) {
  #include <skinning_vertex>
} else {
  transformed=mwRotate(mwQ,transformed)+mwShift;
}
`

export function installSkinning(mesh,vertices) {
  if (!vertices.some(v=>v.type===3 || v.type===4)) return ''
  const center = new BufferAttribute(new Float32Array(vertices.length*4),4)
  const a = new BufferAttribute(new Float32Array(vertices.length*3),3)
  const b = new BufferAttribute(new Float32Array(vertices.length*3),3)
  let sdef=0, qdef=0
  for (const [i,v] of vertices.entries()) {
    if (v.type===4) { center.setW(i,4); qdef++; continue }
    if (v.type!==3) continue
    sdef++
    // Three's left-to-right conversion covers positions, not SDEF fields.
    const [pivot,r0,r1]=v.sdef
    center.setXYZW(i,pivot[0],pivot[1],-pivot[2],3)
    for(let j=0;j<3;j++){
      const mean=r0[j]*v.skinWeights[0]+r1[j]*v.skinWeights[1]
      const sign=j===2?-1:1
      a.array[i*3+j]=sign*(pivot[j]+.5*(r0[j]-mean))
      b.array[i*3+j]=sign*(pivot[j]+.5*(r1[j]-mean))
    }
  }
  mesh.geometry.setAttribute('mwCenter',center)
  mesh.geometry.setAttribute('mwRadiusA',a)
  mesh.geometry.setAttribute('mwRadiusB',b)
  for(const mat of mesh.material){
    mat.vertexShader=declarations+mat.vertexShader
      .replace('#include <skinnormal_vertex>',normals)
      .replace('#include <skinning_vertex>',positions)
  }
  return 'SDEF '+sdef+' / QDEF '+qdef
}
