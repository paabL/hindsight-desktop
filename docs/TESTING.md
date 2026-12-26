# Testing Hindsight Desktop

## Native core and API contract

From the repository root:

```sh
swift test --disable-sandbox -c release
```

XCTest covers the API client, ViewModels, confirmations, files, cost estimates, and
service safeguards. Client tests compare requests with `docs/openapi.json` and decode
both minimal and complete responses. Do not edit generated models by hand.

After changing the contract, update `docs/openapi.json`, run
`python3 scripts/generate_models.py`, then rerun the tests.

`TransportSecurityTests` uses two temporary loopback HTTP servers to check real
redirects: a same-origin redirect preserves the request, while a cross-origin
redirect receives neither credentials nor document content. These tests require
permission to bind local ports. Other tests cover cancelled requests, restored
server addresses, and rejection of misleading hostnames.

### Server 1.2 and earlier versions

`Server120Tests` and `desktop/tests/server120.test.mjs` cover recall's `rerank`
options: inherit the bank setting, enable, disable, and omit them on server 1.1.
They also check confirmed bank settings and `split_by=model` usage statistics.

Specialized services use indicative hosted prices. Statistics do not identify
the provider or endpoint, so they do not prove that a call was billed. Local
inference has no per-token service charge. Changing servers clears the readings;
failures remain visible and retryable; changing prices also revalues cached data.

From `desktop/`, `npm run test:models` checks search controls, bank switches,
indicative costs, and Hindsight model choices with synthetic data at two window
widths.

The settings catalog supports `hindsight` for decision, reranking, and embedding
models. Dedicated keys may be left empty after `hindsight-admin cloud login`.
Recall → Filters applies prune/dedup choices only to the current request; persistent
defaults belong in Bank Configuration → Configuration → Recall. Recall needs a configured decision
model. Changing embedding models requires reindexing; changing rerankers does not.

## Native bridge and frontend

From `desktop/`:

```sh
npm run bridge:build
npm test
npm run build
```

Bridge tests use a fake HTTP server, in-memory settings, and temporary files. They
check that reads do not write, reflect waits for confirmation, confirmations cannot
be replayed, deletions require the expected text, changing banks invalidates pending
requests, file reads stay within the selected folder after resolving symlinks, and
unsupported URLs or commands are refused. Retired subscription-quota commands are refused without reading credentials or
contacting subscription services.

`OperationCountTests` and `desktop/tests/operations-retry.test.mjs` keep `/stats`
deliberately stale while retrying synthetic failures. They check that live counts
match the selected list, including a failure that returns after retry, a refused
retry, and no remaining failures. Counts use totals across all pages; type/parent
filters do not narrow the summary. Counter reads fetch at most one row per status
and never force expensive bank-stat recomputation. These tests use no real model
calls or user-bank writes.

## Browser rendering

```sh
cd desktop
npx playwright install chromium
npm run test:ui
npm run test:i18n
node tests/navigation-ui.mjs
node tests/consumption-ui.mjs
```

Rendering tests use synthetic data. They visit views, open documents and summaries,
search facts, filter sources, inspect the graph, exercise shortcuts, and check both
themes. Language checks cover English and the optional French interface. Screenshots
are written to `desktop/screenshots/`.

The model settings test measures the label and control positions inside
Bank Configuration, including the expanded options. It checks that switches
and sliders stay beside their labels at the minimum window width and on a
wide screen. The usage test also checks the daily budget checkbox alignment.

The navigation regression checks the eight bank entries, the three global
entries and all nineteen routes, including existing links. It covers contextual tab selection, remembered
tabs, browser back/forward, the command palette, `⌘1…7`, invalid numbered shortcuts,
English/French labels, accent-insensitive group search and the minimum window
width. It checks Recall and Reflect independently, source navigation from
Entities, and creation and cancellation in Pages. The native bridge tests
confirm that a page is submitted only after approval. Facts checks cover the single bank search (words on submit, type at once,
nothing sent while typing), source reading, loaded-versus-total counts and
**Clear search**. The language check also
checks the fixed native titlebar reserve while attempting sidebar scrolling in
both themes at three widths. Public screenshots use an isolated fictional bank,
not a user's server or local folder.

### Public screenshots

