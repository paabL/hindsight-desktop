# Hindsight Desktop interface

The app's only frontend lives in `desktop/src/`: React, TypeScript, and CSS inside
Tauri. The former SwiftUI targets and stub-based UI checks have been removed.

## Visual design

The interface uses a calm lagoon palette, teal to blue, the colors of the Iris
swirl of the app icon. Everything else stays quiet so the content leads.

- Neutral, slightly blue surfaces, hairline borders and a 14 px card radius. Cards
  are separated by space, not by decoration.
- One gradient, teal to blue, is reserved for the single primary action of a
  page, the active marker in the sidebar and tabs, and progress and chart fills.
  A page never shows two gradient buttons. The sidebar logo keeps the icon's own
  colors.
- Teal is the accent of links, selection and focus. It never states a status:
  a type or a state uses a functional color.
- Functional colors keep their meaning: green for done or running, amber for
  decision steps and pending states, red for failures. Status text remains
  available alongside color. Text and controls meet WCAG AA in both themes.
- System typography with a clear hierarchy and tabular figures for numbers.
- Dark and light themes, with the choice saved on the device.
- Source data, provenance, and processing status take priority.

Design tokens (colors, radii, shadows, durations and easings) live in
`desktop/src/tokens.css`. The stylesheet is split by layer under
`desktop/src/styles/`: `base.css` (elements), `shell.css` (sidebar, top bar, tabs),
`components.css` (shared components), `pages.css` (one section per view) and
`motion.css` (keyframes and motion rules). `desktop/src/styles.css` only imports
them in that order. Shared buttons, cards, badges, errors, dialogs, and typography
live in `desktop/src/ui.tsx`. The menu bar panel has its own sheet,
`desktop/src/menubar.css`, built on the same tokens.

## Motion and feedback

Motion answers a gesture or shows where something came from; nothing moves on its
own to decorate. Durations stay between 120 and 500 ms.

- **Navigation**: the active marker slides between sidebar entries, tabs and
  segmented controls (`useSlidingIndicator` in `ui.tsx`); the blocks of a view rise
  in one after the other; the top bar gains a hairline once the page scrolls.
- **Numbers and bars**: counters count up to their value (`AnimatedNumber`), and
  progress and chart bars grow from their baseline.
- **Controls**: buttons press in, switches and checkboxes animate, row arrows nudge
  on hover, cards that lead somewhere lift and a soft light follows the pointer.
- **Activity**: the Iris swirl in the sidebar lights up dot by dot while an action
  runs, and serves as the loading indicator; the connection dot pulses while
  connected; the refresh icon turns once per click.
- **Messages**: a toast springs in, shows the time it has left, waits while the
  pointer is over it and fades out.
- **Theme**: the new theme opens as a circle from the button that switched it
  (View Transitions), with a plain switch where that API is missing.

All of it is disabled when the system asks to reduce motion. A new animation goes
in `motion.css` and must leave the element in its final state when it does not run:
the content of a view never depends on an animation to become visible, except the
entry of a view itself, which WebKit holds while the window is hidden and plays
when it appears.

## Simple by default, fine control kept

Every view follows the same rules. Check a new screen or setting against them:

- **One page answers one question** and carries at most one primary action.
  Navigation stays in the sidebar and tabs, not in page buttons.
- **One place per thing.** Everything about models is in **Models**; the server's
  address, service, launch script, backups and log are in **Settings → Server**.
  The same number, button or description is not repeated on a page.
- **Essentials visible, details one click away on the same page.** Fine settings
  sit in a collapsed **Advanced options** section that flags changed values and
  values specific to the bank, with a way back to the defaults. Nothing useful is
  removed to simplify a page.
- **The user's words first.** Server vocabulary appears only in help text.
- **Frequent actions take one click** (for example **Upload all**), while a precise
  selection stays possible.

## Navigation and language

