---
name: dsh-threejs
description: Route three.js work to the right scene or technique. Use for reusing or displaying an open-world or procedural scene, for building a procedural world from code, for studying a scene's drawing method (terrain, erosion, scatter, LOD and impostors, volumetric light, water), and for choosing between scene reuse, procedural world building and three.js technique study. Covers the pinned three.js version, the read-only snapshot rule and the toolchain the consumer provides.
---

# Three.js scenes, worlds and technique

This skill is the router for the three.js capability. It names which entries exist,
which entry a task belongs to, the three.js version this capability is pinned to,
and the loop from a packaged scene to a page in the browser.

## Skill base directory

The catalog entry reports this skill's base directory. `references/` resolves under
it; prepend the reported base directory to every relative path this file shows.
The scene library lives beside the router inside the same package, and each scene
entry reports its own base directory, which is the scene snapshot's directory.

## Which entry to load

Load the entry that matches the task, not this router alone:

| Task | Load |
|---|---|
| Reuse or display an existing scene | The scene entry, such as `dsh-scene-laas` |
| Build a procedural world, terrain or scene from code | This router, then the technique references below |
| Study how an existing scene draws what it draws | The scene entry, then its passes and verification battery |
| Reconstruct a model from a reference image | `dsh-img2threejs` |

A scene entry is self-contained: it states its upstream, its pinned commit, its
license, its copy, install and showcase commands, its loopback address, its
toolchain and its reference material. Load the scene entry before you copy, run or
read a snapshot.

## Pinned three.js version and API notes

This capability targets **three.js 0.184**. The verified API notes for that
release are in [`references/threejs-api-notes.md`](references/threejs-api-notes.md).
Read the notes when a call disagrees with what you remember, and treat them as
authoritative for this version: three.js removes deprecated entry points on minor
releases, so advice for an older release is a defect, not a preference.

The repository itself carries no three.js dependency. `three`, its build tool and
its browser automation are installed by the consumer into the workspace copy.

## The scene library

A scene is a pinned, read-only snapshot of an upstream repository. The packaged
`scenes/manifest.json` indexes every shipped snapshot; each row declares the scene
id, its upstream repository, its pinned commit, its license file, its preview
image, its copy, install and showcase commands, its loopback address, its toolchain
requirements and its reference material. Adding a scene is one snapshot directory
plus one manifest row; this router text does not change per scene.

The manifest is validated against the shipped directories when the skill provider
loads. A row without its snapshot directory, its pinned commit, its license file, its
preview image, its loopback address or its reference material is a load failure
naming the offending field, not a shorter scene list.

## Display a scene

The material page first: a scene's reference frames and gate screenshots open
straight from the paths its entry lists, with nothing installed and no server
running. Judge the scene there before any download.

One chain, in this order:

1. Copy the snapshot from the scene entry's base directory into the current
   workspace, with the copy command the entry renders. The packaged directory is
   read-only resource material: never build, install or edit in place, because the
   package tree must stay byte-identical.
2. Install the toolchain in the workspace copy with the entry's install command,
   exactly the packages and versions it names.
3. Start the entry's showcase command in that copy; it serves the loopback address
   the entry names.
4. Open that address in the right-Sidebar Browser tab of this application. Give it
   as a link: Chat opens HTTP(S) links in the right-Sidebar Browser by default. A
   Web profile with the Browser tab disabled needs the `ui-sidebar-browser` row
   enabled first; Desktop ships it enabled.

Everything the run produces — `node_modules`, build output, captures, generated
state — belongs in the workspace copy. A missing package is a refusal: name the
exact package and run its exact install command from the scene entry in the
workspace copy, never a skipped step. Without the install, a showcase stops at its
missing command or package before serving, and a capture script stops at its
missing runner or browser-automation package. A showcase that needs WebGPU needs a
Chromium browser with WebGPU; there is no WebGL fallback, so quote the notice the
page shows instead of debugging a black page. A software adapter may start a page
but cannot carry a large world; report that as a host limitation.

## Study a scene's drawing method

Read a scene in its own order of work, not as one file: its passes, then its phase
order, then its measured floors, then its verification battery. The method
transfers; the code does not have to. The technique references at
[`references/techniques/`](references/techniques/) summarise the repeated
approaches: terrain synthesis, erosion, scatter, LOD and impostors, volumetric
light and water. Read one technique reference at the moment you reach that stage
of your own scene.

## Admission bar for a new scene

A snapshot joins the library only when all of these hold:

- It reproduces its output from inputs it records.
- It ships reference frames its own verification compares against.
- It carries a license whose notice travels with the copy.
- Its upstream commit is pinned in the manifest row.

A scene nobody can run and judge is not admitted: it cannot be reused or studied.

## Hard rules

- The snapshot is input, never a working copy. Copy it out before changing it.
- Never edit the packaged scene or skill directory. All state goes to the workspace.
- Name the toolchain before starting; a heavy download is the user's decision.
- Load the scene entry before citing its commands or paths.
