# Pinding

Pinding (GamePlug remains the functional/project identifier in code and protocols) is a local-first, open-source AI game-making and modular assembly platform:

- **Make games with AI**: start from a one-sentence game idea; AI breaks down requirements, selects standard modules, plans art and assets, and generates a new project in one step.
- **Generate games from modules**: you can also reverse-engineer and register an open-source game, let AI decompose modules, connect interfaces, and clean data, then assemble a new game from standard modules (pure module assembly does not require AI assistance).

When assets are missing, fill them in through the creation workshop. The platform also provides asset management, playability checks, data normalization, and project packaging/export.

- **Current version**: v0.1.0 first public preview: two game project examples and 21 standard modules selected in the current release manifest.
- **README versions**: the public release provides `README.md` and `README.zh-CN.md`; when creating a release branch or supplementing a version, please update `README.zh-CN.md` as well. Thank you.
- **How it runs**: local Python service plus a browser dashboard (default `http://127.0.0.1:8765`).
- **Repository boundary**: platform code, public documentation, and the sample games and standard modules selected in the release manifest enter Git; other game source code, downloaded archives, and private registry data do not enter Git.

## What It Can Do

- **Make games with AI**: in **Make Game → One-click AI**, enter a game idea and generate a new project by combining standard modules.
When a game system module is missing, AI can build it automatically, but stability is not guaranteed. Fill missing assets by style in the creation workshop (pixel art, high-definition art, and sprite-sheet animation are supported). When platform AI is configured, real models are used; otherwise the platform falls back to local rules and the flow can still run.
- **Find games**: search GitHub game projects.
- **Manage games**: manage the local game library under the root directory.
- **Decompose modules**: use `modules.json`, `interfaces.json`, and adapter tables to record the interfaces provided and required by modules; browse modules and source entry points by category. **Module decomposition, module linking/interface mapping, and data-cleaning configuration require AI participation** (see “AI Participation Nodes” below).
- **Assemble games**: two modes are available.

**Requirement-tag mode**: requirement tags → recommend and preselect feature cards → automatically add dependencies and pair connections → professional node canvas / recipe JSON → save recipe.

**Manual-selection mode**: select feature cards → automatically add dependencies and pair connections → professional node canvas / recipe JSON → save recipe.

  **Assemble verified standard module packages in topological order from `game-registry/module-packages/standard-shell/`** to generate a new project (cross-game mixing is supported; the platform no longer copies an entire image of one game).

Assembly gate: only standard module packages with `language.status=verified`, `contract.status=complete`, existing Python/HTML entry files, and passing syntax checks can participate in assembly.
- **Manage assets**: browse art resources (including the public open-source UI asset library), audio resources, and code-synthesized sound effects across projects; filter by usage/source and use AI-assisted batch annotation.
- **Use tools**: the **Auxiliary Tools** page at the end of the game library organizes game-making tools by art, audio, code, and character synthesis, showing licenses, platform integration status, and one-click launch availability.
- **Normalize data**: configuration-driven data normalization turns game data into unified JSON, CSV, and validation reports.
- **Convert languages**: **Language Conversion** defaults to full-copy localization: it scans HTML/HTM, JS/TS/JSX/TSX/MJS/CJS, GDScript, Java, C#, C/C++/H/HPP, Lua, Go, Rust, and CSS across the whole project and selects all convertible files by default. The 12 items per page are display-only and do not limit processing volume; cross-page selection retention and search are supported. Chinese, English, and bilingual output modes are provided. The process generates the `i18n/gm028_texts.js` text-key table and on-demand language helper files (such as `GPI18n.java/cs`, `gp_i18n.hpp/lua/go/rs`, and `gm028_texts.gd`), and connects source text to language keys. A full batch snapshot is saved before execution; results are divided into converted, pending confirmation, skipped, and failed, and the whole batch can be undone. The original D11 source migration (multi-language source code → Python logic + HTML/JS interface) remains collapsed at the bottom of the page; outputs are still written to `converted-output/` without modifying the original project.
- **Export projects**: select files and modules and package them with the assembly recipe into a standalone export directory and zip, including startup instructions and a version manifest.
- **Traceability**: version/branch/commit/rollback, plus one-click archive snapshots.
- **Language switching**: the interface has supported Chinese/English switching since v0.51.

