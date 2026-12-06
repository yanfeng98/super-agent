# Water

Water is a surface plus a shader plus the geometry that meets it. The shoreline is
what sells it, and it is the part most often skipped.

## Order of work

1. Fix the water level as one number shared with the terrain pass. Two levels
   disagree and the shoreline is wrong everywhere.
2. Build the surface as a large plane at that level, subdivided only where the
   shader needs displacement.
3. Animate with layered normal maps or a small analytic wave sum. Record the wave set
   so captures are comparable.
4. Shade the meeting line: a shallow band that differs from deep water is what makes
   a shore read as a shore.
5. Add refraction and reflection only after the flat surface reads correctly.

## Rules

- **One level, one source.** The terrain's water array and the surface share the same
  height, or every shoreline check disagrees with the render.
- **Bounded wave sum.** Fix the number of wave components; a growing set is how a
  water shader becomes unmaintainable.
- **Depth-aware shading.** Water colour from depth needs the depth buffer; without
  it, shallow and deep water look identical and the world loses scale.
- **No reflections of objects you do not draw.** A reflection that shows geometry
  outside the frustum is worse than no reflection.
- **Verify the shoreline from above.** A top-down capture is the cheapest way to see
  whether the water plane and terrain agree.
