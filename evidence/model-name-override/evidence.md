# opencode-go display name override: application captures

Before/after captures of the Web landing composer's model seat in an isolated
`DSH_HOME`, comparing the profile patch before and after adding
`providers.opencode-go.modelOverrides.deepseek-v4.1-flash.name`. The source
revision is the same on both sides (`484c49dadc`); only the profile
configuration differs.

- **Before:** `before-home.png` — profile patch without the `modelOverrides`
  entry; the composer seat shows `DeepSeek V4.1 Flash 1017` (the pi-ai 1.10.0
  installed catalog name).
- **After:** `after-home.png` — profile patch with
  `modelOverrides.deepseek-v4.1-flash.name: DeepSeek V4.1 Flash 1214`; the
  composer seat shows `DeepSeek V4.1 Flash 1214`.

Scenario for both captures: a fresh isolated `DSH_HOME` and shipped Web profile
with `OPENCODE_GO_API_KEY` set to a non-secret test placeholder so `opencode-go`
models are listed, launched from the same checkout on dedicated ports, the
startup intro and Preview Notice dismissed, then captured at 1440x900, 1x
device scale, default light theme, English UI. Both captures use
[`capture.mjs`](capture.mjs) and contain no private Session, Feishu,
credential, or workspace content; only the shown model label differs.
