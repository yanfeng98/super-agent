# Show established scene projects in the left sidebar with directly viewable preview images

English | [中文](spec.zh.md)

## Problem Statement

The bundled scene library reaches people only through the model-facing skill catalog. To judge a scene, a person must either ask a session to run the four-step display chain (copy the snapshot into a workspace, install its toolchain, start the showcase, open the loopback page in the right-Sidebar browser) or open the reference frames and gate screenshots by their file paths. Neither tells a person, at a glance in the GUI, which scene projects the installation has established, what each is for, or what it looks like; and the phrase that triggers the display chain is buried in the skill entry. The person asked for a block in the left menu that says which projects have been established, their main purpose and effect, and for a scene project its preview images, viewable directly without installing anything. The person also asked to keep a way to trigger the showcase, not through a button, but through a phrase they can copy into a session.

## Solution

Add a Projects entry to the Web sidebar, shipped with the Web profile and visible by default like the existing Plugins and Automation tasks entries. It opens a Projects page in the main area that lists every scene the packaged scene library has established, in manifest order. Each project card shows the scene's declared preview image, its id, its manifest description as the purpose/effect summary, and one small source line with its upstream repository and pinned commit. Selecting a card opens that project's page: the reference frames as thumbnails, the gate screenshots in a collapsible section grouped by phase, any image opens an in-app full-screen viewer with previous/next, arrow keys and Escape, and a Showcase section with a copyable trigger phrase (展示 dsh-scene-laas in Chinese, Show dsh-scene-laas in English) and, read-only, the four-step display chain. The panel never runs, installs, copies files or opens a browser tab; the person copies the phrase into a session, which triggers the existing display chain. Images come from the packaged snapshot and are served read-only by the Host, so nothing has to be installed to see a scene. Adding a scene stays one snapshot directory plus one manifest row, now also naming its preview image.

## User Stories

1. As a DSH user, I want a Projects entry in the left sidebar, so that I can see which scene projects the installation has established without asking a session.
2. As a DSH user, I want each project to show its name and what it is for, so that I can choose the right scene at a glance.
3. As a DSH user, I want each project to show a preview image, so that I can judge its look before installing anything.
4. As a DSH user, I want to open a project and see its reference frames as thumbnails, so that I can study composition and quality.
5. As a DSH user, I want to open any thumbnail full-screen and step through the group, so that reviewing many shots is fast.
6. As a DSH user, I want the gate screenshots grouped by phase in a collapsible section, so that I can tell which effect each shot verifies.
7. As a DSH user, I want to see the upstream repository and pinned commit, so that I can tell which upstream copy I am looking at.
8. As a DSH user, I want the project's purpose/effect text to match the skill catalog, so that the GUI and the model see one description.
9. As a DSH user, I want a copyable phrase on the project page, so that I can paste it into a session and trigger the existing showcase chain.
10. As a DSH user, I want the four display steps shown as read-only text, so that I know what the trigger will do and what it needs.
11. As a DSH user, I want the panel to never install or run anything by itself, so that opening the sidebar cannot start a heavy download or a local server.
12. As a DSH user, I want the preview images to come from the packaged snapshot, so that they match the scene version I have.
13. As a DSH user with a newly added scene, I want it to appear as a project automatically, so that I do not wait for a UI change.
14. As a DSH user, I want the Projects entry to be unpinnable like other panels, so that my sidebar stays how I arrange it.
15. As a DSH user, I want the project page and image viewer to stay usable in a narrow window, so that I can still see the images on a small layout.
16. As a keyboard or screen-reader user, I want the thumbnails, viewer and copy control to be operable and announced, so that the feature works without a mouse.
17. As a DSH user, I want the panel's labels and controls in my UI language, so that the page is understandable.
18. As a DSH user, I want a clear empty state when no scene is established, so that I do not mistake an empty page for a failure.
19. As a DSH user, I want a clear error with Retry when the library cannot be read, so that a temporary failure is recoverable.
20. As a DSH user, I want no Projects entry when this installation has no scene library, so that I do not see an entry that cannot work.
21. As a DSH maintainer, I want the preview to be a required manifest field, so that a scene cannot ship without the image the panel shows.
22. As a DSH maintainer, I want the panel to consume the scene library through one read-only interface, so that the GUI cannot write to snapshots or re-derive commands.
23. As a DSH maintainer, I want the display chain in the panel to come from the same source as the skill entry, so that the two cannot drift.
24. As a DSH maintainer, I want the new surface covered by the existing client package, i18n, and bundle gates, so that it ships like the sibling panels.
25. As a DSH maintainer, I want no scene rendering verification in this repository, so that the scene's own gates remain the only judge of its output.