## Feature Overview

| Tab / Module | Main capabilities |
| :--- | :--- |
| Search & Favorites | GitHub keyword search. |
| Game Library | Root-directory scanning and registration; type filters (All / Games / Tools & Frameworks / Reference / Pending Confirmation). |
| Auxiliary Tools | A page at the end of the game library: filter and search by Art / Audio / Code / Character Synthesis; cards show license, platform integration status, one-click launch, repository link, and tags; aggregates `game-registry/help-tools.json` and existing external tool registrations with `type=tool` in `plugins`. |
| Module Library | Module index, standard interface dictionary, source adapter table, range and category filters, source/directory viewing; each card shows language status (not unified / pending verification / unified), interface contract (missing interfaces / partial / complete), and pluggable or blocking reasons. The “Edit Modules” range tab adds a left-side **50-subsystem matrix** with 36 subsystems; after selection, a second column lists the classes and functions of matching modules (multi-select grouped by subsystem). |
| Plugin Management | Validate and import legacy plugins according to `gameplug.module/1.0`; since v0.43, legacy plugins are marked non-pluggable by default and must be upgraded to `gameplug.module/2.0` standard module packages. Enable/disable/delete plugins and check dependencies and conflicts. |
| Make Game | One-click AI mode (enter a game idea → AI generates requirements/modules/art planning/acceptance checklist → applies it to assembly and generates a new project in one step → fill missing assets in the workshop); manual mode: ⓪ requirement tags → ① feature-card selection (only pluggable modules that pass the standard package gate are shown) → automatic pairing / ② professional node connections / recipe JSON / parameters and field mapping → assemble standard module packages from the standard shell to generate a new project → package and export. |
| Game Asset Management | Art resources (images, atlases, fonts, code-drawn assets; including the public open-source UI library; usage categories UI / Scene / Character / Font / Other; source filters Existing Integration / AI Generated, source/public-library badges, batch usage/tag editing), style library (v0.47: upload a style reference → UI/character/scene style cards → style samples → match existing assets by dimension → confirm style tags; card style badges and style filters; use a real image API when an AI key is available, otherwise use local placeholder images), skin packs → specification validation and before/after preview → one-click apply/backup/rollback/history/zip export; validation preview lists missing slots and AI can fill them; applied history can package a finished skin zip in one click; v0.50: skin-pack cards, validation details, and active history rows can launch a preview with one click through `/skin-preview/` virtual hosting of an H5 project), code references (read-only scanning of HTML/CSS/JS/TS/Python/Godot/atlas references, grouped by resource → code file/line/module, with missing-asset warnings), AI coupling (suggested preview and editable usage/slot/module mapping → confirm copying and writing the `window.GP_ASSETS` manifest plus optional HTML marker blocks → one-click rollback/history), audio resources, AI generation, asset reuse/copy/annotation, creation workshop (v0.55: pixel art / HD art / composition table / sprite sheet · pixel animation entries; outputs are automatically classified as art resources; v0.59: sprite-sheet entry adds background removal / unified foot line / palette locking / QC, and export adds Aseprite JSON atlas / Godot SpriteFrames / animation.json 3.0 animation packages), project art packs (v0.56: locked project art sets / reusable semi-finished sets / create new / extract default set / copy / associate with a project; Make Game shares the same data). |
| Data Normalization | Configuration-driven `js_esm` / `csv` / `json` data-source cleaning; outputs standard JSON, CSV, and validation reports. |
| Language Conversion | Full-copy localization by default: scans HTML/HTM, JS/TS/JSX/TSX/MJS/CJS, GDScript, Java, C#, C/C++/H/HPP, Lua, Go, Rust, and CSS; 12 items per page are display-only while cross-page selection covers every convertible file; Chinese / English / bilingual modes; file classification (convertible / suspected / no copy / modification forbidden / parsing failed); incremental merging with existing text tables, generation of `i18n/gm028_texts.js` and on-demand language helpers, and writing back HTML attributes and source strings (logs, resource paths, constants, and matching patterns remain conservative pending confirmation); batch snapshots/undo, four result categories, and reports; when AI is available, structured actions are returned and validated by the platform, otherwise the local-rule path is used. The collapsed D11 project conversion remains at the bottom, writing outputs to `converted-output/` with validation and history. |
| AI Access | OpenAI-compatible interface configuration, connection test, and unified prompt trial; keys are stored locally and only the tail is displayed. |
| Language Version | Interface switching supported since v0.51. |
| Cache Settings | v0.52: a **Cache Settings** tab `#tab-cache` was added to configuration groups. Adjust the “first scan file count” (1–5000, default 500) and “cache auto-release period in days” (1–30, default 3), view scan/style/reference/memory cache status, and release all caches immediately. The asset toolbar adds **Continue Scanning**; project filtering automatically scans the next batch for the current project, and refreshing assets resets scan cache and rescans the first batch. |
| Versions | View branches and commits, switch versions, and roll back. |

