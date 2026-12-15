# Creator anatomy: CC0-derived body profile

The optional body profile "自然な人体" is an incremental replacement of the existing clothed torso, sleeve, trousers and hand geometry. It does not replace the existing avatar editor, facial morphs, VRM encoder or motion pipeline. Saved records without bodyProfile use legacy mode (0); new mode is 1. The new adult preset starts at 160 cm, 6.5 heads. It is not a completed official heroine.

## Provenance and licence

- Source: https://github.com/makehumancommunity/makehuman/blob/a8bc2d54ff0ac92e78ff71431b1023eda42bf482/makehuman/data/3dobjs/base.obj
- Blob SHA-1: `d26635e9326e3cca30778fd7b9c00062b03cce09`. 19,158 vertices including helpers; 13,378 faces in the body group.
- Licence: https://github.com/makehumancommunity/makehuman/blob/a8bc2d54ff0ac92e78ff71431b1023eda42bf482/LICENSE.md and https://github.com/makehumancommunity/makehuman/blob/a8bc2d54ff0ac92e78ff71431b1023eda42bf482/LICENSE.ASSETS.md (CC0 1.0 Universal for core graphical assets, separate from AGPL program logic). The OBJ header explicitly identifies the asset as CC0.
- Extraction: intersect the body-group polygon edges with nine horizontal planes at Y=0.35, 0.75, 1.1, 1.5, 2, 2.5, 3, 3.5, 4. Cast 32 evenly spaced radial rays from X=0, Z=0.65 and select nearest positive intersection. Normalize X by 1.738, Z by subtracting 0.4 and dividing by 1.3. Only these 288 cross-section points are included in creator-anatomy.js. No full mesh, genital helpers, third-party textures, weights or program code are distributed. No online fetch at runtime.
- The original CC0 data may be reused, modified, redistributed and included in generated models. This does not grant rights to unrelated project-original assets or third-party files.

## Scope and limits

This is not a full MakeHuman rig or a continuous full-body skin. The torso is a connected ring mesh resampled from the actual CC0 anatomy, stylized and adapted to the existing T-pose bone hierarchy; shoulder transition, limbs and hands remain original procedural geometry. The new hands have all 30 VRM finger joints. Motion of individual digits, clothing fit, seated penetration, visual quality and device performance require separate evaluation. Existing body mode remains selectable; no storage key migration or new dependencies. SiroinoSotai is a candidate for a full-body asset; download requires BOOTH login, so it is not included.

## Connected garment profile (2)

The new optional 一体型 profile uses a single indexed garment surface for the torso, sleeves and trousers. Shoulder openings are stitched to sleeve rings; both leg loops share a crotch bridge. The topology regression verifies connectedness, consistent winding and the expected five open boundaries (neck, two cuffs and two ankles). Neck, shoes, hands, face, hair and trim remain separate meshes/regions. Skinning transitions across chest/arm, hip/thigh, elbow and knee. The old body modes and their saved identifiers remain unchanged. This is a clothed-body topology, not a fully welded bare human body or a cloth simulation; visual fit and device performance remain to be verified.

The shoulder transition was adjusted after an actual Chromium front-view render revealed raised shoulder tips and small visible underarm artifacts. The first sleeve sections use the outlet phase and gentler chest-to-arm weights. A fitted tailored jacket option adds projected shirt and lapel panels. These changes still need visual inspection after the new CI run; no claim is made that all intersections are eliminated.

## Adult proportions and fitted footwear

The connected body (profile 2) now has a lower shoulder line, neck clearance, a sloped collar, independent chest/waist/hip adjustment, smaller hands, updated hip joint spacing and optional loafers. Old profile IDs, clothing IDs and storage key are unchanged; saved records missing new fields default to 100. Existing profile 2 geometry is intentionally refined; saved parameters are not overwritten. The new controls only change profile 2. The visual workflow logs and saves front, side, back, face, seated and dance images. A fully separate anatomical skin, skirt and complete cloth collision handling are not yet implemented.

After reviewing all six rendered views, a second adjustment increased the lower armhole's upper-arm influence and tessellated the jacket's projected shirt/lapels/ribbon into small cells. The previous render showed the large flat panels disappearing into the chest surface; the new surface follows the projected garment contour rather than bridging its curved edges. The shoulder shape remains an iterative approximation; visual verification is required.

## Independent body and skort (profile 3)

The opt-in heroine prototype derives a connected skin core and separate Jacket, Bottom, Socks, Skort, Hair, Face and Wardrobe surfaces from shared rig/topology. Body includes separate neck and hand geometry; head, fingers and feet are not yet welded into a single manifold. The core skin is inset beneath clothes with the same weights; exposed thighs retain the core shape. The skort has independently skinned shorts plus a double-wall 24-pleat skirt with hip/thigh weights. No dynamic skirt collision is claimed. The new profile uses standard VRMC_materials_mtoon on solid skin and cloth surfaces; vertex-colored facial and hair details retain glTF PBR because VRM 1.0 MToon ignores vertex colors. Existing saved profile IDs remain unchanged. No third-party assets added.

