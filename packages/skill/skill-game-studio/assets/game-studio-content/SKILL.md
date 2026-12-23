---
name: game-studio-content
description: "Plan game art, audio, narrative, interface, accessibility, and localization content."
user-invocable: false
disable-model-invocation: true
---

Turn an approved brief or system design into content that an artist, sound designer, writer or
localizer can execute without re-deciding the design. Every workflow below writes a document or a
report into the selected game workspace, never into the bundle.

## References

Another Game Studio skill named in this body is a packaged file, not a skill to load: read its `SKILL.md` and the heading this body names. Resolve a packaged reference path against this body's base directory: the catalog entry reports it when this body is loaded as a skill, and it is the directory containing this file when the body is read as a reference. Project paths under `design/`, `docs/` or `production/` resolve against the selected game workspace. Do not call the `skill` tool for another Game Studio skill. A reference that does not resolve is a missing reference: report the path and stop the workflow, and do not substitute a shorter flow or a guessed skill.

## Before any workflow

Read the project settings through `game_studio_artifacts` with `view: settings`: `workflow` decides
whether a document is required at all, `docs.density` (`terse` / `balanced` / `thorough`) decides how
much prose each section carries, and `modes.rigor` sets both unless they are overridden. Approve every
document section with a DSH question; an approval names the write, and no section is written before it.

Read only the sections a step needs: find headings with the file tools, then read that range. The
pinned upstream procedure for each workflow below is readable through the same tool with
`view: reference`, `reference: workflow:<name>`; the lens, gate and template files it names live
under `.claude/` in that reference tree (for example `.claude/docs/director-gates.md`,
`.claude/docs/templates/art-bible.md`, `.claude/skills/art-bible/references/lens-art-director.md`).
Load one when the steps here need its checklist, scoring rule or template skeleton.

For audio, UI and asset implementation recipes, read
`../implementation-kit/skills/game-studio-implementation/SKILL.md` (`game-studio-implementation`) and its
discipline index; run the asset or UI check the guide names and record its exit code.

## art-bible

Author `design/art/art-bible.md` in nine sections, from the approved concept or brief
(`design/gdd/game-concept.md`, or `design/game-brief.md` at minimal rigor).

1. Frame the session: confirm the concept title, pillars, visual identity anchor, target platform and
   the engine plus performance budgets that constrain asset standards.
2. Sections 1–4 establish identity: visual identity statement, mood and atmosphere per game state,
   shape language, and a color system whose semantic assignments are each explained.
3. Sections 5–8 are production guides: character design direction, environment design language,
   UI/HUD visual direction, and asset standards. Author these through the art-director lens, the UX
   lens at Section 7 and the technical-art lens at Section 8; read each lens once.
4. Section 9 records reference direction: what to look at, and what to avoid.
5. Run the AD-ART-BIBLE sign-off against its gate file before the bible is treated as approved.

Retrofit mode: when the file exists, list its `##` headings and placeholder markers, present a
complete / placeholder / empty table, and author only the empty or placeholder sections. Never
re-author a complete section. Every section is written only after the person approves that section.

## asset-spec

1. When no inventory exists, build the entity and screen inventory first at
   `design/assets/entity-inventory.md`: entities, UI screens, HUD elements and audio, gathered from the
   GDD and the approved brief.
2. Load the context: art bible rules, systems design, entity registry and target platform.
3. Identify the assets for the requested target and assign stable `ASSET-[NNN]` identifiers.
4. Generate one spec per asset: a 2–3 sentence visual description specific enough that two artists match,
   a ready-to-use generation prompt with style keywords, composition, palette anchors, lighting and
   negative prompts (audio: sonic character), and the art-bible sections that govern it. For 3D
   meshes and other generated media, record whether the asset is procedural, generative or imported,
   the generation role (`measurement-reference` or `delivered-asset`), the provider/model or source
   URL, and the license or terms; a generated reference mesh is not a deliverable unless it is
   explicitly marked `delivered-asset` with its source and license record.
5. Compile the specs and review them with the art director lens; mark any asset whose technical
   constraints were not validated.
6. Write them into `design/assets/asset-manifest.md`.
7. Close with the next step: implementation, or the asset that still needs a decision.

Delegate drafting through `game_studio_delegate` with the art-director preset; add the technical-artist
preset when import constraints must be validated, and announce every skipped specialist by name.

## asset-audit

Read-only diagnostic. Before reporting, confirm there is something to audit: an asset directory and,
where relevant, the art bible standards. Then scan the asset tree, and for every finding record the
file, the violated rule (naming, size, format, import settings, license, generated-source marker)
and the evidence. Generated or imported meshes/textures without a recorded source and license, or
with a `meshSource`/`generativeAssist` marker that contradicts how they are presented, are findings.
Group the
report by category with a summary, the violations, and the assets that passed. Verdicts:
`COMPLIANT` when at least one asset was scanned, every section was assessed and no finding remains;
`CONCERNS` when findings exist but none block; `FAIL` when the audit could not run or a blocking
finding exists. Write nothing into the game tree; the report is conversation output plus, when asked,
a file under `production/qa/`.

## content-audit