### Game-Making Workflow

```text
① Make a game from natural language (remember to configure the API)
② Manual mode
Requirement tags (optional)
   ↓ recommend and preselect
Select feature cards (multiple projects for the same feature are aggregated into one card)
   ↓ automatically add dependencies / check conflicts / pair by interface
Automatic pairing results ── Professional node canvas (manual connections, parameters, field mapping)
   ↓                           ↓
Save assembly recipe JSON (gameplug.recipe/1.0)
   ↓
Generate a new project from the recipe (standard shell + verified standard module packages in topological order; no original game image copy)
   ↓
Package and export the project (file/module selection + recipe + startup instructions + version manifest)
```

## Quick Start

### Requirements

- Python **3.10+**
- A modern browser (Chrome / Edge / Firefox / Safari)
- Optional: `openpyxl` (used to synchronize `game-master-registry.xlsx`; other platform functions remain available if it is not installed)

```powershell
pip install openpyxl
```

### Start

**Windows**: double-click `start-platform.bat` in the project root (it automatically finds Python, starts the service, and opens the browser; if the service is already running, it only opens the page).

Or start manually:

```powershell
python server.py
```

Then open **http://127.0.0.1:8765** in your browser. On macOS/Linux use `python3 server.py`.

> Do not double-click `index.html` directly through a `file://` URL: the page will show a red warning bar and cannot call local APIs. Access it through `http://127.0.0.1:8765`.

The service and dashboard use the following local runtime directories. Their folder skeletons are kept in the public repository with empty `.gitkeep` placeholders; actual data is created on demand and never committed:

```text
game-library/            Game source code and local projects
game-library-archives/  Original archives downloaded from favorites
game-registry/          Registries, module indexes, interface dictionaries, adapters, normalized data, plugins, standard module packages (module-packages/), assembly recipes, etc.
csv-data/                Normalized CSV exports
exports/                 Project packaging and export output
converted-output/       Language conversion output (python/, web/, conversion notes, convert_report.json)
ai-config/              AI interface configuration (contains API keys and is not committed to Git)
```

## Typical Workflow

