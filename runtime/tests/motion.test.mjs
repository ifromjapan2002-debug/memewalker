import test from 'node:test';
import assert from 'node:assert/strict';
import { Box3, Group, Vector3 } from 'three';
import { createDemo, createDriver } from '../src/motion.js';
import { stride } from '../src/stage.js';

const position = (a,name) => a.root.getObjectByName(name).getWorldPosition(new Vector3());
const close = (a,b,tol=1e-5) => assert.ok(Math.abs(a-b)<tol, a+' vs '+b);
const near = (a,b,tol=1e-5) => close(a.distanceTo(b),0,tol);

test('Original skinned actor stands one unit tall, faces +Z and releases resources',()=>{
  const a = createDemo();
  const size = new Box3().setFromObject(a.root);
  close(size.min.y,0); close(size.max.y,1);
  assert.ok(position(a,'leftHand').x>0);
  let disposed=0;
  a.body.traverse(b=>{
    if (!b.isMesh) return;
    b.geometry.addEventListener('dispose',()=>disposed++);
    b.material.addEventListener('dispose',()=>disposed++);
  });
  a.dispose();
  assert.equal(disposed,2);
});

for (const run of [false,true]) for (const height of [.25,1.65,4]) {
  test((run?'Run':'Walk')+' planted feet stay fixed at '+height+' m through 3 cycles',()=>{
    const a = createDemo(), yaw=.64, dt=1/120;
    a.root.position.set(3,.25,-1);
    a.root.scale.setScalar(height);
    a.root.rotation.y=yaw;
    const driver = createDriver(a);
    assert.equal(driver.legs,2);
    const feet=['leftFoot','rightFoot'], last=[null,null], planted=[0,0];
    let distance=0, peak=0;
    const strideLength=.422*(run?2.45:1.74);
    while (distance<3*strideLength) {
      const delta = stride(0,1,yaw,run,height,dt);
      a.root.position.x+=delta.x;
      a.root.position.z+=delta.z;
      distance+=delta.distance;
      driver.pose({action:run?'run':'walk',dt,distance});
      for (let side=0; side<2; side++) {
        const p = position(a,feet[side]);
        const lift = (p.y-.25)/height-.054;
        assert.ok(lift>=-1e-5);
        peak=Math.max(peak,lift);
        const phase = (distance/strideLength+(run?.195:.3)+side*.5)%1;
        if (phase < (run?.39:.6)) {
          close(lift,0);
          if (last[side]) near(p,last[side],height*1e-5);
          planted[side]++;
          last[side]=p;
        } else last[side]=null;
      }
    }
    assert.ok(planted.every(n=>n>70));
    assert.ok(peak>(run?.13:.05));
    a.dispose();
  });
}

test('Seating and standing maintain contact throughout the blend; pelvis aligns to seat',()=>{
  const a=createDemo(), driver=createDriver(a);
  driver.pose();
  const standing=position(a,'hips').y;
  for(const action of ['sit','idle','squat','idle']) {
    for(let i=0;i<48;i++) {
      driver.pose({action,time:i/60,dt:1/60});
      for(const name of ['leftFoot','rightFoot']) close(position(a,name).y,.054);
    }
    if(action==='sit') {
      close(position(a,'hips').y,driver.seatHeight+.096*.422);
      close(position(a,'rightLowerLeg').y,position(a,'hips').y);
      close(position(a,'leftFoot').z,position(a,'leftLowerLeg').z);
    }
    if(action==='idle') close(position(a,'hips').y,standing,.005);
  }
  a.dispose();
});

test('Gesture sequence reaches distinct key poses and returns to the imported rest pose',()=>{
  const a=createDemo(), driver=createDriver(a);
  const hand = position(a,'rightHand');
  for(const action of ['idle','wave','bow','jump','clap','cheer','dance','sleep']) {
    const t=action==='bow'?.8:action==='clap'?0:.45;
    driver.pose({action,time:t,dt:1});
    a.root.updateMatrixWorld(true);
    const bb = new Box3().setFromObject(a.root,true);
    assert.ok(bb.min.y>-.001);
    const right=position(a,'rightHand'), left=position(a,'leftHand');
    if(action==='wave') assert.ok(right.y>left.y+.28);
    if(action==='bow') assert.ok(position(a,'head').z>.11);
    if(action==='jump') assert.ok(bb.min.y>.15);
    if(action==='clap') assert.ok(right.distanceTo(left)<.08);
    if(action==='cheer') assert.ok(Math.min(right.y,left.y)>.9);
    if(action==='sleep') assert.ok(bb.max.y<.3);
  }
  driver.reset();
  near(position(a,'rightHand'),hand);
  a.dispose();
});

