# LOD and impostors

A world that reads as vast cannot draw every object at full detail; level of detail
and impostors are what make distance affordable without making it look wrong.

## Level of detail

1. Author each asset at two or three discrete levels: full, reduced and a card.
   Discrete levels are predictable and capture-compare cleanly; continuous
   decimation is harder to verify.
2. Choose the level by distance against the camera, with hysteresis so an object on
   a boundary does not switch every frame.
3. Share geometry between instances of a species; the level decision is per
   instance, the geometry is not.

## Impostors

An impostor is a billboard that stands in for a distant object. It is what keeps a
forest's far half cheap.

- **Bake the views you show.** Record which azimuths and elevations the impostor
  holds; choosing the wrong view at runtime is the usual source of popping.
- **Match the silhouette radius.** An impostor whose silhouette disagrees with the
  full model makes the switch visible however good its texture is.
- **Fade, do not cut.** Blend over a distance band; a hard switch reads as a flash of
  light when the two have different lighting.
- **Keep lighting consistent.** An impostor baked under one light direction and
  shown under another looks pasted on; bake under the scene's own key light.

## Rules

- **Record the switch distances.** They are part of the scene's look and belong in
  the scene's own notes, not tuned silently per session.
- **Verify at the switch.** Compare a capture just before and just after a switch;
  the pair is the check that impostors earn their place.
- **Bound the top level.** The far level must be cheaper, not merely different; a
  card that costs as much as the model is a regression.