1. **Register a game**: in **Search & Favorites**, search or paste a repository. Review candidate cards, then click **Auto Download** (or **Direct Auto Download**). AI can first read [`skills/gameplug-github-intake/SKILL.md`](skills/gameplug-github-intake/SKILL.md) for search, preview/dedup, download, type judgment, and attribute validation. You can also place a local project in `game-library/` and scan/register it in the Game Library.
2. **Create registration analysis tables**: local AI follows [`skills/gameplug-game-register/SKILL.md`](skills/gameplug-game-register/SKILL.md) to generate `game-registry/source-analysis/<game-name>_source_directory_classes_methods.xlsx` for a new game. **The second sheet is fixed as the README Chinese translation sheet** (full Chinese translation of an English README; a Chinese README is fully included with a note), followed by file directories, core definitions, modules/call chains, and per-source-file class/method details. The path is written back to `sub_tables` in `library.json` and the master registry is rewritten. This is required before module decomposition.
3. **Build modules and interfaces**: AI (through platform integration or a local AI workspace) reads source code and writes `game-registry/modules.json`, `interfaces.json`, and `adapters/` adapter tables. The platform uses them to generate the module library and assembly directory.
4. **Assemble a game**: in **Make Game**, select requirement tags or directly select feature cards (only pluggable standard module packages that pass the gate are listed) → automatic pairing or professional node canvas → save the recipe (saving is blocked when nodes fail the gate or lack interfaces) → assemble a new project from `game-registry/module-packages/standard-shell/` according to the recipe.
5. **Manage assets and data**: annotate, reuse, or generate assets in **Game Asset Management**; clean game data in **Data Normalization**.
6. **Convert project languages**: in **Language Conversion**, select a project and source files (batch by module; JS/TS is the pilot). Select Python logic + HTML/JS interface as the target and click start. When platform AI is configured, AI generates complete logic and interface; otherwise the local-rule initial skeleton is used. Outputs are in `converted-output/<name>_<timestamp>/`; validation results, TODOs, and notes are in the conversion notes. Writing conversion results into the `standard/` directory of standard module packages is not connected yet.
7. **Export the project**: select files and modules in **Project Packaging/Export** to generate an export directory and zip.
8. **Archive**: use **Archive** in the top bar or the **Versions** tab to save snapshots, view commits, and roll back.
9. **Personal mode**: use any search bar in the workbench and enter “archive” or “versions” to save snapshots, view commits, and roll back.

## AI Skills (Required Skill Packs)

The [`skills/`](skills/README.md) directory in the repository root contains the five essential AI skills for this project (public versions with paths relative to the repository root; attach them directly to an AI workspace skills directory, or ask AI to read the corresponding `SKILL.md` first):

| Order | Skill | Entry | Purpose |
| :---: | :--- | :--- | :--- |
| 0 | Platform operations `gameplug-platform-ops` | [`skills/gameplug-platform-ops/SKILL.md`](skills/gameplug-platform-ops/SKILL.md) | Service startup, directory conventions, page tabs, common operations, API reference, and troubleshooting. |
| 1 | GitHub intake `gameplug-github-intake` | [`skills/gameplug-github-intake/SKILL.md`](skills/gameplug-github-intake/SKILL.md) | GitHub candidate search, preview/dedup, automatic download/extraction, `game/tool/reference` judgment, attribute validation, and writing `library.json` and the master registry. |
| 2 | Game registration `gameplug-game-register` | [`skills/gameplug-game-register/SKILL.md`](skills/gameplug-game-register/SKILL.md) | Register new games: write `library.json`, generate source-analysis xlsx (second sheet fixed as the README translation sheet), write back `sub_tables`, and update the master registry. |
| 3 | Module decomposition `gameplug-module-decompose` | [`skills/gameplug-module-decompose/SKILL.md`](skills/gameplug-module-decompose/SKILL.md) | Read source code and decompose functional modules into `modules.json`; includes `scripts/validate_modules.py` for validation. |
| 4 | Data normalization `gameplug-data-normalize` | [`skills/gameplug-data-normalize/SKILL.md`](skills/gameplug-data-normalize/SKILL.md) | Write/modify cleaning configurations, run `normalize_cli.py` or platform buttons, and output standard JSON / validation reports / CSV. |

## AI Participation Nodes (Important)

This platform is **not pure rule-based automation**: module decomposition, module linking (interface mapping), and data-cleaning configuration require semantic judgment from reading source code, so AI participation is required. Choose one integration method:

1. **Integrate AI in the platform**: configure an OpenAI-compatible interface (`base_url` / `model` / `api_key`) on the **AI Access** page and call models through platform buttons or backend APIs. Keys are stored only in local `ai-config/ai_config.json` and do not enter Git.
2. **Deploy a local AI workspace**: use a local AI workspace/CLI, follow the skills in [`skills/`](skills/README.md) to read source code and execute tasks, and write results back to `game-registry/` (`gameplug-github-intake` for GitHub download/registration/classification, `gameplug-game-register` for game registration, `gameplug-module-decompose` for module decomposition, `gameplug-data-normalize` for data normalization, and `gameplug-platform-ops` for platform operations). The platform pages only read the results.

