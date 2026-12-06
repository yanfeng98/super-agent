# Erosion

Erosion turns a synthetic height field into one that reads as land: it cuts channels,
sharpens ridges and sorts material where water would have moved it. Doing it as a
pass over the height field keeps every later stage consistent with the eroded result.

## Two families

- **Hydraulic, droplet-based.** Release many droplets over the field; each drops,
  erodes where it moves fast, and deposits where it slows. Emphasises valleys and
  talus. Cost is bounded by droplet count, not by field resolution.
- **Thermal.** Move material down slopes steeper than an angle of repose. Produces
  scree and smooths cliffs. Cheap, and a good second pass after hydraulic erosion.

Run hydraulic first, then thermal: thermal alone smooths without cutting.

## Rules

- **Deterministic droplet order.** Seed the droplet sequence; an eroded field that
  changes between runs cannot be captured or compared.
- **Bounded iterations.** Fix droplet count and iterations and record them with the
  seed. The field is a product of these numbers.
- **Conserve roughly.** A pass that adds or removes large amounts of volume flattens
  the world or spikes it; track total volume before and after and keep the drift
  small.
- **Erode before you scatter.** Vegetation and rock placement read slope and drainage;
  scattering first means re-running scatter after every erosion tweak.
- **Keep the field, discard the water.** The droplets are the tool, not the output.
  Store the eroded field, not the droplet history.

## Check before moving on

Render the eroded field with slope-based colouring. Channels should be visible as
continuous lines running downhill, not as isolated pits.