## Implementation Decisions

**The scene manifest gains a required preview image.** Each scene row declares a preview image: a scene-relative path to an image file. Loading validates it like the license and reference material: non-empty, inside the scene directory, an existing file, and a browser-supported image type. A missing, escaping, non-image or missing-file preview refuses the load and names the field, so a scene cannot ship without the image the panel shows. The LAAS row names one of its own reference captures; the upstream target wallpaper is not a scene capture and is not used.

**The threejs skill exposes the scene library through one read-only presentation surface.** A new scene library Remote namespace, provided by the threejs skill that already owns the manifest and its validation, lists presentation records in manifest order: id, description, upstream repository, pinned commit, preview image, ordered reference-frame images, gate-shot groups keyed by their phase directory, and the display chain as four rendered steps (the copy command with the packaged base directory already substituted, the install command, the showcase command and the loopback address). The listing is installation-wide rather than session-scoped, because it describes packaged assets; it answers without an active Session and never varies by workspace. It carries no image bytes and no paths outside the scene directory, and it never writes.

**The panel's commands cannot drift from the skill entry.** The scene body's Markdown and the listing's four display steps are projections of one render of the manifest row, so a command shown in the panel is the command the scene entry documents. The panel never re-derives a command or invents a workspace path.

**Images are served by one read-only endpoint.** The endpoint serves only images the listing declares for a scene (the preview, its reference frames and its gate screenshots), with the file's media type and a bounded response. It refuses an unknown scene, a path the listing does not declare, traversal outside the scene directory, a non-image file and a missing file. It never writes, installs or mutates; snapshots stay read-only.

**A new Web client package renders the panel.** It registers a `sidebar.panellist` entry with a stable panel id, a localized label (项目 in Chinese, Projects in English), and a panel icon from the shared icon set, plus the matching `main` page. It consumes the scene library Remote and the image endpoint; it never reads package files and holds no session state. When the Host provides no scene library Remote, it registers nothing, so no entry appears that cannot work. The entry is an ordinary global panel entry: visible by default beside the other shipped panels and unpinnable through the standard mechanism. It reports no product analytics, like other panels beyond the two official ones.

**The Projects page lists established projects.** It reads the library when opened, not per render, and shows one card per scene in manifest order: the preview image as the card image, the scene id as the name, the manifest description as the purpose/effect summary (clamped on the card, full on the project page), and one small source line with the upstream repository and the short pinned commit. Selecting a card opens that project inside the same main panel, with a back control to the list; opening the panel starts at the list. A successful read with zero scenes shows a localized empty state; a failed read shows a localized error with Retry and no empty list.

**The project page shows the scene material directly.** The four reference frames render as thumbnails; the gate screenshots sit in one collapsible section grouped by their phase directory; images load lazily. Any image opens an in-app full-screen viewer over the page, with close, previous and next across the group that was opened, Escape to close, arrow keys to navigate, focus moved into the viewer and returned to the originating thumbnail, localized accessible names, and reduced-motion behavior. Nothing leaves the GUI and no browser tab is opened.

**The Showcase section is a copyable trigger, not an action.** The project page shows a Showcase section with a one-line trigger phrase in the current UI language and the scene id fixed (展示 dsh-scene-laas, Show dsh-scene-laas), a copy control that writes the phrase and shows a copied toast, and the four-step display chain as read-only text taken from the listing. The panel never runs a command, copies a file, installs a package or opens a tab; the person copies the phrase into a session, and the existing chain does the rest.