> Current status: the platform already supports AI configuration, connection tests, unified prompt trials, and OpenAI-compatible image API calls for asset generation. Decomposition, cleaning, interface mapping, and wiring are currently performed mainly by local AI according to skills and saved to disk; one-click AI decomposition/mapping buttons on the page are not implemented yet.

| Process node | AI access | What AI does | Output / location |
| :--- | :--- | :--- | :--- |
| Search and type judgment | Optional | Judge whether a repository is a game / tool framework / reference; translate card descriptions. | Currently rule classification plus a translation interface; type can be changed manually. |
| Game registration and source analysis | **Required** | Write registration metadata to `library.json`; generate the source-directory/classes/methods xlsx (the second sheet is the full README translation; a Chinese README is fully included). | `game-registry/library.json`, `game-registry/source-analysis/<game-name>_source_directory_classes_methods.xlsx`, `game-master-registry.xlsx` (skill: Game Registration). |
| Post-download module decomposition | **Required** | Read README, entry files, and source code; decompose modules by function; write name, description, `scope`/`role`/`tags`, `provides`/`requires`. | `game-registry/modules.json` (skill: Module Decomposition). |
| Module linking / interface mapping | **Required** | Map real source symbols and fields to standard interface keys in `interfaces.json`; judge `mapped` / `partial` / `gap` / `correction`; write field mappings. | `game-registry/adapters/<code>.json` plus module `provides`/`requires`. |
| Data cleaning / normalization | **Required during configuration** | Read source data structures, write/modify `normalize_configs/<code>.json`, decide field mappings, enum/ID unification, and which tables use adapters. | `game-registry/normalize_configs/`; execution uses the deterministic `normalize_cli.py` / platform button and outputs `normalized/`, `reports/`, and `csv-data/`. |
| Assembly / card selection and wiring | Optional (recommended for complex mapping) | Recommend feature cards from requirements; generate connections, parameters, field mappings, and recipe JSON in the professional canvas (rule pairing only provides candidates). | `game-registry/assembly-recipes/<id>.json`. |
| Asset reuse and AI generation | Optional | Annotate usage/tags/license and write generation prompts; call `local_svg` / ComfyUI / OpenAI image APIs. | `asset_meta.json`, `asset_generations.json`, project asset directories. |
| Packaging/export and acceptance | Optional | Check selected files/modules and read startup instructions and acceptance logs. | `exports/<name>/`. |

### Does module linking also require AI?

Yes. Module linking has two layers:

- **Key-level pairing** (a module’s `provides` interface key has the same name as another module’s `requires` key) can be paired automatically by platform rules.
- **Real source-code mapping** (for example, mapping `ELITES` and `hpSec` in `enemies.js` to `hp` in the standard `monster.catalog` interface and judging gaps/corrections) requires AI to read code and produce adapter tables and field mappings.

## Standard Module Packages

Game modules and plugins use the `gameplug.module/2.0` standard module package manifest. The directory is `game-registry/module-packages/<game-code>/<module-code>/`:

```text
module.json
standard/python/main.py     # Standard logic entry (Python; can define register(context))
standard/web/index.html     # Standard UI entry (HTML/JS)
```

`module.json` must contain at least `schema / id / name / version / origin / source / language{source,standard,status} / contract{status,entry{logic,ui},provides,requires} / params / files`. The standard language is fixed as `python+html`; status progresses `raw → converted → verified`. Interface contract status is `complete / partial / missing`.

**Assembly gate**: `AssemblyManager.catalog()` outputs `pluggable` and `blocked_reasons` for every module. `plan / graph_plan / save_recipe / generate_project` uniformly block modules that are not `verified`, do not have a `complete` contract, lack standard entries, fail Python syntax checks, or are legacy `gameplug.module/1.0` plugins. Module library cards show language/interface status and blocking reasons; the Make Game list only shows pluggable modules.