From `desktop/`, run `npm run docs:screenshots`. This captures Home (both
themes, for the README), Models, Documents, the folder catalog and account indicators into
`docs/images/` using the real frontend, fictional fixtures and a mocked native
host. Captures run with reduced motion, so counters and bars show their final
value. External page requests are blocked. No installed app, account, memory
folder or real server is accessed. Inspect all resulting images before publishing. The i18n regression keeps its Home capture in
`desktop/screenshots/overview-i18n.png` and does not overwrite the README image.

Browser tests do not verify native Tauri dialogs or macOS permissions. Check those
in the packaged app.

### Documents and folder catalog performance

`node tests/sources-ui.mjs` checks a 12,000-row synthetic catalog, late reader
responses, selection updates without closing the reader, cached navigation and
navigation during collection. `sources-background.test.mjs` holds a document
inventory response while switching banks and verifies that collection does not
block the bridge or call Hindsight. `sources-folders.test.mjs` drives the real
bridge with two fictional banks: each lists only its own folders, a catalog opens
only in the bank its policy names and is an ordinary folder elsewhere, removing
the open folder returns to the list, and nothing is written to the server.
`source-snapshot.test.mjs` checks incremental updates, ordering, removals and
stale revisions. `sources-bank-ui.mjs` keeps a catalog whose policy names another
bank read-only, and `sources-no-catalog-ui.mjs` covers a catalog that disappears
while open.

Run the native suite in release mode after changes to source caching or concurrent
loading. `MemoryWorkspaceTests` covers same-size edits with restored modification
times, replaced symlinks, immediate manifest display and confirmation revalidation.
The benchmark procedure and measured limits are in [SOURCES-PERFORMANCE.md](SOURCES-PERFORMANCE.md).

### Concurrency and large-data stress

From `desktop/`, run `npm run test:stress` with an installed Chrome. These tests
use fake native hosts and synthetic data, and run sequentially to avoid competing
for browser resources:

- `app-state-stress.mjs`: 20,000 operations, progressive rendering, 12 reversed
  status replies, two simultaneous details, bank and demo switches, and the
  Documents list: the former `#coverage` link, loading before the folders arrive,
  opening a folder and switching banks from it. Nothing is tracked on navigation.
- `sources-races-ui.mjs`: 12,002 sources, repeated inclusion changes, reversed
  reader replies, deleted/changed files, server and bank changes, and archive
  status filters.
- `model-workflow-stress.mjs`: repeated preparation/save controls, rejected field
  updates, stale dialogs, validation, keyboard behavior and 8,000 model choices.
- `graph-stress.mjs`: dense graphs, rapid selections, replies delivered out of
  order, selection failures, and source requests completed after closing a view.

`operations-polling.test.mjs` checks the real native bridge against a fake 1.2 API:
automatic refresh must retain the status filter and 200 opened operations, and
all 225 operations remain accessible without duplicates. All requests are GET.
`operations-retry.test.mjs` also covers clearing failure history, cancelling the
confirmation, rejecting a replay and protecting work retried by another client.
`knowledge-edit-ui.mjs` checks batch progress and the stop control. Swift tests
exercise an existing queue, sequential submissions, partial failures and an
unconfirmed server response.

Release-mode native regressions include delayed/out-of-order pages, 20,000 facts
retained across bounded concurrent timeline reads, independent source-fact
ordering, stale server connections, failed service controls, changed scripts
after confirmation, and unchanged embedding configuration. Browser timings are
diagnostics for these synthetic workloads, not model inference benchmarks or a
guarantee about arbitrary servers and catalogs.

Source-folder regressions reverse inventories and scans, switch between servers
with the same bank name, and change files, roots, authorization or selection after
an upload is reviewed. Repeated confirmations must produce one write; rejected
retain/delete responses must not announce success. Historical task rows sharing
a parent operation are valid, and queue verification uses at most four concurrent
status reads, cached by operation ID.

Rust process tests inject EOF, malformed JSON, missing data, mismatched response
IDs and a response timeout. A broken bridge is discarded so a subsequent explicit
connection can create a new process. The uncertain action is never replayed.
Ordinary action errors preserve the working process and request sequence.

## Signed application updates

`npm run test:updates` uses a mocked native host and fictional data to cover the
explicit update check, available/current states, download failures, repeated
clicks, active work, and English/French messages. It never installs an app.

