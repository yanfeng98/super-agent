# Install img2threejs

The packaged build has nothing to install. This skill ships inside DeepSeek Harness as a bundled
skill: the Web bundle mounts it, the session catalog lists `dsh-img2threejs`, and loading the entry
delivers the router text plus its base directory. There is no clone, no `npx img2threejs` launcher
and no host-skill link in this path. Plugins are optional and only needed for the remaining external
domains, for example CS2 skins (§3).

You need **Python ≥ 3.10** for `forge/`. The standard-library pipeline needs nothing else; the
optional GLB-reference integration needs user-side `numpy`/`Pillow` in a workspace-local venv, and
its optional browser capture uses Node (§3). The upstream installer's Node host-linking story does
not apply, so Node.js is not needed to install or load the skill.

## 1. Nothing to install

The catalog entry's base directory is the packaged skill directory under this repository's
`packages/skill/skill-threejs/assets/dsh-img2threejs`. Every path in the router is relative to
that base: prefix `forge/`, `grimoire/`, `docs/`, `integrations/` and `plugin-home/` with it. The
directory is read-only resource material; write `.img2threejs/state.json`, specs, renders and review
history into the current workspace (see the router's "Skill base directory" section).

To use the packaged tree directly, from your project workspace:

```bash
python3 <base>/forge/state.py init --help | grep -- --profile
python3 <base>/forge/next.py --state .img2threejs/state.json
```

This is the same pipeline the catalog entry loads; invoking it by absolute path changes nothing
about what a reconstruction does.

## 2. Start a session and try it

Start a session (or reload the Web page) so the catalog is current, then load the skill from the
`/` menu or with `/dsh-img2threejs`. With an image in your project:

```text
Rebuild the object in ./reference.png as a procedural Three.js model with dsh-img2threejs.
```

That is all a generic object needs. The full router, profiles and review loop live in the loaded
`SKILL.md`.

## 3. Add a plugin (only if you need one)

**Packaged build:** the `animated-character` profile, its character plugin and the GLB-reference
`integrations/glb_character_pipeline/` integration all ship inside the `dsh-img2threejs` skill, so
rigging, animation and the GLB-mediated route need no `img2` install. A GLB reference comes from a
local tool (Blender, TripoSR, Hunyuan3D) or the user's own handmade asset; the skill does not call a
hosted image-to-GLB service and ships no such plugin. The integration's `numpy` and `Pillow` are
**user-side**, never bundled: create a workspace-local venv with
`<skill-base>/integrations/glb_character_pipeline/setup_env.sh "$PWD/.img2threejs/glb-pipeline-venv"`
and export the interpreter it prints as `IMG2THREEJS_GLB_PIPELINE_PYTHON`. A missing package is an
exit-2 refusal naming that command, never a skipped stage. This section applies to the remaining
domain plugins (`cs2` and the private `environment` plugin).

Plugins come from a second, separate CLI, the `img2` harness. Install it once, then add plugins
by id (list them with `img2 plugins`; harness 0.4.0 or newer):

```bash
npx --yes @img2threejs/img2@latest install --yes     # once per machine: creates ~/.img2
npx --yes @img2threejs/img2@latest add cs2 --yes     # example id; `img2 plugins` lists all
npx --yes @img2threejs/img2@latest list              # the plugin must be listed here
```

`add` before `install` fails with `no harness checkout at …/harness` / ``run `img2 install` first``.
The pipeline reads `$IMG2_HOME/plugins.json` when a run starts, so the next `state.py init` sees the
plugin; no harness restart is needed.

What `install` changes on your machine:

- creates `~/.img2` (or `$IMG2_HOME`) with the harness checkout and plugin registry;
- if `~/.claude/` exists, adds that folder to `permissions.additionalDirectories` in
  `~/.claude/settings.json`, whether or not Claude Code is installed;
- links an `img2` command into `~/.local/bin`, `/opt/homebrew/bin` or `/usr/local/bin`, whichever
  is on your `PATH` and writable. Other `PATH` folders are not used. If none qualifies it prints
  `No writable launcher directory on PATH; use npx instead`, and you keep using the `npx` form
  (or `alias img2='npx --yes @img2threejs/img2@latest'`).

`add` also links the plugin as a skill (`img2-<id>`) for Claude Code, Codex and OpenCode, so that
host can read the plugin's own `SKILL.md`; the pipeline itself consumes only the registry and
`domain.json`. The `environment` plugin is private: it needs a GitHub account with access to its
repository.
Why a run cannot see an installed plugin, and how plugins reach the pipeline:
[`PLUGINS.md`](PLUGINS.md).

## 4. Update an existing install

The skill is a pinned snapshot of upstream `img2threejs` and ships with the harness release, so
updating it means updating DeepSeek Harness; a running session picks up the new build after a
reload. There is no per-agent link to refresh and no `npx img2threejs update` step.

Upstream synchronization is maintainer work, not a user procedure. The package README records the
upstream commit of each snapshot, the copy exclusions and the local adaptations to replay when a
newer commit is copied in. A user who needs newer upstream text before the next harness release can
use the upstream project's own installer outside this repository, but that copy is not what this
skill loads.

For the remaining external domains and their harness plugins:

```bash
npx --yes @img2threejs/img2@latest update                   # update the harness and plugins
npx --yes @img2threejs/img2@latest update --check           # exit 1 when an update is pending
npx --yes @img2threejs/img2@latest update cs2
npx --yes @img2threejs/img2@latest remove cs2               # unlinks it; checkout moves to ~/.img2/backups
```

### Uninstall

The skill is part of the harness bundle; it is removed with the harness, not on its own. For the
optional domain plugins, `img2 remove <id>` each one, then delete `~/.img2` and the `img2`
launcher.

## 5. Manual install (no CLI)

Not applicable to the packaged build: DeepSeek Harness mounts the skill from the bundle, and a
copy placed in another agent's skill directory is outside this repository's loading path. A host
that reads a skills tree can point at this package's `assets/dsh-img2threejs/` directory directly;
the router's base-directory contract makes that copy self-contained. Do not symlink the packaged
directory into a second host that also loads the bundle, or two entries will claim one skill name.

## 6. When something is off

| Symptom | Cause | Fix |
|---|---|---|
| The `/` menu does not list `dsh-img2threejs` | the Web bundle row is missing or the catalog failed to load | check the profile's host patch for the `skill-threejs` row, which publishes this entry; a malformed `SKILL.md` is reported once in the log and omitted |
| The catalog lists it but `/dsh-img2threejs` loads nothing | the skill file became unreadable after discovery | inspect the reported `SKILL.md` error; fixing the file makes the next catalog read succeed |
| `--profile animated-character` is not offered | the packaged plugin home or its registry is damaged | the run names the missing registry, row or `domain.json` when the profile is requested; re-copy the snapshot (the packaged suite's `test_packaged_plugin` also covers the packaged registration) |
| `no installed provider serves profile 'X'` | an external domain plugin is not installed | `img2 plugins`, then `img2 add …` (see §3) |
| A plugin is installed but the run does not offer its profile | it is registered in a different `$IMG2_HOME` | [`PLUGINS.md`](PLUGINS.md#what-a-run-sees-depends-on-img2_home) |
| `required Python package(s) missing` from the GLB integration | user-side `numpy`/`Pillow` are not installed | run the setup command the error prints (§3), then export `IMG2THREEJS_GLB_PIPELINE_PYTHON` |
| A reconstruction wrote into the skill directory | state and artifacts must go to the workspace | re-run the command from the project workspace; the skill directory is read-only resource material |
| `git ls-remote … failed` / `could not read Username for 'https://github.com'` | private plugin, no GitHub access | sign in with an account that has access and configure Git credentials |

A clean run is not proof the result looks right; that is what the reconstruction's own render gates
check.

## 7. Other coding agents

DeepSeek Harness loads the bundled skill itself, so the per-host linking table the upstream
installer documents does not apply. A host that reads a skills tree can use the packaged directory
as described in §5; the router text is agent-agnostic and names the host's own vision and browser
tools where a step needs them.

For the optional domain plugins, `img2 add` links a plugin as its own skill only for Claude Code,
Codex and OpenCode. In any other agent, have it read the plugin's `SKILL.md` from
`~/.img2/plugins/<id>/`.

## Reference: the plugin harness CLI

| | Value |
|---|---|
| npm package | `@img2threejs/img2` |
| Installs | plugins (domain steps, gates, output targets) |
| Hosts it links | claude, codex, opencode |
| Version check | `npx --yes @img2threejs/img2@latest --version --json` |

The harness does not install the skill or generate a model: the agent does that when you ask it to.
The trailing `--yes` on `img2` skips its confirmation prompt. Skill snapshots live in this
repository and are re-synced by hand, not by the harness.