**Standard modules selected in the current release manifest**: 21.

### Two Maintainable Projects (First Registry Batch)

| Project | Type | Data file | Tables |
| :--- | :--- | :--- | ---: |
| Three Rooms Dungeon ARPG (`three-room-dungeon-arpg`) | Code constants | `sample-games/three-room-dungeon-arpg/dungeon_core.js` (`HERO_DEFS`: 4 heroes / `ENEMY_DEFS`: 6 monsters including the boss / `ROOMS`: 3 rooms) | 3 |
| Cute Monster Siege (`cute-monster-siege`) | CSV tables | `sample-games/cute-monster-siege/data/*.csv` (15 tables: active items, modifiers, divine weapons, blessings, global configuration, events, meta progression, monsters, chaos contracts, privileges, rarities, curios, sets, states, weapons; saving rebuilds `data/tables.js`) | 15 |

- Constant parsing: extract `const NAME = {…}` / `[…]` literals from JS/HTML source and evaluate them with Node.js `new Function('return (' + literal + ')')`. Expression references in `BEHAVIOR_CONFIG` (such as `CAVE_BUILD_COST`) are extracted again by dependency and substituted before evaluation. If extraction fails, the original `const NAME = …;` text is stored as one line without raising an error.
- Table structure: objects become one `{key: value}` row; arrays become one row per item; objects/arrays inside cells are compressed into JSON strings for display.

### Auxiliary Tools Page

- Location: the secondary tab at the end of the game library: **Game Library → Search & Favorites → Auxiliary Tools**. Other top-bar groups are unchanged.
- Display: category filters (All / Art / Audio / Code / Character Synthesis), keyword search, and refresh. Each card shows the license, platform integration status, one-click launch availability, repository link, and tags.

## Running Source-Code Games

The first button in the button row of a game-library card (for entries whose local directory exists) is **Run**. It dispatches by project type:

| Project type | Detection rule | Run method |
| :--- | :--- | :--- |
| H5 web | `index.html` exists in the root | Open `/game/<game-code>/index.html` in a new tab; the service statically hosts that project directory (path traversal returns 403). |
| Python | `main.py` or another `*.py` exists in the root | Automatically select an interpreter that can import the third-party libraries required by the entry and start a subprocess (`GAMEPLUG_PYTHON` takes priority); working directory is the project root. Repeating the action for a running game shows an “already running” message. |
| Godot | `project.godot` exists in the root | Use local Godot (`GAMEPLUG_GODOT` or automatic search under `Godot*/`) with `--path <project directory>`. |
| Node/TS | `package.json` exists in the root | Not supported yet; the status bar explains why. |
| Other | No entry found | Shows that no entry file was found. |

- API: `POST /api/game/run` with body `{"id": "<game code or record id>"}`; returns `{ok, mode, url|pid, message}`.
- Subprocess output is written to `logs/<game-code>_<python|godot>.log` (local directory, not in Git).
- Cards with `status=error` or no local directory do not show the Run button.

## Directory Structure

The public repository uses English names by default. Windows users can switch the local tree with `A_点一下变中文.bat` and `A_click_to_English.bat`; `path_layout.py` maps both layouts at runtime.

Core source layout (only `language.csv` is expanded; other directories are not expanded):

```text
.
├─ index.html                                  Single-file frontend dashboard (inline CSS/JS)
├─ server.py                                   Local HTTP service (Python standard library + optional openpyxl)
├─ start-platform.bat                          Windows one-click startup
├─ project-data-tables/                        Project data tables and UI text
│  └─ CSV/language.csv                         Semantic-key UI text table (id / Chinese / English)
├─ sample-games/                               Two demo games included in this release
├─ standard-modules/                           21 standard modules included in this release
├─ skills/                                     Five public AI skill packs
├─ tools/                                      Helper scripts (structure_rename.py for layout switching)
├─ industry-news/                              Default asset-site configs and bundled site data
├─ ai-config/                                 Runtime placeholder: AI interface config (keys never committed)
├─ asset-library/                             Runtime placeholder: public asset library and project art pool
├─ exports/                                   Runtime placeholder: project export output
├─ external-downloads/                        Runtime placeholder: external asset-site downloads
├─ game-library/                              Runtime placeholder: local game source code and projects
├─ game-registry/                             Runtime placeholder: registries, module indexes, adapters, recipes
├─ logs/                                      Runtime placeholder: service and runtime logs
├─ maintenance-data/                          Runtime placeholder: maintainable projects, versions, external files
├─ previews/                                  Runtime placeholder: previews, QA playtests, acceptance files
├─ .gitignore
└─ README.md
```

