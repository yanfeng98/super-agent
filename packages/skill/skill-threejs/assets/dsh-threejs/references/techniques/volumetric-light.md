# Volumetric light

Volumetric light is atmosphere: shafts through a canopy, haze in a valley, glow
around a sun. It is a post-process over the scene's geometry, so it comes after the
world reads correctly, never before.

## Order of work

1. Fix the sun or key light direction first. Every volumetric decision is relative to
   it, and changing it later invalidates every baked or tuned value.
2. Add depth and distance fog before any shafts. Fog alone usually carries most of the
   atmosphere, at a fraction of the cost.
3. Add shafts as a screen-space pass over the depth buffer: march a small number of
   steps toward the light and accumulate occlusion. Keep the step count a fixed
   constant.
4. Modulate the result with the scene's own light colour and exposure, so the shafts
   belong to the lighting rather than sitting on top of it.

## Rules

- **Bounded marches.** Fix the number of steps and the maximum distance. An unbounded
  march is the usual cause of a showcase that drops frames when the camera looks at
  the sun.
- **No shafts without geometry to cut them.** Volumetric light is visible only where
  something occludes it; a shaft with nothing in front reads as a smear.
- **Separate pass, separable tuning.** Keep the parameters together so the look can be
  turned down or off without touching the world.
- **Verify at exposure extremes.** Check a frame facing the light and one facing away;
  a pass tuned only for one direction blows out the other.

## Check before moving on

Render with the volumetric pass disabled and compare. If the scene reads as well
without it, the pass is decoration: keep it off by default.
