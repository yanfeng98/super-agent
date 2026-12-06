# Scatter: placing instances over a terrain

Scatter is how a bare field becomes a world: trees, rocks, grass, debris. The
technique is not random placement; it is a cheap deterministic decision per cell
over data the terrain pass already produced.

## Order of work

1. Read the terrain's height, slope and water-level arrays. Never scatter by
   sampling noise independently: instances then disagree with the ground.
2. Decide per cell whether anything belongs there, from slope, height above water
   and a seeded hash of the cell coordinates.
3. Choose the species and the instance transform from the same hash, so the world is
   reproducible from the seed alone.
4. Write instances into typed arrays grouped by species, and hand each group to one
   instanced mesh.

## Rules

- **One instanced mesh per species.** Thousands of separate meshes cost draw calls
  for nothing; an instanced mesh is the whole point of scattering.
- **Hash, do not iterate a PRNG.** A per-cell hash keeps placement independent of
  traversal order, so a partially regenerated region matches the rest.
- **Respect slope and water.** The two cheapest checks — steep ground rejects most
  species, below-water rejects almost everything — remove most bad placements before
  any rendering.
- **Bounds are part of the contract.** Record instance count and per-species caps.
  Scatter that grows with world extent unbounded will exhaust memory on a large map.
- **Keep clearings.** A world of uniform density reads as a texture. Modulate
  density with a low-frequency field so openings exist to see through.

## Check before moving on

Render instances as unlit boxes first. If the distribution reads as random dust or as
an even carpet, fix the density modulation before adding any model detail.
