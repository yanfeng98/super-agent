# Likeness Maximization (Projection-First Pipeline)

Use this reference when the goal is maximum resemblance to a specific person or character in a single reference image, not a generic stylized character. This is the default high-likeness path for the `character` domain; `character/reconstruction.md` covers the fallback stylized/freehand path when the input is weak or the user accepts approximation.

Read section 5.8-5.10 of `docs/UPGRADE_PLAN.md` for the full spec this reference implements.

## Why Freehand Sculpting Cannot Reach High Likeness

Hand-authored primitives (capsules, spheres, blend shapes tuned by eye) can approximate proportions but cannot reproduce the exact geometry and surface information encoded in a photo. The two levers that actually move likeness are: (1) getting the mesh's shape and camera to align precisely with the photo, and (2) putting the photo's own pixels onto that mesh as texture. Everything else is secondary.

## Pipeline

### (0) Approve a multi-view turnaround first

Do not treat one supplied view as the default reference set. For a character or complex prop,
establish and user-approve `front`/`profile`/`rear` (plus `head-front`/`head-side` and hand
details when they matter) in `reference-set.json` (`grimoire/intake/reference_set.md`). Views
may come from the user or be generated with `threejs-image-generator`; generated or derived
views are `inferred` with confidence, hidden regions carry inferred confidence, and absent
required views are declared missing with confidence. Show the views and get explicit user
confirmation (`approve --approved-by USER --user-confirmed`) before reconstructing. With fewer
than two approved observed views or missing required views the set is a `plausibility-check`,
not measurement evidence. Compare each branch against its matching approved view (head to
head front/side, hair to the corresponding view, outfit to the dressed view) at the same view,
camera, pose and scale using `forge/stage4_review/matching_view_review.py`.

### (a) Fit named controls into a parametric template

Start with named, unit-bearing controls rather than blind coordinate tweaks:
`forge/stage2_spec/named_controls.py init` writes the canonical 9-control set (`height` in mm;
`headHeight`, `shoulderWidth`, `chestDepth`, `waistHipRatio`, `hipWidth`, `legLength`, `faceWidth`,
`noseLength` in percent), each with bounds, default and a lock flag. Lock the quantities already
confirmed by the approved reference before fitting. `new_sculpt_spec.py --controls controls.json`
derives `preSpecAssessment.anatomy` proportions, millimetre measurements and face landmarks from
the controls and drives the code-generated humanoid template's torso, head, chest depth, waist and
nose geometry; `validate_sculpt_spec.py` refuses controls that do not match the derived anatomy.

Then generate the continuous parametric humanoid/face template with `forge/stage2_spec/parametric_humanoid.py` — a head-unit-parameterized body plus a morphable face with one shared vertex/face/UV buffer, 4-influence skin weights over 17 bones, the 19 canonical landmark anchors and four relative facial morph targets (`jawOpen`, `blink`, `smile`, `browRaise`). Optional face controls refine `jawWidth`, `cheekboneWidth`, `eyeSpacing`, `eyeLine`, `noseBase`, `mouthLine`, `noseProtrusion`, `browRidge` and `jawDepth`. This stays procedural: the template is code-generated and parameter-driven, never a downloaded art asset or external template weights. `new_sculpt_spec.py --character --parametric-template [--controls fitted-controls.json] [--face-controls face-controls.json]` replaces the primitive component tree with this single continuous component and derives `rig.bones` from its skeleton; `character_control_fit.py` fits the same landmark and profile math used by the generator.

Fit template parameters (shape, pose, expression) by minimizing reprojection error between template landmarks and the observed 2D landmarks from `stage1_intake/extract_landmarks.py` — the SMPLify-X idea. Do not hand-place vertices; solve for parameters that make the template's projected landmarks match the image landmarks. `forge/stage4_review/character_control_fit.py` does the named-control step: it reads the `landmarks2d.points` scaffolding written by `extract_landmarks.py`, uses the matched camera from `solve_camera_pose.py`, measures front/side silhouette gaps in bands from the feet, and runs bounded ± probes on unlocked controls while protecting the body regions a control must not disturb (`grimoire/build/analysis_by_synthesis_fitting.md`). Record the before/after values and scores from its report, then re-apply the fitted controls to the spec before rebuilding. A single view remains a plausibility check, not measurement evidence.

### (b) Camera match

Estimate and store focal length, FOV, and orientation for the reference photo (`forge/stage1_intake/solve_camera_pose.py`, emits a `referenceCamera` spec block). The render camera must match this so:

- the review screenshot can be pixel-overlaid against the source photo
- the texture projection in step (d) lands correctly

Without a matched camera, projected texture will misalign the moment the model is viewed from any angle other than the accidental one it was authored at.

### (c) De-light before treating the photo as albedo

