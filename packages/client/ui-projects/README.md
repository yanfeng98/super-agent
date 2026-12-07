---
description: "The sidebar Projects entry, its scene list, each project's reference frames and gate screenshots with a full-screen image viewer, and its copyable showcase trigger."
kind: "package-reference"
---

# @deepseek-ai/dsh-client-ui-projects

English | [中文](README.zh.md)

## Summary

`dsh-client-ui-projects` adds the Projects entry to the Web sidebar and its pages in the main column. The list shows the packaged [`dsh-skill-threejs`](../../skill/skill-threejs/README.md) scene library's projects in manifest order: one card per scene with its preview image, scene id, manifest description, and upstream repository with the short pinned commit. Selecting a card opens its material: reference frames as thumbnails, gate screenshots in a collapsible section grouped by phase directory, and a Showcase section with a copyable localized trigger and the read-only display chain. Any thumbnail opens a full-screen viewer over its group. Images are the shipped bytes served by the library's read-only endpoint.

## Table of Contents

- [Use this package](#use-this-package)
- [Understand the implementation](#understand-the-implementation)
- [Further Exploration](#further-exploration)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)
- [Dev Note](#dev-note)

-----

<a id="use-this-package"></a>
## Use this package

Load the plugin through the Web bundle manifest. It registers the sidebar entry `projects` with a localized label (项目 in Chinese, Projects in English), the shared folder glyph, and the main page keyed `projects` that the entry opens; opening the entry starts at the list. The entry is an ordinary global panel: visible by default beside the other shipped panels, and unpinnable through the sidebar's standard panel list. The sidebar shows the label as the collapsed rail's tooltip, like every other panel row.

Both contributions exist only while the composition provides the `sceneLibrary` Remote and the current Peer may call `sceneLibrary/list`. A composition without [`dsh-skill-threejs`](../../skill/skill-threejs/README.md) mounts no such namespace, so the plugin registers no entry and no page.

The page reads the library when it opens, not per render. While that read is in flight it centers a loading spinner; a successful read with no scene shows a localized empty state; a failed or rejected read shows a localized error with a Retry button and no list. Retry reads the library again. Each successful card shows the declared preview through `api/scene-library/image?scene=<id>&image=<scene-relative path>`, with the scene id as the name, the manifest description clamped to three lines, and the source line built from the upstream repository and the first seven characters of the pinned commit.

Selecting a card opens the project inside the same panel, with a back control to the list. The project page states the scene id, its full manifest description, and the same source line; below them the reference frames render as thumbnails, and one folded section groups the gate screenshots by their phase directory. Every thumbnail is a button that opens the shared full-screen viewer over the page for that group only. The viewer offers close, previous, and next controls and the ArrowLeft, ArrowRight, and Escape keys, moves focus into the dialog, returns it to the originating thumbnail on close, and drops its entry animation under the reduced-motion preference. Images load lazily, and the page and viewer keep their controls and two-column thumbnails usable in a narrow window. Below the material, the Showcase section shows the localized one-line trigger phrase with the scene id fixed (展示 dsh-scene-laas in Chinese, Show dsh-scene-laas in English), a Copy control that writes exactly that phrase and shows a copied toast, and the four display steps from the listing as read-only text; the first step already carries the packaged base directory the scene entry renders. The section starts nothing: the panel never installs, copies a file, runs a command, opens a browser tab, or follows a link out of the GUI, and it reports no product analytics.

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

`apply` registers the dictionaries and creates one read source, then keeps the two slot contributions installed inside `ctx.remoteAccess.whenAccess('sceneLibrary/list', ...)`: the keyed `main` page and the `sidebar.panellist` entry at order 20, after Plugins and Automation tasks. Injecting `remote.sceneLibrary` makes the plugin wait for the generated Remote namespace, so an absent namespace means the fiber never applies. Disposing the plugin removes both registrations and the dictionaries.

The read source loads on its first subscriber — the mounted page — and ignores a late answer from a read the page has left. One generation counter decides which read may publish, so a retry or a remount supersedes an older answer instead of overwriting it.

| File | Role |
|---|---|
| [`src/client/index.ts`](src/client/index.ts) | Sidebar entry, main page registration, access gate, and dictionaries |
| [`src/client/ProjectsPage.tsx`](src/client/ProjectsPage.tsx) | The page: loading, list, empty, failure, and selected-project states |
| [`src/client/ProjectGallery.tsx`](src/client/ProjectGallery.tsx) | The project material, its folded gate groups, and the viewer over the opened group |
| [`src/client/ShowcaseSection.tsx`](src/client/ShowcaseSection.tsx) | The trigger phrase, its copy control and copied toast, and the read-only display chain |
| [`src/client/projects-source.ts`](src/client/projects-source.ts) | One read per opening, its snapshot, and retry |
| [`src/client/scene-images.ts`](src/client/scene-images.ts) | Document-relative image address for a declared scene image |
| [`src/client/ProjectsIcon.tsx`](src/client/ProjectsIcon.tsx) | The sidebar entry glyph |
| [`src/client/locales.ts`](src/client/locales.ts) | The `projects` namespace copy (zh source of truth) |

The page shell reuses the sibling first-level pages: a 960px content column, the 20px/28px/500 title step, the 28px top inset plus the macOS frame clearance, and the shared R20 settings-card material for each independent card. The project page keeps that column; its selected-project state replaces the list inside the same main page, so opening and returning never navigates the browser. The viewer is `ImageLightbox` from [`dsh-client-ui-primitives`](../ui-primitives/README.md), extended with optional group navigation and an explicit return-focus target.

</details>

-----

<a id="further-exploration"></a>
## Further Exploration

- [`dsh-skill-threejs`](../../skill/skill-threejs/README.md) — the scene manifest, the `sceneLibrary` Remote, and the `GET /api/scene-library/image` endpoint this page consumes.
- [`dsh-client-ui-sidebar`](../ui-sidebar/README.md) — the panel list, the collapsed rail, and the standard pinning behavior.
- [`dsh-client-ui-layout`](../ui-layout/README.md) — the keyed `main` slot the page registers into.

-----

<a id="model-experience"></a>
## Model Experience

None, as the package renders a packaged library for a human and touches no prompt, message, schema, stream, or tool result.

#### KV Cache effect

None; the package never assembles or sends provider requests.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

- **No search, filter, or sort** — the list keeps manifest order, which is the order the library declares.
- **No server-side image processing** — the endpoint serves the shipped image bytes, so a card or thumbnail shows the declared image at its own resolution and format.
- **No zoom or download in the viewer** — the full-screen viewer steps through the opened group at the image's fitted size; it does not add pan, zoom, or a save action.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>