test('Japanese bone names and asymmetric bind offsets support a complete two-chain pose',()=>{
  const a=createDemo();
  const labels=['下半身','上半身','頭'];
  for(const prefix of ['左','右']) {
    for(const name of ['腕','ひじ','手首','足','ひざ','足首']) labels.push(prefix+name);
  }
  const mesh = a.body.children[0];
  mesh.skeleton.bones.forEach((b,i)=>b.name=labels[i]);
  a.mesh = mesh;
  const reset = a.resetPose;
  let calls=0;
  a.resetPose = () => {
    reset(); calls++;
    a.root.getObjectByName('左ひじ').position.y-=.04;
    a.root.getObjectByName('左足首').position.y-=.01;
  };
  const driver=createDriver(a);
  assert.equal(driver.arms,2);
  assert.equal(driver.legs,2);
  driver.pose({action:'wave',time:.2});
  assert.ok(position(a,'右手首').y > position(a,'左手首').y+.28);
  const first = position(a,'左足首');
  a.root.getObjectByName('左足').rotateX(1);
  driver.pose({action:'wave',time:.2});
  near(position(a,'左足首'),first);
  assert.equal(calls,3);
  a.dispose();
});

test('Landmark retarget uses normalized humanoid joints, preserves bone length and heading',()=>{
  const a=createDemo();
  const lookup = new Map();
  a.body.traverse(b=>{if(b.isBone) {lookup.set(b.name,b); b.name='raw'+b.name;}});
  a.vrm={humanoid:{getNormalizedBoneNode:key=>lookup.get(key)}};
  const d=createDriver(a), landmarks=Array.from({length:33},()=>({x:0,y:0,z:0,visibility:1}));
  for (const [j,s] of [[0,1],[1,-1]]) {
    landmarks[11+j]={x:.19*s,y:.52,z:0};
    landmarks[13+j]={x:.24*s,y:.52+s*.29,z:.06};
    landmarks[15+j]={x:.25*s,y:.52+s*.55,z:.12};
    landmarks[23+j]={x:.12*s,y:0,z:0};
    landmarks[25+j]={x:.12*s,y:-.43,z:0};
    landmarks[27+j]={x:.12*s,y:-.84,z:0};
  }
  for(const p of landmarks) { const x=p.x; p.x=p.z; p.z=-x; }
  d.pose({action:'ai',ai:{landmarks,root:{x:.35,y:0,z:0}}});
  const left=position(a,'rawleftHand');
  assert.ok(left.y>position(a,'rawrightHand').y+.46);
  close(left.distanceTo(position(a,'rawleftLowerArm')),.14);
  close(position(a,'rawhips').x,.35);
  close(position(a,'rawrightFoot').y,.054);
  assert.ok(position(a,'rawleftFoot').z<position(a,'rawrightFoot').z);
  a.dispose();
});

test('Missing rig or incomplete landmarks do not corrupt the anchor',()=>{
  const root=new Group(),body=new Group(); root.add(body);
  const d=createDriver({root,body});
  assert.equal(d.arms,0);
  assert.equal(d.legs,0);
  for(const action of ['wave','sit','ai']) {
    d.pose({action,time:.35,dt:.01,ai:{landmarks:[]}});
    root.updateMatrixWorld(true);
    assert.ok(body.matrixWorld.elements.every(Number.isFinite));
    near(root.position,new Vector3());
  }
});

test('Low and high seats retain pelvis contact, short legs dangle without stretch',()=>{
  const actor=createDemo(),driver=createDriver(actor)
  for(const seat of [.16,.26,.34,1.8]){
    driver.pose({action:'sit',seat,dt:1})
    close(position(actor,'hips').y,seat+.096*.422)
    const ankle=position(actor,'leftFoot')
    if(seat<1)close(ankle.y,.054)
    else assert.ok(ankle.y>1)
    close(ankle.distanceTo(position(actor,'leftLowerLeg')),.206,.015)
  }
  actor.dispose()
})

test('Imported humanoid idle styles are distinct and finite; gestures maintain floor contact',()=>{
  const a=createDemo(); a.kind='mmd'; const d=createDriver(a);
  const poses=[];
  for(let style=0;style<6;style++){d.reset();d.pose({action:'idle',time:2.4,style,dt:1});poses.push(position(a,'rightHand').toArray().map(v=>v.toFixed(5)).join(','));}
  assert.equal(new Set(poses).size,6);
  for(const action of ['walk','kiss','pat']){d.reset();d.pose({action,time:1.1,dt:1,distance:.2,gaze:new Vector3(0,1,2)});a.root.updateMatrixWorld(true);assert.ok(a.body.matrixWorld.elements.every(Number.isFinite));}
  a.dispose();
});
