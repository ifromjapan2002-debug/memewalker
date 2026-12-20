# Short-form dance extraction: quality pass

## Scope

The first release targets recognizable, simple, short solo dances, not
professional full-body mocap. Keep Pose Landmarker Lite, on-device inference
and the existing `mwpose/1` / VRMA pipeline. Do not include source footage
or require a server. Inference still samples at 15 Hz by default. The
compiler/reader accept 30 Hz as well for controlled comparison or imported
clips; 30 Hz is not a new extraction UI mode.

## Processing changes

- Record measured confidence before repairing missing frames. Short missing
  joint intervals (up to 0.6 s) interpolate in their parent's frame; longer
  intervals hold a measured relative pose and ease only near recovery.
  Missing intervals remain low-confidence estimates, and the preview/status
  flags prolonged elbow, wrist, knee and ankle losses. Reject a clip with an
  entirely unobserved core limb joint; preserve the whole-body loss limit.
  Long misses are not recovered actual motion. Existing clips without the
  optional `quality.jointGaps` metadata still open.
- Replace the two-pass adaptive EMA with a symmetric one-step 3-tap filter
  whose neighbor weight falls with measured speed. Do not mix a confident
  point toward unreliable neighbors. Use measured reliable median lengths
  to normalize limb segments.
- Infer bounded wrist bend from the midpoint of the visible pinky and index
  base landmarks; do not infer individual finger movement or palm twist.
  Blend uncertain face/foot direction toward neutral. When an avatar has
  credible sole offsets (see Walking.md), ground the lowest rotated sole
  proxy rather than a fixed ankle height. These corrections also affect the
  shared AI retargeter used in VRMA baking; imported VMD/VRMA and walk/run
  logic are not changed.

## Real-video evaluation (desktop Chromium)

Permissioned test media; none of these two videos, their audio, or extracted
landmark files is distributed in the repository/installed app.

- Standing casual dance, 10.44 s, 25 Hz: Kampus Production,
  [Woman Dancing, Pexels #6940477](https://www.pexels.com/video/woman-dancing-6940477/),
  [Pexels License](https://www.pexels.com/license/). A local VP8 copy was
  resized to about 406 × 720 for testing, without audio.
- More difficult floor dance stress case: VincaniTV,
  [Demonstration of a 2-step](https://commons.wikimedia.org/wiki/File:Demonstration_of_a_2-step.webm),
  [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/). Source from
  YouTube confirmed by Wikimedia license-review bot. Used as a test only.

Use the checked/pinned Pose Landmarker Lite model and the same 3D measurements
for old/new processing. Compute direction differences between each of the
eight measured arm/leg segments and the processed segment on reliable
frames. This is **change relative to raw estimated landmarks, not an error
measurement against motion-capture ground truth**. Faster motion subset:
segment direction changed by more than 12 degrees from the prior measured frame.

| Case | Whole body frames | P90 angle change, old | P90 angle change, new | P90 fast subset, old → new |
|---|---:|---:|---:|---:|
| Casual dance 15 Hz | 157/157 | 3.80° | 1.00° | 6.06° → 1.30° |
| Floor dance 15 Hz | 92/92 | 5.69° | 1.05° | 9.01° → 1.13° |

Synthetic tests additionally check a 3 Hz arm swing retains >90% of raw
amplitude and a held wrist with ±6 mm alternating noise stays within 3 mm;
long occlusion is explicitly flagged and does not masquerade as measured.

On the built-in generated VRM, measure the minimum world Y of the two
estimated sole points per foot for each sample. Before this change, 157/157
casual-dance frames and 71/92 stress-case frames had an estimated sole
below -0.001 standing heights. After, 0/157 and 0/92 do. This is a bone-based
sole proxy, **not mesh-level clearance, planted-foot locking, or proof of
the accuracy of the source pose**.

The casual clip was also evaluated at 30 Hz (314/314, low confidence 0.3%);
15 and 30 Hz inference/seek took about 17.8 s and 35.3 s respectively in this
desktop software-rendered Chromium run. This is not a phone performance
measurement. Keep 15 Hz default until real device comparison warrants a
different choice. A local standalone browser harness using the actual
`openStudio()` module verified inference, save, reload, JSON/VRMA download,
delete and apply for the 15 Hz casual clip. The full app permissioned-video
smoke test is `npm run build` followed by
`node tests/studio-browser.mjs /path/to/permitted-video.mp4` from runtime.

Visual comparison of the original and the two rendered built-in VRM
animations is a QA artifact, not a bundled motion. Preserve attribution on
the private QA video. No proprietary choreography/character asset is
shipped. Next: validate on iPhone/Android and add true stationary-foot
locking if needed, improve difficult turns/side facing and low-confidence
segments; avoid expanding the first-release scope to professional capture.
