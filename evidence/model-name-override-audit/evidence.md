# opencode-go display name override: audit captures

Before and after captures of the Web landing composer's model seat in one
isolated `DSH_HOME`, comparing the profile configuration before and after
adding `providers.opencode-go.modelOverrides.deepseek-v4.1-flash.name`. The
same running Web process and source revision (`484c49dadc`) serve both
screenshots; the change is written to the profile patch while the instance
runs, so the after capture also proves the live profile-patch reload path.

- **Before:** `before-home.png` — profile patch without the `modelOverrides`
  entry; the composer seat shows `DeepSeek V4.1 Flash 1017` (the pi-ai 1.10.0
  installed catalog name).
- **After:** `after-home.png` — same process after writing the
  `modelOverrides.deepseek-v4.1-flash.name: DeepSeek V4.1 Flash 1214` entry
  into its profile patch; the composer seat updates to
  `DeepSeek V4.1 Flash 1214` without a page reload.

Scenario for both captures: fresh isolated `DSH_HOME` and shipped Web profile,
`OPENCODE_GO_API_KEY` set to a non-secret test placeholder so `opencode-go`
models are listed, launched from the same checkout on a dedicated loopback
port, startup intro and dialogs dismissed, captured at 1440x900, 1x device
scale, light theme, English UI. Command: `node
evidence/model-name-override-audit/capture.mjs`; observed labels are recorded
in `capture.json`. The captures contain no private Session, Feishu, credential,
or workspace content.