Runtime directories are committed with empty `.gitkeep` files so the repository layout is visible; actual game libraries, registries, exports, logs, AI configuration and other runtime data are created locally on demand and are not committed.

> `game-registry/module-packages/` is the single module root: `<game-code>/<module-code>/` contains standard module packages, `generic-modules/` contains generic module definitions, and `standard-shell/` is the unified runtime base for generated projects (Python `app.py` + HTML/JS page shell).

## Data and Security

- The service listens only on `127.0.0.1:8765` and is not exposed to the network.
- AI API keys are written only to local `ai-config/ai_config.json`; the page shows a masked tail and keys do not enter Git.
- File-access APIs are restricted to the project root and block directory traversal.
- The repository does not contain third-party game source code, art, audio, or fonts. Before publishing or distributing game content processed by this platform, confirm the original project license and asset authorization.
- **Remove from Game Library** only modifies registration and does not delete local files; **copy assets** only copies and does not move source files.

## Current Boundaries

- The assembly system is **static validation + file assembly/generation**. It does not execute module or plugin code during generation and does not modify original game source code. A generated project loads modules only after `python app.py` runs the standard shell.
- Module decomposition, module linking/interface mapping, and data-cleaning configuration depend on AI semantic judgment. Without AI integration, they must be maintained manually or roughly handled by rules; one-click in-platform triggering is not implemented yet.
- **Generate a new project from a recipe** copies the base from `game-registry/module-packages/standard-shell/` and copies each verified standard module package’s `standard/` directory in topological order, then writes `app_manifest.json`, `wiring.json`, `web/modules_manifest.js`, `.gameplug/applied_recipe.json`, and `APPLIED_CHANGES.md`, and registers the result in `game-library/`. Modules from different games can be mixed. The legacy path that generated a project by copying an entire original game image has been removed.
- **Language Conversion** currently writes outputs only to `converted-output/`; it does not yet write back into `module-packages/.../standard/` or automatically advance status to `verified`. Complete module conversion, branch/diff reports, and behavior comparison tests remain future work.
- Project packaging/export is deterministic copying and packaging; dependency pruning and export-package runtime comparison are not implemented yet.
- AI image generation supports built-in `local_svg` (offline), local ComfyUI (default `http://127.0.0.1:8188`), and OpenAI-compatible image APIs (requires a key); the latter two require their corresponding services to be available.

## Contributing

Issues and pull requests are welcome. Before submitting:

1. Do not include third-party game source code, art, audio, fonts, or unauthorized assets.
2. Do not include `ai-config/`, API keys, local paths, or private data under `game-registry/`.
3. Explain the goal and acceptance method before changes, and update related documentation after changes.

## License

This project is licensed under [Apache License 2.0](LICENSE) (Copyright 2026 Pinding contributors), with [NOTICE](NOTICE) attribution and brand statements.

**Brand and name use**: the Apache-2.0 license covers code and documentation and permits use, modification, redistribution, and commercial use. The names, logos, and official release channels of “Pinding” are not licensed under Apache-2.0; GamePlug is only the functional/project identifier in code and protocols. When redistributing, retain `LICENSE`, `NOTICE`, and copyright/attribution statements; modified files must be marked as changed. Modified or repackaged versions must use a different name and indicate their source, must not imply an official release, and must not use the Pinding name or logo for commercial endorsement without permission.

Third-party assets used by the example games (such as Superpowers CC0 assets) remain owned by their respective authors and follow their own license terms; see the third-party section at the end of `LICENSE` and the license files included with each directory.
