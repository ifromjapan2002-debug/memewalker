# Human-reference walking

The default walk for imported humanoids and the built-in VRM character is an
original, leg-length-adaptive procedural gait. It is not a replay or export
of a recorded person's full-body animation.

## Measurement reference and credits

OpenSim's experimental-marker inverse kinematics tutorial example
[subject01_walk1_ik.mot](https://github.com/opensim-org/opensim-core/blob/main/OpenSim/Examples/Plugins/AnalysisPluginExample/TestPlugin/subject01_walk1_ik.mot)
(Git blob `e0a5740045d6dd60b95e61095215b266dfa9daa0`), copyright (c)
2005–2017 Stanford University and the Authors, is available in the OpenSim core
repository with its [Apache 2.0 license](https://github.com/opensim-org/opensim-core/blob/main/LICENSE.txt)
and [NOTICE](https://github.com/opensim-org/opensim-core/blob/main/NOTICE).
See the [OpenSim tutorial](https://github.com/opensim-org/opensim-models/blob/master/Tutorials/doc/Tutorial%2B3%2B-%2BScaling%252C%2BInverse%2BKinematics%252C%2Band%2BInverse%2BDynamics.html)
for the experimental-marker inverse kinematics workflow. The [ground-reaction
force example](https://github.com/opensim-org/opensim-models/blob/master/Pipelines/Gait2392_Simbody/subject01_walk1_grf.mot)
was consulted to locate left foot contacts (approximately 1.250 and 2.463
seconds using a 30 N vertical-force threshold). No original recording,
OpenSim model, executable or third-party mesh is distributed in Meme Walker.

Processing: select the 1.250–2.463 s interval (end exclusive), normalize the
time to one stride, and fit a constant plus sine/cosine pairs by least squares.
Use harmonics 2 and 4 for pelvis height and tilt; 1 and 3 for lateral position,
pelvis list/rotation and lumbar bending/rotation. Remove the fitted constant,
round coefficients and map the OpenSim forward/up/right frame to Meme Walker
left/up/forward; divide translation by an approximate .90 m reference leg
length. The resulting fitted quantities in `walk-profile.js` are symmetric
and periodic. They are adapted to the avatar's leg length, joint hierarchy
and reachable foot targets. Thorax angles are blends of the measured pelvis
and relative lumbar angles; arm swing, heel/toe rotation, stride and
transition curves are authored approximations rather than recorded upper-body
motion. The data represent one illustrative trial, not all people.

OpenSim references: Delp et al., IEEE Transactions on Biomedical Engineering
(2007); Seth et al., Procedia IUTAM (2011). The existing Apache 2.0 license
text and OpenSim acknowledgement appear in THIRD_PARTY_NOTICES.md.

## Runtime and limits

- Use distance-driven gait phase, preserving travel speed, user scale,
  manual control and follow behavior. Use absolute actor-frame pelvis and
  thorax rotations. Recalculate each thigh's socket before two-link IK.
- Where the rig has a plausible forward toe bone, heel/flat/toe ground
  contact pivots are estimated from the neutral foot geometry. Other bones
  retain the previous planted-ankle constraint. This is an approximation:
  imported footwear and missing/nonstandard toe mapping are not guaranteed.
- Bound the pelvis by leg reach with headroom, preserving continuous
  derivatives and preventing snap into straight knees. Start/stop blends
  solve the intermediate feet again and prevent estimated sole penetration.
- The demo robot's original gait and run motion are unchanged, and imported
  VMD/VRMA and AI motions retain control of their own animation tracks.
- Verified fixture VRM 0.x/1.0 and built-in generated VRM at desktop test
  cadence. Native phone rendering/framerate, physical fabric behavior,
  diverse imported PMX/VRM shoes and turning on actual AR surfaces still need
  device validation. The fitted motion does not represent a medical gait
  simulation.