From `desktop/src-tauri`, `cargo test --locked` checks the native release source,
selected version, installation location and rejection of altered or incorrectly
versioned signatures. The ignored release qualification test accepts the built
archive and feed through `HINDSIGHT_VERIFY_ARCHIVE` and
`HINDSIGHT_VERIFY_FEED`; it verifies and installs into its own temporary bundle,
then checks the installed version and code signature. It does not modify the
app in Applications.

The macOS installer tests perform two consecutive contents replacements and
verify both the `.app` inode and Foundation bookmark remain unchanged. Fault
injection covers rollback, unavailable atomic swaps, changed directory identity,
permission classification, altered signatures and incorrectly versioned archives.
The final signed-archive qualification exercises this preserving installer in an
isolated bundle, then verifies the installed version and code signature.

`BundleIdentityTests`, `DockShortcutRepairTests` and `ApplicationRelaunchTests`
cover the source-rebuild path, legacy stale bookmarks, untouched unrelated Dock
entries, no implicit pinning, and waiting for the previous process before relaunch.
They do not edit the real Dock. Test mode refuses the helper's repair/relaunch CLI
modes; normal bridge tests stay isolated from the desktop.

## Build and check Tauri

```sh
cd desktop
npm run tauri:build -- --bundles app
```

Open `desktop/src-tauri/target/release/bundle/macos/Hindsight Desktop.app`.

1. Load a local catalog with the server offline, then connect and load banks.
2. Inspect a source and its provenance, filter by project and source family, and
   check collector status.
3. Read a summary and a document with attachments; check history and text highlights.
4. Check recall and exact text search. For reflect, inspect the estimate and
   confirmation, then cancel.
5. Prepare a write, reprocessing action, or deletion. Inspect its details and any
   required confirmation text, then cancel.
6. Inspect cost estimates, the daily cost budget, and the distinction between usage
   fees and subscription tokens. Claude/Codex quota controls must be absent.
7. Test folder selection and the export save dialog using temporary files.
8. Inspect models, diffs, and backups without saving or restarting the server.
9. Check that displayed fields, diffs, and logs mask secrets.
10. Check themes, keyboard navigation, quick navigation, language selection, windows,
    and the minimum window size.
11. Quit the exact tested app instance and verify that its private bridge exits.
    When comparing installed and mounted copies, identify each by its full path.

Real collection, extraction, consolidation, deletion, OAuth access, and service
operations need explicit authorization. Read-only tests must not trigger them.

For distribution packaging, signing, architecture, notices, and checksums, follow
[RELEASE.md](RELEASE.md).

## Legacy frontend migration

`HindsightUI`, `HindsightMac`, the SwiftUI stubs, and the old installation scripts
have been removed. Consumers of the old UI module must migrate their integration
before updating this dependency. `HindsightAPI` and `HindsightCore` remain available.

## Source updates

`AppUpdateTests` checks Tauri rebuilds in a separate destination, bundle identifier
validation, replacement, rejection of local modifications, and repository changes
after confirmation. In Settings → Application → Application updates, inspect the log and state without
confirming a real installation. Update status should remain responsive regardless
of the Hindsight server connection.

## Interactive memory graph

From `desktop/`, `npm run test:graph` checks groups, stable selection, two-hop
neighborhoods, accent-insensitive search, paths between ideas, inspecting a path step
without losing the route, filters that break a path, provenance, pan/zoom, keyboard
controls, themes, and overflow at three widths. The browser is isolated and all data
is synthetic. Tests prefer an installed Playwright Chromium; on macOS they can use
an existing Chrome installation. `HINDSIGHT_BROWSER_EXECUTABLE` selects an executable.

Graph model tests cover topology, duplicates, isolated nodes, filters, deterministic
groups, and layout for 1,000 nodes. The bridge test covers server totals, mode
persistence, and access to a fact's source. `swift test --filter GraphTests` checks
data loading without unnecessary native layout simulation.

The visual test also includes a dense synthetic map of 100 nodes: group aggregation,
exact connection counts, opening group members, and expanding nodes on zoom.

`npm run test:service` checks offline startup polling, disabled duplicate actions,
inline failure and recovery, and the compact model editor at 1000 × 760, using a
mock host. It never starts or stops a real service. Native service tests exercise
redirected startup logs, exclusion of historical failures, credential validation,
and the default LLM diagnostic environment with fake process runners.

Service regression cases also cover upgrading an old launch agent without killing
the process it just started, and waiting through `spawn scheduled` while ignoring
a previous process's exit code. The final native restart/migration is qualified
against a real local service before publishing the updater feed.