**Text stays manifest-sourced.** Scene names are ids; purpose/effect text is the manifest description as written; upstream and commit are manifest facts; every UI label, control, toast, empty state and error message is a localized client string in every UI language the shipped Web client supports. No secondary translated scene summary is introduced, and scene text stays in the manifest's language.

**Mounting and gates.** The Web bundle mounts the new client row for every Web profile, alongside the threejs skill row that supplies the Remote; Desktop runs the same Web profile. The new package follows the repository's client package rules: typed locale dictionaries, the client UI copy gate, the product-package policy and its own tests. The scene asset tree keeps its existing documentation, prose and translation exclusions, and the threejs package documentation records the new required manifest field.

## Testing Decisions

Good tests assert observable behavior: what the sidebar registers and renders, what a click shows, what the copy control writes, what the endpoint returns or refuses, and what the manifest validator accepts or refuses. They do not assert component internals, and they do not verify the rendering of a scene, which belongs to the scene's own gates.

The primary seam is the assembled Web client with a test double for the scene library Remote, following the client tests of the plugin manager and the sidebar panel list. It covers: the localized entry registers when the Remote exists and nothing registers without it; the page shows one card per row in manifest order with preview, description and its source line; selecting a card shows its project and back returns; thumbnails open the viewer, arrows and Escape work, and focus returns; the gate group expands; the copy control writes the localized trigger phrase and shows the copied toast; the empty, error and retry states appear from their data.

The host seam is a real threejs skill composition over a temporary assets root with a small fixture scene: the Remote lists the exact presentation records (ordered images, phase groups, rendered chain steps), and the image endpoint serves declared images with their media types and refuses an unknown scene, an undeclared path, traversal, a non-image and a missing file. A packaged-data test asserts the real LAAS row resolves its preview image and that the real library lists the expected reference frames and phase groups.

The manifest seam is a unit test of the validator: the new field missing, empty, absolute, escaping the scene directory, naming a directory, naming a missing file, and naming a non-image are each refused with the field and row named, and an unknown field is still refused.

The bundle seam extends the Web bundle composition test to assert the new client row is mounted for every Web profile beside the threejs skill row.

## Out of Scope

Any in-GUI 3D or WebGPU renderer, canvas host or asset pipeline: the feature is an image browser, not a renderer.

Starting the showcase, copying a snapshot, installing a toolchain or opening the right-Sidebar browser from the panel: the chain is text only.

Server-side thumbnail generation, transcoding or image optimization: the endpoint serves the shipped image bytes.

Editing, adding, removing, re-syncing or uploading scenes or projects from the GUI.

Listing plugins, other skills or non-scene projects in this panel.

Translating scene descriptions, scene bodies or upstream notes: the manifest text remains as written.

Changing the existing scene display route, the scene entry's body content, or the snapshot.

Search, filter, sort, favorites or per-user project state beyond the standard sidebar pinning.

User-provided custom project libraries, remote scene repositories, or scenes not declared by the packaged manifest.

Verifying a scene's rendering, gates or floors in this repository.

Changes to the sidebar shell's layout, other panels, the More menu, or product analytics.

## Further Notes

The data choice for the first scene: the LAAS preview should be the scene's own first capture (reference/scene1.png, 1920x1080), not the 4K target wallpaper in the same directory, which is an upstream reference target rather than a render of the scene.

The gate screenshots are one directory per phase (seven phase directories, about forty-seven screenshots plus per-shot metric JSON files); the listing includes only image files and groups them by directory name.

The copied phrase is the trigger, not a command: the scene id is fixed and the leading verb is localized, so the phrase in the UI language is exactly what the person pastes into a session. The four display steps are shown beneath it unchanged from the skill entry, including the packaged absolute base directory in the first step.

The scene library is a shipped, manifest-validated set; the panel is a view of it, so a new scene appears by adding its snapshot directory and its manifest row with a preview image, and needs no client change.

Relation to the earlier threejs spec: that spec owns the scene library, its manifest and the display route, and deliberately added no client renderer. This feature adds the GUI presentation and the preview field, and leaves the display route, the scene entry body and the scenes themselves unchanged.