A raw photo bakes in shadows, highlights, and ambient occlusion from whatever light was present when it was taken. Using it directly as albedo means the projected texture fights the new scene's lights. Run a de-lighting pass (`forge/stage1_intake/delight_albedo.py`) — high-pass/overlay neutralization at minimum, an AI delighter equivalent if available — to recover a neutral base color, then derive roughness/normal/AO independently. Treat "album must be free of baked lighting" as a hard requirement, not a nice-to-have.

### (d) Project and bake

Solve projective/camera-projection texturing from the matched camera (Three.js `ShaderMaterial`, or the `three-projected-material` approach) to map the de-lit reference onto the fitted mesh, then bake the result into the mesh's UVs (`forge/stage3_build/bake_projected_texture.py`, stdlib PNG) for the visible (front) side.

### (e) Infer unseen regions, flag confidence

Back/sides are not observed when only the front view was supplied. Options, in order of preference
while building the reference set:

1. request an approved additional view (`request-input`: front/profile/rear or head details) —
   always try this first for a real person; record the turnaround in `reference-set.json`
2. if the user accepts a generated turnaround, generate side/back views with
   `threejs-image-generator`, mark them `inferred` with confidence, and get user approval
3. mirror the front texture across the body's symmetry plane where anatomically valid (works
   reasonably for faces, poorly for asymmetric hair/clothing)
4. palette-continue from the nearest observed edge as a last resort

Every inferred view, hidden region and missing view gets its own `inferred: true` and confidence
score, with a note of which strategy produced it. Never silently present an inferred back as if
it were observed. A single-view or incomplete set is only a `plausibility-check`, not measurement
evidence.

### (f) Rig for deformation

Emit a `SkinnedMesh` with a joint skeleton for the body plus morph targets/blend shapes for facial expression, exportable as glTF. Keep topology predictable (retopologized, evenly quaded around the face) so blendshapes deform cleanly. Expose skeleton and morph channels through `root.userData.sculptRuntime`.

## Part-Specific Notes (stylized-to-realistic dial)

Same recipes as `character/reconstruction.md`, dialed toward realism: skin keeps the warm-base/soft-roughness/rim-light approximation (true SSS is out of scope); hair still prefers stylized clumps over strand geometry — a single image cannot supply real hair microstructure, so do not oversell hair likeness; eyes get the glossy-sphere-plus-iris-decal treatment with a correct catchlight, which reads as more "alive" than raw geometric accuracy.

## Honesty Note

State plainly, every time this pipeline runs: a single image cannot yield a guaranteed 100 percent
likeness. Back/sides, occluded geometry, and true skin/hair microstructure are not observable from
one photo. This pipeline maximizes likeness through an approved multi-view reference set, parametric
fit + photo projection + de-lighting + camera match, matching-view branch comparison, and per-region
confidence; it requests additional views whenever the subject is a real person and fidelity
matters. Never claim "100 percent match" or "measurement evidence" from a single view — report
confidence per region and the evidence mode instead.

An optional, explicitly-flagged `generativeAssist` mode (importing an external image-to-3D base mesh, e.g. TRELLIS/Tripo/Hunyuan3D/Rodin) sets the realistic ceiling higher (~80-95 percent front-face shape accuracy per current generators) but is non-procedural and never the silent default — see UPGRADE_PLAN.md section 5.9.

## Sources

- [Expressive Body Capture: SMPL-X / SMPLify-X (arXiv 1904.05866)](https://arxiv.org/pdf/1904.05866)
- [SMPLify-X overview (EmergentMind)](https://www.emergentmind.com/topics/smplify-x)
- [Playing with Texture Projection in Three.js (Codrops)](https://tympanus.net/codrops/2020/01/07/playing-with-texture-projection-in-three-js/)
- [three-projected-material (GitHub)](https://github.com/marcofugaro/three-projected-material)
- [three.js morph targets - face example](https://threejs.org/examples/webgl_morphtargets_face.html)
- [TexDreamer: high-fidelity 3D human texture (arXiv 2403.12906)](https://arxiv.org/pdf/2403.12906)
- [Delight AI - Adobe Substance 3D Sampler](https://helpx.adobe.com/substance-3d-sampler/filters/tools/delight-ai-powered.html)
- [De-Lighting 3D Scans (Sketchfab community)](https://sketchfab.com/blogs/community/de-lighting-3d-scans-in-unity-by-pete-mcnally/)
- [Character Turnaround Guide (spines.com)](https://spines.com/character-turnaround/)
- [How to Create a 3D Character Model Reference (Coohom)](https://www.coohom.com/article/how-to-create-a-3d-character-model-reference)
- [Best AI 3D Model Generators 2026 (TRELLIS vs Meshy vs Tripo vs Hitem3D)](https://trellis2.app/blog/best-ai-3d-model-generator)
- [7 Image-to-3D AI Generators, July 2026 (Vitalify)](https://www.vitalify.asia/en/blog/generative-ai/ai-image-to-3d-generators-comparison)
- [How To Deploy Image-To-3D Models In Three.js (Threedium)](https://threedium.io/create/3d-models/platform/threejs)