1. Context gathering: read the systems index, the GDD summaries and the entity registry.
2. Implementation scan: walk the code and data roots for implemented systems, assets and content.
3. Gap report: designed-but-missing, implemented-but-undesigned, and diverged content, ranked by priority.
4. Output: the gap table, per-system breakdown and a recommendation, with the source of each claim.
5. Next steps: which gap to close first, and which one needs a design decision rather than work.

## ux-design

1. Determine the mode: a new UX document set, or a section update on an existing one.
2. Gather context: systems index, player journey, existing UX documents and accessibility requirements.
3. Create the file skeleton from the template, with the sections this project needs.
4. Author section by section, one approval per section: inventory, HUD, interaction patterns,
   accessibility.
5. Cross-reference check: HUD controls exist in the pattern library, focus order matches the journey,
   accessibility requirements cover every control.
6. Resume interrupted work from the session checkpoint rather than restarting.
7. Route the specialist passes (UX designer, accessibility specialist) through `game_studio_delegate`.

Every control states its keyboard and controller path, focus order, remapping and scaling behaviour;
every pattern states when it applies and when it must not be used.

## ux-review

Review UX documents against three checklists: the UX spec, the HUD, and the pattern library. Load the
cross-reference context first (systems index, player journey, HUD, patterns, inventory), score each
checklist item, and report a verdict per document with the failing items named. A review that cannot
load a document reports `NOT ASSESSED` for that document instead of passing it.

## localize

Run one subcommand at a time and state which one:

- `scan` — inventory the strings the project exposes, with the string table location and coverage.
- `extract` — emit the strings to translate, with per-element character limits and context.
- `validate` — check the translation against limits, placeholders and plural rules; verdict per locale.
- `status` — report per-locale progress from `production/localization/freeze-status.md`.
- `brief` — produce a translator brief: overview, tone and voice, character glossary, world glossary,
  humour handling, and the do-not-translate list.

Call the string freeze before sending strings out, and never translate a moving target. RTL and
character limits are design constraints: report them as findings, not as translator problems.

## onboard

Produce a role onboarding document from the repository itself: project summary, the reader's role,
architecture, current standards and conventions, the state of their area, and the current sprint
context. Read the files you cite; mark a section `unknown` when its source is absent.

## vertical-slice

Build and evaluate one end-to-end slice:

1. Fix the validation question the slice must answer, and the scope that answers it.
2. Plan the build: the systems touched, the order, and the evidence each step produces.
3. Implement inside the approved scope; delegate parallel work through `game_studio_delegate`.
4. Debrief the playtest with the person: what the slice proved, what it did not, and what changed.
5. Write the slice report from its template, then run the creative-director review gate against
   `docs/director-gates/cd-playtest.md` before recommending the next step.

## team-audio

1. Resolve the configuration: rigor, review mode and the audio scope.
2. Delegate through `game_studio_delegate` with the audio-director and sound-designer presets.
3. The brief names the systems or levels in scope, the sound categories, the mix targets and the
   acceptance evidence.
4. Each delegate implements inside that scope and returns the assets, the mix changes and the evidence;
   one writer per shared file.
5. Write the results into the project's audio record, and hand failures back to the owning specialist
   instead of fixing them in the conversation.

Upstream pipeline and its decision points: `workflow:team-audio`.

## team-level

Delegate a level pass through `game_studio_delegate` with the level-designer and environment-artist
presets. The brief names the blockout scope, the gameplay beats the level must support, the metrics
and the playtest evidence. Upstream pipeline: `workflow:team-level`.

## team-narrative

Delegate a narrative pass through `game_studio_delegate` with the narrative-director and writer
presets. The brief names the canon it must respect, the delivery format, the speaker/state mapping and
the review evidence. Upstream pipeline: `workflow:team-narrative`.

## team-ui

Delegate a UI pass through `game_studio_delegate` with the UI-designer, UX-designer and
accessibility-specialist presets. The brief names the screens, the input methods, focus order,
remapping, scaling, contrast and overflow requirements, and the capture evidence. Upstream pipeline:
`workflow:team-ui`.

Every delegation states the approved decision, the files or excerpts the delegate needs, its
constraints, the permitted changes and the expected output, and keeps one writer per shared file.

## Upstream reference

The pinned upstream instruction for every workflow this skill routes is one `game_studio_artifacts` call away:
`view: reference`, `reference: workflow:<name>`. Read it when the guidance above does not settle a step — it
carries the original procedure, checklists, thresholds and tool commands, mapped onto DSH tools and approval.

- `art-bible` → `workflow:art-bible`
- `asset-audit` → `workflow:asset-audit`
- `asset-spec` → `workflow:asset-spec`
- `content-audit` → `workflow:content-audit`
- `localize` → `workflow:localize`
- `onboard` → `workflow:onboard`
- `team-audio` → `workflow:team-audio`
- `team-level` → `workflow:team-level`
- `team-narrative` → `workflow:team-narrative`
- `team-ui` → `workflow:team-ui`
- `ux-design` → `workflow:ux-design`
- `ux-review` → `workflow:ux-review`
- `vertical-slice` → `workflow:vertical-slice`
