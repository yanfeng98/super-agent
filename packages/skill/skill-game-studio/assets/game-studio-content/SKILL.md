---
name: game-studio-content
description: "Plan game art, audio, narrative, interface, accessibility, and localization content."
user-invocable: true
---

Turn an approved brief or system design into content that an artist, sound designer, writer or
localizer can execute without re-deciding the design. Every workflow below writes a document or a
report into the selected game workspace, never into the bundle.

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

1. Build or refresh the entity and screen inventory at `design/assets/entity-inventory.md`
   (entities, UI screens, HUD elements, audio), gathering candidates from the GDD and approved brief.
2. Read the art bible rules that govern each asset; state which rules anchor the spec.
3. Identify the assets for the requested target and assign stable `ASSET-[NNN]` identifiers from the
   existing manifest.
4. Draft one spec per asset: a 2–3 sentence visual description specific enough that two artists match,
   a ready-to-use generation prompt with style keywords, composition, palette anchors, lighting and
   negative prompts (audio: sonic character instead), and the art-bible sections that govern it.
5. Present specs for approval, then write them into `design/assets/asset-manifest.md`.

Delegate the drafting through `game_studio_delegate` with the art-director preset; add the
technical-artist preset when import constraints must be validated. Announce every skipped specialist
by name in the output, and say when technical constraints were not validated.

## asset-audit

Read-only diagnostic. Before reporting, confirm there is something to audit: an asset directory and,
where relevant, the art bible standards. Then scan the asset tree, and for every finding record the
file, the violated rule (naming, size, format, import settings, license) and the evidence. Group the
report by category with a summary, the violations, and the assets that passed. Verdicts:
`COMPLIANT` when at least one asset was scanned, every section was assessed and no finding remains;
`CONCERNS` when findings exist but none block; `FAIL` when the audit could not run or a blocking
finding exists. Write nothing into the game tree; the report is conversation output plus, when asked,
a file under `production/qa/`.

## content-audit

Compare what the design specifies against what the implementation contains. Gather the systems index,
the GDD summaries and the entity registry first; scan the code and data roots for implemented systems,
assets and content; then report gaps: designed-but-missing, implemented-but-undesigned, and diverged.
Rank by priority, give per-system detail, and end with a recommendation. State explicitly which source
could not be read rather than assuming it exists.

## ux-design

Author the UX documents under `design/ux/`: inventory, HUD, and interaction patterns, plus
`design/accessibility-requirements.md` from its template. Work section by section: gather context,
create the file skeleton from the template, author one section per approval, then cross-check that the
HUD and pattern library agree with the systems index and the accessibility document. Every control
states its keyboard and controller path, focus order, remapping and scaling behaviour; every pattern
states when it applies and when it must not be used.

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

Delegate an audio pass through `game_studio_delegate` with the audio-director and sound-designer
presets: the brief names the systems or levels in scope, the sound categories, the mix targets and the
acceptance evidence. The upstream pipeline order and decision points are at
`workflow:team-audio`.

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
