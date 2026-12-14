// Original mechanical mascot. All pieces share one skinned draw call and material.
import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

export function createDemo() {
  const root = new T.Group(), body = new T.Group();
  const bones = [], pieces = [], eyes = new Set();
  const shell = 0xf6f2e3, dark = 0x1e3046, sea = 0x11acaa, amber = 0xff722d;
  const box = (x,y,z,r) => new RoundedBoxGeometry(x,y,z,1,r);
  const ball = (x,y=x,z=x) => new T.SphereGeometry(1,12,8).scale(x,y,z);
  function joint(parent, name, x,y,z=0) {
    const bone = new T.Bone();
    bone.name = name;
    parent?.add(bone);
    bone.position.set(x,y,z);
    bones.push(bone);
    return bone;
  }
  function part(bone, shape, color, x=0, y=0, z=0) {
    const g = shape.index ? shape.toNonIndexed() : shape;
    if (g !== shape) shape.dispose();
    g.deleteAttribute('uv');
    bone.updateWorldMatrix(true,false);
    g.translate(x,y,z).applyMatrix4(bone.matrixWorld);
    const n = g.attributes.position.count, k = bones.indexOf(bone);
    const rgb = new T.Color(color), colors = new Float32Array(3*n);
    const ids = new Uint16Array(4*n), weights = new Float32Array(4*n);
    for (let i=0; i<n; ++i) {
      rgb.toArray(colors,i*3);
      ids[i*4] = k;
      weights[i*4] = 1;
    }
    g.setAttribute('color',new T.BufferAttribute(colors,3));
    g.setAttribute('skinIndex',new T.BufferAttribute(ids,4));
    g.setAttribute('skinWeight',new T.BufferAttribute(weights,4));
    pieces.push(g);
  }

  const hips = joint(null,'hips',0,.476);
  part(hips, box(.19,.084,.129,.037), dark);
  part(hips, box(.192,.052,.132,.022), sea,0,.01);
  const spine = joint(hips,'spine',0,.046);
  part(spine,ball(.093,.097,.069),dark,0,.046);
  part(spine,box(.218,.17,.146,.055),shell,0,.12);
  part(spine,box(.105,.055,.018,.009),sea,0,.133,.071);
  part(spine,box(.052,.012,.01,.005),shell,0,.133,.079);
  part(spine,box(.125,.155,.072,.028),amber,0,.122,-.09);
  part(spine,ball(.044,.067,.044),dark,0,.218);
  const head = joint(spine,'head',0,.243);
  part(head,box(.283,.235,.216,.083),shell,0,.1175);
  part(head,box(.239,.13,.095,.047),dark,0,.115,.068);
  for (const s of [1,-1]) {
    part(head,box(.026,.052,.009,.004),0x88fff1,.05*s,.113,.117);
    eyes.add(pieces.at(-1));
    part(head,ball(.025,.056,.05),sea,.14*s,.116);
    part(head,ball(.015,.027,.024),amber,.155*s,.116);
    const side = s > 0 ? 'left' : 'right';
    const arm = joint(spine,side+'UpperArm',.13*s,.161);
    part(arm,ball(.05),sea);
    part(arm,box(.126,.066,.068,.026),shell,.085*s);
    const elbow = joint(arm,side+'LowerArm',.151*s,0);
    part(elbow,ball(.037),dark);
    part(elbow,box(.117,.079,.079,.03),shell,.072*s);
    part(elbow,box(.028,.077,.078,.014),amber,.12*s);
    const hand = joint(elbow,side+'Hand',.14*s,0);
    part(hand,ball(.05,.039,.036),dark,.025*s);
    part(hand,ball(.026),dark,.014*s,0,.03);
    const thigh = joint(hips,side+'UpperLeg',.06*s,0);
    part(thigh,box(.094,.185,.105,.04),shell,0,-.107);
    const shin = joint(thigh,side+'LowerLeg',0,-.211);
    part(shin,ball(.049),dark);
    part(shin,box(.088,.166,.097,.035),shell,0,-.114);
    part(shin,box(.091,.029,.1,.014),sea,0,-.152);
    const foot = joint(shin,side+'Foot',0,-.211);
    part(foot,box(.103,.083,.165,.035),sea,0,-.007,.029);
    part(foot,box(.105,.024,.17,.012),dark,0,-.042,.029);
  }
  const geometry = mergeGeometries(pieces);
  // Relative morphs close or arch the luminous eye strips, preserving the
  // single material and skin. Coordinates here are in the common bind pose.
  const blink = new T.BufferAttribute(new Float32Array(geometry.attributes.position.count*3),3);
  blink.name = 'blink';
  const happy = blink.clone();
  happy.name = 'happy';
  const line = head.matrixWorld.elements[13]+.113;
  let offset = 0;
  for (const part of pieces) {
    const positions = part.attributes.position;
    if (eyes.has(part)) {
      for (let i=0;i<positions.count;i++) {
        const y = line-positions.getY(i);
        const x = (Math.abs(positions.getX(i))-.05)/.013;
        blink.setY(offset+i,.91*y);
        happy.setY(offset+i,.78*y+.009-.016*x*x);
      }
    }
    offset += positions.count;
  }
  geometry.morphTargetsRelative = true;
  geometry.morphAttributes.position = [blink,happy];
  const mesh = new T.SkinnedMesh(geometry,new T.MeshStandardMaterial({
    vertexColors:true,roughness:.68,metalness:.08
  }));
  pieces.forEach(g => g.dispose());
  mesh.add(hips);
  mesh.bind(new T.Skeleton(bones));
  mesh.castShadow = true;
  mesh.frustumCulled = false;
  body.add(mesh);
  root.add(body);
  return {
    root,body,kind:'demo',
    resetPose() { mesh.skeleton.pose(); mesh.morphTargetInfluences.fill(0); },
    update() { body.updateMatrixWorld(true); },
    dispose() {
      mesh.skeleton.dispose();
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
  };
}