### Visual review follow-up

The first seven-view render of the separate heroine showed washed-out MToon skin, tiny clothing artifacts at the shoulders, and a ragged skirt hem during sitting. Skin now uses the same vertex-colored PBR path as the face (MToon remains on jacket, shorts, socks and skirt). Covered core vertices have a larger inward clearance. The skirt hem has shallower pleats and a continuous three-bone hip/left thigh/right thigh blend across front and back. This does not guarantee collision-free cloth. Hair locks overlap more closely. The new render must be reviewed before asserting visual improvement.

### Refined heroine visual iteration

The latest profile-3 iteration replaces the spherical eye surfaces with a sampled almond aperture, curved iris layers clipped to the lid, slimmer jaw, stronger nose bridge and softer blush. Long hair uses overlapping strands and integrated highlight colors; its spring radius/stiffness are reduced to test a closer drape. Cloth MToon values are adjusted; the skort is slightly shorter and wider, with smoother pleats and earlier thigh weighting. This is a skeletal fit refinement, not collision detection. Existing legacy profiles remain unchanged except cloth MToon settings used only by profile 3. Visual review and regression tests are required.

### Continuous rear hair and pose-space skort fitting

Profile 3 long hair now uses an original double-sided continuous shell with integrated longitudinal grooves, weighted from head to chest, rather than independent rear spikes. Side locks retain springs. The eye layers project less from the face, and nose and chin profile are adjusted. The generated skort carries versioned extras; the shared actor applies a bounded vertex projection against two tapered thigh capsules after VRM pose and spring updates when physics is enabled. It resets to the original mesh with physics disabled. This is approximate collision mitigation inside Meme Walker, not a portable VRM cloth extension or full cloth simulation; other viewers only receive the base skinning. It does not prove no mesh intersections, and mobile cost requires real-device profiling. Existing external models without the metadata are unaffected.

### Welded hair crown and sculpted facial relief

The original long-hair profile 3 now has a single closed crown/rear shell sharing boundary vertices, with longitudinal relief and irregular curved hem. The front/side locks remain separate. Facial eye sockets, cheekbones, lips and chin use continuous relief on the face and the same projection for details. Jacket adds projected lapel/pocket seam geometry. Skort correction smooths neighboring displacements in bind space, accepting only changes that do not worsen each sampled capsule distance. This is still approximate collision correction and not a guarantee against intersections or a mobile performance measurement.

## Fixed source-derived head basis (opt-in)

- Source revision: `a8bc2d54ff0ac92e78ff71431b1023eda42bf482` of https://github.com/makehumancommunity/makehuman .
- Source mesh: `makehuman/data/3dobjs/base.obj` blob `d26635e9326e3cca30778fd7b9c00062b03cce09`.
- Source shape data: `makehuman/data/targets/head/head-oval.target` blob `66d8131706f7a95b763171c336801a76710f2971`; `head-round.target` blob `86cde92780be65f10c267f2bee96ba3a1f1f4542` in the same directory.
- All three files explicitly state CC0. See pinned LICENSE.md and LICENSE.ASSETS.md in the provenance section above. Only graphical data is used; no AGPL implementation code or third-party VRoid/PMXEditor assets are included.
- `tools/build-creator-head.mjs` verifies the source Git blob hashes and generates fixed triangulated neutral positions plus a regular field of artist-derived facial relief and transferred oval/round offsets. The body-group polygons of the head region are sampled by barycentric front projection, with smoothing/clamping at holes and an original stylized envelope for hair/eye compatibility. This is a resampled hybrid retopology, not the full original MakeHuman topology, texture or rig. Source head triangle count: 8136; output head vertices: 6776; triangles: 13376.
- The new `faceBasis=1` mode (independent body only) selects the fixed asset. Signed `faceShape` blends the transferred targets, including projected eye/mouth attachments. Existing facial sliders still use VRM morphs, and old saved records default to the previous basis. No server download is needed. Hair and skirt parameters are optional and default to 100. Rear hair length/volume affects long style only; side length affects short/flowing locks, not braids. Clothing fit still uses the existing shared rig and separate layers; it is not a full garment library or a cloth simulation.
- Design references: VRoid Hair Editor public manual (https://vroid.pixiv.help/hc/en-us/articles/360012339194-Hair-Editor), Blender relative shape keys (https://docs.blender.org/manual/en/5.2/animation/shape_keys/introduction.html), public PMX format description (https://gist.github.com/Binsk/3bfd792e2dd4aa9cd6bb45dd05c0727e). These are functional references only, not copied software or UI assets. VRoid normal creator assets are not licensed for arbitrary third-party character generators by default (https://vroid.pixiv.help/hc/en-us/articles/4405813333657-Can-I-use-the-models-created-with-VRoid-Studio-Stable-Ver-for-commercial-purposes).
- Visual quality is experimental and must be compared with the previous preset. An anime artist-authored full-body base with rig-compatible garments and individual hair control points remains a later stage.
