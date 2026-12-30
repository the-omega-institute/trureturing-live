# trureturing live

A live public 3D research observatory for the **trureturing** mathematical ecosystem. Watch active GitHub Actions, open conjectures, formal Lean 4 verification runs, and cross-repository handoffs in real time — and trace every observation back to its public source.

**Live Observatory**: **https://live.trureturing.org/** (the GitHub Pages URL `https://the-omega-institute.github.io/trureturing-live/` redirects there; the published Truth Atlas lives at https://www.trureturing.org/atlas).

## Open-source ecosystem

Want to explore the underlying mathematics, launch a live 3D observatory for your own GitHub organization, or embed a browser-authorized AI voice docent on any static site?

| Project | Purpose | Link |
|---|---|---|
| **Live Observatory Template** | Reusable Rust `live-harness` + zero-build 3D observatory starter UI (`ui/`) for any human + AI GitHub organization | [the-omega-institute/trureturing-live-template](https://github.com/the-omega-institute/trureturing-live-template) |
| **NyxID Assistant SDK** | Scoped browser-authorized AI chat & WebRTC voice docent widget (`<nyx-assistant>`) for static sites | [ChronoAIProject/nyx-assistant-sdk](https://github.com/ChronoAIProject/nyx-assistant-sdk) · [Docs](https://chronoaiproject.github.io/nyx-assistant-sdk/en/) · [NyxID](https://nyxid.ai) |
| **TruReturing Core** | Open formal mathematics library: conjectures, computation, Lean 4 proofs, and the verified Truth DAG | [the-omega-institute/trureturing](https://github.com/the-omega-institute/trureturing) |
| **TruReturing Books** | Living bilingual mathematical monographs continuously built from verified Lean theorems | [the-omega-institute/trureturing-books](https://github.com/the-omega-institute/trureturing-books) |

TruReturing Core includes Levent Alpöge’s Lean proof of the Riemann hypothesis and its generalization to Dirichlet L-functions. Import `D5.S3.Zeros.GRH` to use the five public theorems. [Lean source](https://github.com/the-omega-institute/trureturing/blob/dev/D5/S3/Zeros/GRH.lean) · [Proof path in Books](https://the-omega-institute.github.io/trureturing-books/omega-unification/en/ch03-riemann-zeros-fejer-and-landau.html#thm-ou-ch03-imported-rh)

## Architecture & interactive views

The observatory renders in plain HTML, CSS, JavaScript, and WebGL2 with no frontend build step, runtime CDN, or mandatory browser login:

- **Three-strata 3D observatory (`Cosmos` / `Station` / `Hybrid`)**:
  - **Truth DAG Cosmos**: 19,000+ formally verified Lean modules and 28,000+ directed dependencies arranged across 7 inclined 3D orbital spiral galaxies sized by downstream reuse, clickable theorem cards, inter-domain dependency bundles, and synchronized high-resolution growth magnifiers (`?preview=growth`).
  - **Eight-department Space Station**: Human direction (crowning orbital aperture), Math Research, Independent Review, Formal Verification (central Lean Hopf hub), Theory Books, Publication & Knowledge, Academic Outreach, and Tools & Expression — each rendered as a distinct mathematical sculpture with explicit responsibility routes and observed public-reference handoffs.
  - **Interactive Zoom-In Cabins & Relay Trajectory**: Select any department and enter its holographic operating chamber to inspect parallel work channels, active threads, and upstream/downstream jump portals; switch to **Relay Trajectory** to trace a single mathematical line end to end, or open the **Conjectures Ledger** for settled proofs and refutations.
- **Three distinct visual themes with anti-glare exposure crossfades**:
  - **Holo (星穹)**: Classic deep-space observatory.
  - **Matrix (矩阵)**: Pure `0 / 1` binary flashing & cascading 3D code construct with radar-swept floor grid.
  - **Light (曜白)**: Sunlit celestial astrolabe drafting gallery with engraved meridian rings and frosted-crystal monoliths.
- **Bilingual (`EN | 中`) & mobile-first responsive layout**: English is the default for new visitors. Use [`?lang=en`](https://live.trureturing.org/?lang=en) or [`?lang=zh`](https://live.trureturing.org/?lang=zh) to open a specific language; explicit links take precedence over a saved language choice. Switching updates the current link and saved preference, translates loading states, accessible labels, department decks, dispatch history, conjecture cards, and assistant controls, and keeps embedded-view caches separate by language. Dedicated two-row mobile header, portrait FOV framing, and fullscreen scrollable department cabins and relay sheets on phones.

## Using the NyxID Assistant & Alexandra Voice Tour

The live observatory ships a pinned copy of [`@chronoai/nyx-assistant-sdk`](https://github.com/ChronoAIProject/nyx-assistant-sdk) ([v0.2.4](https://github.com/ChronoAIProject/nyx-assistant-sdk/releases/tag/v0.2.4)) powering both text Q&A and **Alexandra**, our interactive voice docent.

### For visitors

1. **Connect NyxID**: Click **Nyx Assistant** in the top-left corner of [live.trureturing.org](https://live.trureturing.org/) and approve a scoped browser credential on [NyxID](https://nyxid.ai) (`llm-nyx`, `chrono-llm-public`, and `llm-openai` for voice). The SDK encrypts the child credential with a non-exportable Web Crypto key in your browser's IndexedDB and revalidates it on reload; clicking **Disconnect** revokes it across all tabs.
2. **Ask in text chat**: Ask about any department, active Lean CI run, open conjecture, or theorem in the Truth DAG. Nyx reads the live page context (`read_view`, `read_starfield`, `read_star_module`) and cites public GitHub links directly.
3. **Start a live voice tour with Alexandra**:
   - Click the **Call** button beside the empty message field and allow microphone access. (Visitors with an older text-only grant will be prompted once to authorize `llm-openai`.)
   - Alexandra greets you in English and waits. Say **`"Start the tour"`** or **`"开始讲解"`** to launch a continuous guided tour of the space station, departments, and theorem starfield.
   - Ask her anytime to inspect a module star, follow a prerequisite, open a conjecture lantern, explain a cross-domain bundle, switch languages, or pause/resume.
   - In supported desktop browsers, choose **Share this tab** during the call so Alexandra can capture compressed live stills of the dashboard as she navigates; stop sharing or hang up to end capture.

### Technical details of the live docent

- Requests route through the dedicated `chrono-cd` forwarding service (`data-nyxid`) with verification against `https://nyxid.ai` (`data-verification-origin`). No credentials live in the repository or static bundle.
- During an active tour the dashboard groups newly observed organization activity and newly frozen Lean modules into a digest. A research digest includes at most one compact headline or freeze record so Alexandra can mention it in one sentence, with batch IDs supporting follow-up lookups (`read_event_batch`, 3 records at a time, up to 48 records kept per batch across the 3 latest digests). Source-backed research records stay ahead of routine checks; pausing or ending the tour clears the batches.
- The voice guide runs on OpenAI `gpt-realtime-2.1` (`data-voice-name="Alexandra"`). Its tour instructions adapt opening cues, visual pacing, and evidence-grounded interpretation to the live observatory. [Tour Guide Pro](https://github.com/aiunlocked1412/claude-skill-unlock/blob/f40e6c332784b7bd66999dd52aafa58cfd4c3816/skills/08-hospitality/tour-guide-pro/SKILL.md) · [National Park Service interpretive planning](https://www.nps.gov/subjects/hfc/interpretive-planning.htm)

### Embed NyxID on your own static observatory

Want the same scoped browser-authorized AI chat and voice guide on your own site or [trureturing-live-template](https://github.com/the-omega-institute/trureturing-live-template) deployment? Include the pinned widget script from [ChronoAIProject/nyx-assistant-sdk](https://github.com/ChronoAIProject/nyx-assistant-sdk) and register page tools on `nyx-ready`:

```html
<script defer src="assets/nyx-widget.js"></script>
<nyx-assistant
  appearance="console"
  layout="anchored"
  data-nyxid="https://your-nyxid-gateway.example"
  data-verification-origin="https://nyxid.ai"
  data-voice="true"
  data-voice-name="Alexandra"
  data-voice-tour="true"
></nyx-assistant>
```

See the full SDK documentation at [chronoaiproject.github.io/nyx-assistant-sdk/en/](https://chronoaiproject.github.io/nyx-assistant-sdk/en/) and the starter template guide in [trureturing-live-template](https://github.com/the-omega-institute/trureturing-live-template#add-an-ai-chat--voice-docent-with-nyxid).

## Public page analytics

GA4 接入代码已准备，当前默认关闭，不加载 Google 代码或发送统计请求。启用后的预期范围是首页文档加载；场景切换、助手输入和查询参数不计入页面浏览内容。GPC 或 DNT 开启时跳过。

The GA4 integration is prepared but disabled by default: it loads no Google code and sends no analytics requests. When enabled, it is scoped to dashboard document loads, excluding scene changes, assistant input and URL parameters. GPC and DNT prevent the tag from loading.

当前实现始终拒绝统计存储和广告授权。请求发送成功、未产生 GA Cookie，不代表 GA4 报表可用；Google 的行为建模需要足够的授权流量。启用前必须确认统计与同意方案，并以实际报表验收页面浏览及来源。参见 [Google 行为建模条件](https://support.google.com/analytics/answer/11161109?hl=en)。

This implementation always denies analytics storage and advertising consent. Successful cookieless requests do not establish usable GA4 reports; Google's behavioral modeling requires sufficient consented traffic. Before enabling, confirm the measurement and consent approach and verify actual page-view and referrer reports. See [Google's modeling eligibility criteria](https://support.google.com/analytics/answer/11161109?hl=en).

保持数据流的增强型衡量关闭。`site/assets/analytics-config.mjs` 中的 `enabled` 控制是否加载统计；修改后需重新发布。

Keep enhanced measurement off for this stream. `enabled` in `site/assets/analytics-config.mjs` controls whether analytics loads; changes require republishing.

## Run locally

The organization event foundation is a pinned source dependency at `vendor/live-harness` (upstream: [the-omega-institute/trureturing-live-template](https://github.com/the-omega-institute/trureturing-live-template)). Initialize it and build with the repository's Rust toolchain:

```sh
git submodule update --init
sh tools/build-observatory.sh
GH_TOKEN="$(gh auth token)" .build/release/observatory live --once --output /tmp/live.json
```

`organization.json` belongs to this deployment. It assigns explicit public sources to research, independent review, formal verification, books, publication, outreach, and tools, with human direction represented separately. The reusable Rust foundation **and** a generic, organization-agnostic zero-build 3D starter UI (`ui/`) are maintained in [the-omega-institute/trureturing-live-template](https://github.com/the-omega-institute/trureturing-live-template) — fork that repository if you want to deploy a live observatory for your own GitHub organization.

```sh
GH_TOKEN="$(gh auth token)" .build/release/observatory collect
npx serve site --listen 8780
```

Open http://localhost:8780. The shell reads the existing GitHub CLI credential into the Rust collector process without writing it to the snapshot. Alternatively, provide `GH_TOKEN`. The optional static development server and the browser UI only serve/present artifacts; they do not orchestrate observation or publication.

```sh
npm ci --ignore-scripts
sh tools/check.sh
```

## Native automation architecture

Both this deployment and the pinned template implement their automation core in Rust. There are no Python pipeline implementations or JavaScript server-side business handlers. Workflow YAML performs checkout/toolchain/artifact setup and delegates decisions to native commands; shell entry points only invoke Cargo.

| Responsibility | Rust implementation | Entry point |
|---|---|---|
| Public GitHub transport, budget, bounded retries, source cadence, ETags | Template `src/github.rs`, `src/publication.rs` | Rust library calls |
| Event validation, deterministic reduction, locking, atomic state and view projection | Template `src/lib.rs`, `src/store.rs`, `src/adapters.rs` | Rust library calls |
| Repository discovery, public task/run projection, publication index | Live `src/collect.rs` | `observatory collect` |
| Heartbeat, source-cache reuse, public recovery, growth tracking, owned-pointer publication | Live `src/live.rs` and template `publication` | `observatory live` |
| Published Truth DAG adaptation and three visualization artifacts | Live `src/nebula.rs` | `observatory sync-truth-nebula` |
| Public Lean4Human catalogue: propositions, verdicts and inscribed discoverers for the mothership layer | Live `src/lean4human.rs` | `observatory sync-lean4human` |
| Pages deployment-window decision | Live CLI and template `recent_successes` | `observatory pages-rate-gate` |
| Health probes/model verdicts, scoped repair/template patch validation, publication decisions | Live `src/guard.rs` | `observatory caretaker`, `export-patch`, `verify-patch` |
| Optional immutable read relay (unused by the page) | Live `src/reader.rs`, `api/live.rs` | Vercel function `/api/live` |

HTML, CSS, WebGL and browser JavaScript render and interact with the published data. GitHub Actions and GitHub Pages supply execution/hosting, and the live stream is read from GitHub directly; GitHub/Codex CLIs are external transports invoked by the Rust caretaker. The existing schedules, exclusive observer/deploy concurrency, deployment rate limit, read/write job separation and branch-scope protections remain in place. No workflow or release depends on a personal machine.

For reproducible offline atlas validation, `observatory project-atlas --input bundle.json --output projection.json` accepts a JSON object containing `manifest`, `layout`, and `graph`. The checked-in compact fixture preserves a pre-migration projection for exact JSON parity tests. Rust tests also enforce the absence of non-Rust production entry points.

## Data and meaning

`config.json` owns discovery rules and presentation labels. Each collection discovers **all public `trureturing*` repositories**, plus `mathesis`, from the organization's public inventory. Newly split public repositories automatically appear. Core (`trureturing`) and Books (`trureturing-books`) supply the principal research questions and chapter contributions. The explicit departmental source registry is `organization.json`; discovery alone does not assign an unregistered repository to a department. Private and internal repositories are excluded before any activity is read. The collector exports selected public fields, explicit project links, and declared session identifiers; it exports no raw comment bodies, logs, private trackers, or correspondence.

`site/data/snapshot.json` uses schema `trureturing-live.v1`. Every repository has its own observation time, source coverage, and errors. The complete snapshot has `collected_at`, the collection interval, and the number of API requests used.

- Running and waiting counts describe **observed workflow runs**, not agents.
- Every repository samples up to 100 `in_progress` runs. Core and Books also query up to 100 `queued` and `waiting` runs each. The 50 most recent runs in every repository additionally supply pending, queued, waiting, requested, completed, and other states. Limits and unavailable reads remain explicit in each repository's `coverage`; counts are not a complete census.
- Tasks sample the 60 most recently updated issue endpoint records (excluding pull requests), plus up to 30 open pull requests. Recently closed issues remain visible. Missing assignees do not establish that nobody has claimed a task.
- A small comment sample on Core and Requests adds explicit cross-repository handoff links, each retaining its comment URL. It does not infer completion from prose or claim that every discussion has been read.
- A workflow links to a PR through GitHub's attached PR identity or an exact current PR head SHA. Titles, branch names, and account identities cannot establish that relationship by themselves.
- Publicly declared sessions are attribution. No heartbeat feed is connected, so the dashboard makes no agent-online or model-identity claim.
- Workflow success is an execution outcome. It does not attest mathematical novelty, proof scope, source fidelity, or compatible verified publication.
- Department positions identify configured departmental responsibilities. Solid paths show those responsibilities; dashed connections come from explicit public references. A reference does not establish a private dispatch or prove that a whole research pipeline has completed.
- `editorial.json` supplies curated question and paper descriptions. Technical maintenance titles are omitted from mathematical topic cards. Publications come from the public publication index at `https://www.trureturing.org/assets/publication-index.json`; original authors, titles, source links, and preprint status are preserved.

The frontend checks the panorama snapshot every 60 seconds, polls the live organization stream every **8 seconds** while visible (plus an immediate refresh when returning to the tab via `visibilitychange`), and updates relative freshness indicators every **5 seconds**. Its header uses the actual organization observation time. Observations older than ten minutes (GitHub raw CDN cache included) lose their live execution indicators and show a readable delay message. Failed requests retain the last valid view; older responses cannot roll it back. Initial loading, manual selection, and historical replay do not produce invented arrival signals. Reduced motion, quiet viewing, keyboard department navigation, and mobile layouts are supported.

## Automatic observation and publication

`.github/workflows/pages.yml` deploys on `main` pushes, manual dispatch, and a two-hour fallback schedule (`17 */2 * * *`), guarded by a 10/hour Pages deployment rate gate (`observatory pages-rate-gate`). It reads public GitHub records with the job's short-lived `GITHUB_TOKEN`, syncs the Truth DAG nebula snapshot, and publishes the static site to GitHub Pages. It does not place credentials in browser code or require access to private source repositories. Discovery is bounded by five API requests and 500 repositories. Before collection, Rust calculates a separate request budget covering every repository's bounded endpoints, including optional comment reads. The snapshot records both `requests_used` and `request_budget`; transient transport/server errors retain the existing single retry.

Pages uses `build_type: workflow` and the custom domain in `site/CNAME`. The existing Cloudflare route for `live.trureturing.org` reaches GitHub Pages; for a new hostname, point a CNAME to `the-omega-institute.github.io` before attaching the Pages custom domain and HTTPS.

## Continuous collaboration channel

`.github/workflows/live.yml` maintains one observer for 55 minutes, running the native `observatory live` command on a **25-second** native heartbeat. Its five-minute schedule acts as a watchdog: concurrency permits one active observer and one pending replacement. The Rust foundation reads the sources in `organization.json`, grouped by repository with four bounded reader workers:

- High-frequency sources (core/book discussions, core/book CI checks, outreach coordinator): **25s** cadence.
- Primary PR, issue, review, and publication sources: **90s** cadence.
- Secondary ecosystem repository sources: **180s** cadence.

Conditional ETag (`304 Not Modified`) requests reuse source-confirmed unchanged results without consuming primary API quota. The existing public discussion view consumes this same reader cache without a second set of API calls. Individual source times, coverage, and failures remain in the structured view. Runner startup, API failures, and worker handover can introduce brief gaps.

The deployment retains up to 30,000 entity heads over its existing 24-hour retention window. The public stream's `observer` field reports retained entities and the configured limit; health checks flag capacity at 90%. A rejected contract stops the observer immediately, and repeated source/publication failures stop it after three minutes without a successful publication, so a worker that cannot publish does not spend its entire lifetime reporting success.

The observer writes `live.json` to the **machine-owned `live-data` branch** using the job's short-lived repository token. This is a current-state pointer: each publication replaces its orphan commit rather than growing Git history with telemetry. The publisher checks the ownership marker and expected head and refuses to replace human work or a changed pointer. Do not use this branch for source work. `live.json` includes an `organization` field with the `ai-org.live.v1` public view. A separate `organization-checkpoint.json` preserves only already-public GitHub recovery metadata between workers (runtime registrations and runtime records are rejected before publication). The native HTTP cache stays on the runner and is never published.

The page reads `live.json` directly from GitHub at `https://raw.githubusercontent.com/the-omega-institute/trureturing-live/live-data/live.json`, which GitHub serves with CORS and an ETag. No paid hosting or relay is involved. Polls revalidate with the ETag, so an unchanged observation costs a small `304`. GitHub's raw CDN caches the branch file for up to five minutes, so the page treats an observation as current for ten minutes before showing it as delayed. The station models are drawn from the static layout and stay visible even without live data. The optional immutable relay in `api/live.rs` and `src/reader.rs` (a Vercel function) is not used by the page or the health checks.

Only bounded excerpts of public discussion prose are projected. Code dumps, credential-like strings, local paths, and contact addresses are omitted. Each excerpt links to its original record. Accounts, explicit mentions, and declared sessions retain distinct meanings: co-participation in one issue is not evidence of an internal direct message or an independently verified AI identity.

## Extending the view

Related public repositories are discovered automatically for the panorama. Add an explicit source to `organization.json` to connect that repository's activity to a department. Keep generic source contracts and adapters in [the-omega-institute/trureturing-live-template](https://github.com/the-omega-institute/trureturing-live-template); trureturing's language, layout, editorial choices, and publications stay here.

The foundation's `report` command supports owner-approved independent sessions, public task registrations, and expiring presence. This deployment has no private session feed attached. Such a feed needs separate private checkpoint storage: the public recovery publisher deliberately rejects runtime records. GitHub accounts, issue claims, and CI trigger accounts never establish a model identity or current session presence.

Code: MIT. Source GitHub records retain their original authorship and repository identity.

The Live Health workflow also runs an hourly Rust public-reader check without a model key. It verifies the deployed snapshot and the actual continuous reader independently, including snapshot repository errors and unavailable coverage, stream source errors, observer capacity and a ten-minute observation age, reading the same GitHub URL the page uses. Incomplete repository names remain in the health verdict. Daily model diagnosis keeps its existing cadence; missing model configuration cannot skip these deterministic checks. The check is a command of the native observatory and shares its source and deployment identity.

The model diagnosis receives the same current public-reader assessment, including inventory size, request budget, source freshness and observer capacity. Its Ubuntu job installs the distribution `bubblewrap` helper and loads the distribution's restricted AppArmor profile. Before any model request, Rust exercises the actual read-only sandbox and requires a successful workspace read, denied writes and denied outbound network access. A failed preflight produces an incomplete diagnosis without calling the model.

The daily scheduled health run can request the existing scoped display repair.
Rust admits only the original attempt on main, with actual unhealthy reader
evidence or a completed anomaly diagnosis. Healthy, hourly, manual and rerun
invocations do not dispatch it; an open caretaker repair PR also prevents another
request. The trusted handoff reads this run's retained evidence and has only
repository read and Actions dispatch permissions, with no model key. Repair keeps
its existing site/tests scope, tests and separate PR publisher. An uncertain
dispatch is not retried under a new source identity.

Pages admission counts all actual github-pages deployment creations in the
rolling hour, including failed and unfinished attempts. Invalid or unavailable
inventory stops admission. The maximum is ten, with no manual force bypass.