The first eight entries follow the order and names in the Hindsight
[Control Plane sidebar](https://github.com/hindsightai/hindsight/blob/v1.3.3/hindsight-control-plane/src/components/sidebar.tsx).
The lower group applies to the server or this Mac. The sidebar can collapse to icons.
Its buttons keep accessible names and tooltips.

| English | Français | Contents |
| --- | --- | --- |
| Home | Accueil | Bank counts, queue, consolidation, timeline and recent documents |
| Memories | Souvenirs | Facts, Consolidation, Timeline, Graph |
| Pages | Pages | Knowledge pages and mental models, with text and type filters |
| Recall | Recall | Ranked retrieval and exact text, including filter-only searches |
| Reflect | Reflect | Confirmed generation, cancellation and supporting memories |
| Documents | Documents | Local folders and the bank's documents |
| Entities | Entités | Paginated list, linked memories, source documents and relations |
| Bank Configuration | Configuration de la banque | General, Configuration, Operations, Logs, Impact |
| Models | Modèles | Workflow, specialized models, accounts, fine tuning |
| Usage | Consommation | Server-wide usage and estimates |
| Settings | Réglages | Application, Server |

The initial view is Home. Memories and Bank Configuration remember their last
selected tab during the session. Settings opens Application. The navigation
table in `desktop/src/navigation.ts` defines names, groups, shortcuts and aliases.
Old links remain valid. `#memory` opens bank configuration and `#facts` opens Facts.
`#sources` and `#documents` both open Documents. `#model-settings` opens Models
without requiring a bank. `#models` and `#pages` open Pages. Browser back and
forward update the view, selected tab and active group together.

The command palette lists every view and searches group and view names without
requiring accents. Below the views it offers actions: open another bank, switch
the theme and refresh the current view. `↑`/`↓` move through the results and
`Enter` opens the highlighted one.

A banner under the top bar says when the server only allows consultation (reads
only, every write disabled) and when processing is paused, with where to resume it.

The public interface defaults to English. French is an explicit choice in
Settings → Application → Language. Documents, source text, and content returned
by the server keep their original language.

**Memories** presents what the selected Hindsight bank derived from its documents:
facts, consolidation, timeline and graph. **Documents** is the one place for the
documents themselves: the folders on this Mac that provide them, each with a
one-line summary, then the documents the bank keeps (search, sort and reader),
with a single **Add a folder** action. The documents of the bank appear here once;
a folder's own page compares its files with them. Each bank has its own list; the same folder
can feed several banks, each with its own status. Without a server, the list of
the last selected bank stays readable. Clicking a folder opens it:

- An **ordinary folder** shows its files compared with the bank's documents.
  **Upload all** sends every file that is not sent, modified or without facts.
  Selecting files turns it into **Upload (n)** and shows **Remove from memory** for
  the selection. Every upload is confirmed. Only documents are compared unless the
  folder includes all text files.
- A **folder with a catalog** (`catalog.json`, gathered by its `collect.py`
  collector) shows its catalog: projects, collectors, source families, filters,
  and a reader with provenance. It belongs to the bank named in its
  `memory-policy.json`; there, it feeds the bank only through its catalog. In any
  other bank it is an ordinary folder. A catalog without a declared bank joins the
  bank of its first upload.

Opening a folder, switching banks or removing the open folder returns to the
list. A folder that disappeared from the Mac cannot be opened; it can only stop
being tracked. Documents never tracks, collects or uploads a folder on navigation.

A catalog first displays its manifest with unchecked, locked entries, then compares
the existing files with the bank in the background. Cached navigation keeps the
list visible on return. Collection also runs in the background with progress and
output available. **Collect sources** collects; the top-bar refresh only rechecks
the catalog and memory. A reader stays open when inclusion changes, and late text
responses cannot replace the newly selected source.

If a catalog loses its `catalog.json` while open, the page says so neutrally,
hides collection controls and empty statistics, and returns to the list, where the
folder now appears as an ordinary folder. Loading is shown before the folder list
arrives, never an empty list. Sidebar numbers use the `⌘` prefix to identify
keyboard shortcuts.

**Facts** has a single search over the whole bank: words apply when submitted,
the type applies at once, and the line under the search says what is shown, with
**Clear search**. The Timeline searches the bank the same way.

**Pages** lists knowledge pages, kept up to date by the server, and mental
models, which follow a question you ask. Each card names its kind. Filters match
the name, question or tags and distinguish the two kinds. On Hindsight 1.3 or
later, **New** offers both kinds. A new page starts at the root and inherits the
server’s refresh policy. Generation requires confirmation. The server field
`is_page` takes precedence over the legacy `is_knowledge_page`. An item's
name and question are edited from its own page (✎): a new name alone leaves the
content as it is (**Save**); a new question goes with its regeneration, under one
confirmation that shows the estimate (**Save and regenerate**). A knowledge page
changes through its page node, so its name in the tree follows, and the
server regenerates it itself.

**Operations** carries the pause: **Pause** or **Resume processing** for the
selected bank. A pause stops uploads from the app, automatic consolidation,
consolidations and knowledge regenerations. A running consolidation finishes its
current batch and stops, and nothing is lost. **Resume** restarts the consolidation
the pause stopped, on the remaining facts. Extractions already queued keep running.
The pause never restarts the server. **More processing options** (⋯) applies the
pause to all banks or clears pending operations. Each pending or running operation
has its own **Cancel** (×); a running one stops after its current batch. **Retry
failed operations** appears only when there is something to retry.

**Consolidation** has its own view, Memories › Consolidation, the only place that
starts it; Home's consolidation line leads there. It has one state,
computed by the engine and shown the same way in both places: turned off,
running, *n* facts to consolidate, or up to date, with the date of the last
consolidation that actually processed facts. **Consolidate** appears only when
facts are waiting and no consolidation is running, **Reconsolidate** only when
facts failed to consolidate. A bank that does not create observations cannot
consolidate (the server would accept the request and finish it without doing
anything), so the view says so and opens **Create observations** in **Bank Configuration →
Configuration**. The view also shows progress over the whole bank, the pace of
the last hour with the time left at that pace, the observation scopes (one scope
consolidates batch after batch; separate scopes progress in parallel) and **What
consolidation changed**: observations created or updated in the last hour,
24 hours or 7 days, with their source facts, a word-by-word comparison when the
text changed, and the **values removed** (numbers, dates or identifiers present
before and missing from the new text). The observation's history and its source
facts still hold them; the badge marks what to check. Home's queue
counters are the live counts shown in Operations, not the server's cached
statistics.

Operations keeps its selected status during automatic refreshes and preserves
opened pages. Large lists render in groups of 100 with **Show more**; this does
not impose a total-operation limit. Global status counts are distinguished from
counts based only on loaded rows. They use current operation-list totals rather
than the server's cached bank statistics, so retrying failures updates the summary
and filtered list together. Counter reads request at most one row per status;
a completely loaded bank list needs no extra reads. If a counter read fails, the summary
explicitly falls back to the loaded operations.

## Models and accounts

**Models** is the only place for model settings. A save bar appears at the top
only while changes are prepared or a restart is due; it names the first change in
the page's words, lists them all under **See details**, and offers **Cancel** and
**Save**, then **Restart the server…**. Save and restart stay separate actions.

**Who does what** comes next: its Reflect, Extraction & consolidation, Pages
and Recall tabs show colored steps connected by arrows, including the return path
when more evidence is needed. Each step explains itself on hover, focus or tap.
Writing models are chosen in their step. The decision and ranking steps show their
model and where it runs, and lead to their row below instead of repeating its
controls.

**Specialized models** has one row per model that is not an LLM: Decision, Ranking,
Dates in questions and Embeddings. Each row says what runs and where, and switches
between Hindsight Cloud and this Mac in one click; its details unfold underneath
with the decision service, the engine on this Mac, the last engine change and a
link to the role's settings. Embeddings stay read-only there.

**Accounts** follows, then **Fine tuning**, collapsed, with one card per role for
providers, keys, endpoints and custom models, and **Test models**. Its title counts
the roles with prepared changes and each changed card carries a mark. Provider,
Model and Reasoning effort use dropdowns, and changing the provider updates the
model choices and the effort levels it accepts. Custom identifiers require the
explicit advanced **Other model…** option, and an unlisted effort level the
**Other value…** option; a saved value outside the list stays visible. Cancelling
a dialog discards its local edits.

**Test models** asks the server to call each LLM role and lists the result with
the role names of this page: responds, key refused, unreachable or no provider
configured. The button stays visible but is disabled, with the reason, when the
server is in consultation mode or does not offer the check.

**Bank Configuration → Configuration** shows the essentials of each tab. The rest is in
**Advanced options**, which opens by itself when it holds unsaved changes and
otherwise shows how many values are specific to the bank. **Save (n)** counts the
changes, **Discard changes** drops them, and **Reset to server settings** removes
every value specific to the bank. The **Expert** tab keeps the raw JSON.

When the server refuses per-bank settings (`HINDSIGHT_API_ENABLE_BANK_CONFIG_API=false`),
the General and Configuration tabs show a read-only notice that names the variable
to add, and disable saving, resetting and per-bank overrides instead of failing
on click.

**Bank Configuration → General** exports the bank (ZIP archive or JSON configuration template),
imports an archive and applies a template. Before applying, a template is tried
without writing, and the page says in one sentence what it would change. The
danger zone shows how many facts and observations a deletion would remove and
disables it when there is nothing to delete.

Account indicators show green for an available session or signed-in account,
red for disconnected/unavailable/failed, amber for checking or connecting, and
gray for unchecked. Availability is distinct from a successful model call or a
quota check. The adjacent text describes the state without relying on color.

Documents open a reader with text, facts, history, and management controls.
Attachments appear in the corresponding content blocks. Reader search highlights
matching words.

## Data and actions

`desktop/src/transport.ts` is the frontend entry point for Tauri commands. The Rust
shell communicates with `HindsightBridge`, a private child process that reuses
`HindsightCore` ViewModels. The renderer has no direct access to the filesystem,
Node, or a shell. Documents render without executing raw HTML.

Writes and costly actions display confirmations produced by the native core. The
active confirmation ID and required text are checked again in native code. A
confirmation is consumed before its action runs. Changing banks or servers
invalidates pending requests. Claude/Codex subscription quota checks have been removed.

Slow requests show activity and disable relevant controls without locking unrelated
navigation. Errors remain readable,
empty lists explain how to start, and missing information is shown as unknown.

## Vocabulary

One name per memory function and one verb per action, identical in the sidebar,
tabs, settings, Operations, server roles and engine messages. Do not introduce a
synonym in a new view.

| Server function | French | English |
| --- | --- | --- |
| `retain` | Extraction des faits (Retain) | Fact extraction (Retain) |
| `consolidation` | Consolidation | Consolidation |
| `recall` | Recall | Recall |
| `reflect` | Reflect | Reflect |
| mental models | Pages (page de connaissance, modèle mental) | Pages (knowledge page, mental model) |

Consolidation uses the server's words: an observation is **created** or
**updated** (« Créée », « Mise à jour »; `observations_created`,
`observations_updated`) from its **source facts** (« faits sources »;
`source_facts`), within its **observation scope** (« portée »;
`observation_scopes`).

A fact is any memory unit counted by the server's `fact_count`, observations
included. A link (« lien ») is an edge of the graph between two entities or facts.
Counts always agree with their noun: « 0 fait », « 1 fait », « 2 faits » in French;
"0 facts", "1 fact", "2 facts" in English. Never write « fait(s) » or "fact(s)".

| Action | French | English | Effect |
| --- | --- | --- | --- |
| Reread data (↻ icon) | Actualiser | Refresh | Changes nothing anywhere |
| Run the folder collector | Collecter | Collect | Updates this Mac's catalog only |
| Send sources | Envoyer | Upload | Starts fact extraction in Hindsight |
| Start consolidation | Consolider | Consolidate | LLM calls; facts become observations |
| Requeue facts that failed to consolidate | Reconsolider | Reconsolidate | LLM calls at the next consolidation |
| Rewrite a knowledge item | Régénérer | Regenerate | LLM call |
| Extract one document again | Retraiter | Reprocess | LLM calls |
| Requeue failed work | Relancer | Retry | May use LLM calls |

## Accessibility and shortcuts

- Named buttons and fields, keyboard navigation, and visible focus.
- Focus stays inside dialogs; Escape closes the topmost dialog.
- Reduced-motion preferences are respected.
- `⌘K`: quick navigation; `⌘R`: refresh; `⌘,`: settings; `⌘1…7`: Home, Memories, Pages,
  Recall, Documents, Operations and Models.

Example mode is explicitly enabled and visibly marks its data as fictional. It
does not replace error states from a real connection.

## Documentation captures

Run `npm run docs:screenshots` from `desktop/` to capture the current frontend with
a mocked native host and fictional data. The README shows Models in the dark
theme; the guide shows Documents and account indicators in the light theme.
The capture script cannot access a native bridge and blocks external page requests.
Language/layout regression checks write separate images under `desktop/screenshots/`
so they cannot silently replace the public README image.

## Integrations

The Swift package no longer exposes `HindsightUI` or the `HindsightMac` executable.
Consumers of the old interface must migrate. The internal `HindsightAPI` and
`HindsightCore` libraries remain available.

## Memory graph

The graph has entity and fact modes. Groups use local weighted modularity
optimization over loaded links. Names favor readable, highly connected
subjects over technical markers. Colors distinguish groups; node size represents
degree in the filtered view. Mention count is a separate inspector metric.

One-hop and two-hop neighborhoods, bridge nodes, and accent-insensitive search offer
several ways into the graph. “Connect to…” finds an undirected path with the fewest
links under the active filters. No path in a sample does not establish that
there is no relationship in the full bank. Facts link to their source documents.

Layout is deterministic and stays stable during inspection. Labels avoid collisions
and mainly appear for selection, search, and hover. The wheel zooms around the
pointer; dragging the background pans the map; the keyboard pans, zooms, and fits
the view. Server totals make sampling visible.

Above 80 nodes, the initial view aggregates nodes into circles showing group sizes,
with at most 70 links between groups. Clicking a group opens its members;
zooming expands individual nodes. Detailed rendering uses a budget of 120–1,800
links while retaining selected and path links. Analysis still uses all
retained links.
