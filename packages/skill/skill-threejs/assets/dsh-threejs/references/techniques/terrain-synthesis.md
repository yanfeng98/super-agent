# Procedural terrain: height fields

Build the ground from a height field the code owns, so every later stage — scatter,
water, lighting — reads the same data. A mesh sampled from one source of truth is
what makes the passes composable.

## Order of work

1. Define the field as a pure function of `(x, z)` plus a seed. Nothing downstream
   may resample noise itself; it reads the field.
2. Choose a resolution and a world extent, and record both: scatter density, water
   height and light placement all depend on them.
3. Sample the field into a typed array once, then build geometry from it. Recomputing
   noise per vertex in the geometry loop is the usual reason a boot takes minutes.
4. Store the derived data the other passes need — normals, slope, height above the
   local water level — as arrays beside the height field, not recomputed per pass.

## Rules that keep a world readable

- **One world scale.** Record units (metres) and the world extent before generating
  anything; mixed units make terrain, scatter and fog disagree.
- **Deterministic seeds.** The same seed must produce the same world, or no capture
  is comparable and no gate can compare frames.
- **Feature scale before detail.** Pick the largest landform (massif, valley, basin),
  then layer detail on it. Detail-first terrain reads as noise.
- **Continuous derivatives.** A field with visible seams where octaves meet cannot be
  scattered over or shaded convincingly; blend octaves with a continuous function.
- **Bounded work.** Fix an upper bound on vertices and on octave count; a world that
  needs more is a design problem, not an unbounded loop.

## Check before moving on

Render the bare field with a single directional light and a flat colour. If the
landform does not read at that point, no amount of material or lighting work will
fix it.
