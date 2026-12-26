# Hindsight Desktop quick guide

## Start

You need macOS 15 or newer on an Apple Silicon Mac (M1 or newer).
[Install the app](../README.md#install). Hindsight Desktop connects to an existing
Hindsight server; it does not include the server or models.

Open **Settings → Server**, enter your **Server address**, then select
**Apply and reconnect**. Choose a bank from the menu at the top left.
If needed, create one in **Bank Configuration → General → New bank**.
**Home** summarizes that bank’s memory and processing status.

## Everyday use

- **Documents** lists the folders on this Mac that feed the selected bank. Choose
  **Add a folder**, open it and choose **Upload all**, or select files and choose
  **Upload**, then review and confirm. Each bank has its own folders; the same folder can feed several banks.
  A folder with a catalog (`catalog.json`, gathered by its `collect.py` collector)
  opens on its catalog instead: use **Prepare upload to Hindsight** for its
  collected sources. Collectors require separate configuration.
- **Memories** shows what the selected bank has stored. Its tabs open **Facts**,
  **Consolidation**, **Timeline** and **Graph**. The search in Facts covers the whole
  bank; the type menu narrows it at once. Open available source documents to check
  where a fact came from. On Hindsight 1.3.3 or later, choose **Select** in
  **Facts** to invalidate source facts with an optional reason. This keeps their
  documents. Derived observations cannot be selected.
- In **Documents**, choose **Select** above the bank table and check individual
  rows. **Preview deletion** counts affected documents, facts, observations and
  surviving facts to reconsolidate. Type the bank ID to confirm permanent removal.
  Follow the queued operation in **Operations**, then refresh Documents. Local
  files stay on disk and can be uploaded again.
- **Pages** contains knowledge pages, kept up to date by the server, and
  mental models, which follow a question you ask. Each card names its kind.
  On Hindsight 1.3 or later, choose **New → Page** to create a page at the root,
  or **New → Mental model** for a standalone model. Enter a name and a question,
  then review the estimate before approving generation. Older servers offer
  **New mental model** only.
  **Regenerate all** covers the entire selected bank, including items hidden
  by the filter. Review the count and estimate before confirming. The app skips
  items already queued or running and waits for existing regenerations in that
  bank to finish. It then submits one item at a time. Keep the app open for the
  remaining submissions. You can switch views or banks and return to the original
  bank to follow progress in **Pages** or **Bank Configuration → Operations**.
  **Stop further submissions** leaves the current server job alone. Quitting
  the app or changing servers stops future submissions. If the app loses track
  of a request, check **Operations** before starting another batch.
- **Recall** ranks memories by relevance. Use **Exact text** to look for specific
  words or submit only filters. Scores can exceed one when the server adds bonuses.
- **Reflect** drafts an answer from the bank after confirmation. You can leave
  the page while it works. Return to Reflect for the answer and supporting facts.
  The last Recall results remain available separately.
- **Entities** lists people, places and topics. Filter the loaded names or load
  more, then choose a row to read linked memories and their source documents.
  **View relations** opens the entity graph. Entities without links still appear
  in the list.
- **Models** holds every model setting: who does what in each memory function,
  the specialized models (decision, ranking, dates in questions, embeddings),
  accounts and, folded away, the fine tuning of every role. Hover or focus a step
  for a short explanation. Saving and restarting remain separate actions.
- **Usage** shows consumption across the server.
- **Bank Configuration** includes **Operations**, **Logs** and **Impact**. Check
  the queue when an upload is waiting or a request fails. In **Operations**, pause or
  resume processing. **Clear failures** permanently removes the confirmed failure
  records from this bank’s server history, across all pages. You can no longer
  retry those entries from the list. The app checks each status again and keeps
  active work, documents, facts and knowledge. Failures that appeared after
  confirmation and failed children of an active batch may still be listed.

Model actions can incur provider fees. Review the estimate and confirmation
before generating or refreshing knowledge or asking for an answer.

## Did memory help?

Choose **Bank Configuration → Impact** with a local server on port 8888. Choose an agent
and a period. The default list shows cases with follow-up. Choose **All events**
to see recalls alone. Expand a row to inspect the evidence and record a review.
**Read memory** fetches the current item on demand. Its text may have changed
since the agent saw it. Only a receipt confirms a change to a stored fact.
The same filename in an action or a citation can suggest use. Neither proves
the agent needed the bank to reach that outcome.

**When was the connection made?** counts a linked question once. The first
detected citation can appear before a hint or after one. A hint after an earlier
lead with no detected citation flags a possible missed opportunity. The three
buttons filter the list. Expand the case to check the sequence and set
**Connection** manually, including **Unclear**. A filename in a tool request
alone does not count as a citation. A user can give a hint without using a
recognized phrase, so review the evidence before drawing conclusions.

With detailed logs, set `hint` to a Boolean on recalls. Link a follow-up to
the original recall using `origin` (original turn ID), `contextual: true` and
the same opaque `thread` and harness. A usage event can include `cited`
(filenames mentioned in the reply) or `credited: true`. Earlier logs with no
hint information are left unclassified. The view never infers links from
timing alone.

**Recall** separates automatic attempts from explicit searches. Local files can
still supply leads during a bank timeout. Older records may lack this distinction.
**Measure gains** gives a protocol for comparing the same task with and without
the bank. It counts scores you record manually and never runs models.

This view needs compatible local logs. Desktop does not install agent hooks.
It reads recent rows from `~/.hindsight/coding-agents-logs/` on demand, up to
4 MiB per log and 5,000 events overall. It also recognizes legacy `diag.jsonl`
and `usage.jsonl` before detailed logging starts, and correction receipts in
the selected bank's catalogs. Missing events are unknown.

Agent integrations may write one JSON object per line in `impact.jsonl`
(with optional rotation to `impact.jsonl.1`). Use the same unique turn ID for
a recall and its follow-up. Keep prompts, replies and tool arguments out of
these logs. Example with fictional identifiers:

```jsonl
{"ts":"2026-12-14T18:45:00Z","bank":"example","harness":"assistant","id":"turn-1","kind":"recall","reason":"delivered","sources":[],"local":["guide.md"],"bankState":"timeout","localState":"ok","ms":3500}
{"ts":"2026-12-14T18:45:32Z","bank":"example","harness":"assistant","id":"turn-1","kind":"usage","matched":["guide.md"],"credited":false}
```

## Choose models

Open **Models** in the sidebar. **Who does what** shows each function, **Reflect**,
**Extraction & consolidation**, **Pages** and **Recall**, step by step. Select
a model in a step; hover or focus a step for its explanation. The decision switch
applies to the selected function. Recall ranking and Reflect evidence checks are
separate choices. In Reflect, the return arrow means another search is needed
before an answer can be written.

The decision and ranking steps lead to **Specialized models**, the one place where
you choose where they run: Hindsight Cloud, billed to the account, or this Mac.
Open a row for its details: the decision service on this Mac, the engine used on
this Mac and the role's other settings. **Dates in questions** chooses how search
reads dates such as “last week”: text2date, the default from server 1.3.1, or
dateparser. Embeddings are shown but not changed there, since another model means
reindexing.

Every choice goes into one draft, summarized in the bar at the top of the page.
Choose **Save**, review the changes and confirm; **See details** lists them first.
The server uses the new settings after a separate restart, which the bar then
offers. Bank-specific overrides can still apply.

**Fine tuning**, at the bottom, holds one card per role for providers, keys,
endpoints and custom models, and **Test models**; its title says how many roles
have prepared changes. Provider and Model are menus; changing the provider updates
the available models. Select **Prepare these changes** to add them to the draft, or
**Cancel** to discard the dialog's edits. Choosing Claude Code or ChatGPT / Codex
for a role removes that role's API key: these accounts use the session on this
Mac, and Claude Code would otherwise send the key as its login token.

Account indicators are green for an available session, red for a disconnected or
unavailable account, amber while checking or connecting, and gray when unchecked.
A green indicator does not test model access or subscription quota.

## Feed a bank from this Mac

![The folders that feed a memory bank — fictional data](images/hindsight-sources.png)

**Documents** lists the folders that feed the selected bank, with what remains to
upload. **Add a folder** adds one for this bank only. Open an ordinary folder to
compare its files with the bank. **Upload all** sends every file not yet sent,
modified or without facts; to send only some, select them and choose **Upload**.
Every upload is confirmed. With files selected, **Remove from memory** deletes
their documents from the bank after confirmation.
Only documents are compared unless you include all text files for that folder.

## Browse and update a catalog

![A folder catalog with filters and collection status — fictional data](images/hindsight-catalog.png)

A folder with a catalog belongs to the bank named in its `memory-policy.json`;
in another bank it is an ordinary folder. The local list appears before the
server comparison finishes. **Unchecked status**
means verification is pending or unavailable; it does not mean the source is up
to date. Source selection controls become available after the initial check.
You can browse and filter while verification or collection runs.

| Action | What it does |
| --- | --- |
| **Refresh view** in the top bar, or `⌘R` | Rechecks existing files against the selected bank; does not run collectors. |
| **Collect sources** | Runs the configured collectors and updates local archives in the background; does not upload to Hindsight. |
| **Prepare upload to Hindsight** | Previews additions and changes from enabled sources; **Send** requires confirmation. |
| **Refresh Hindsight status** | Rechecks the bank inventory without collecting or uploading sources. |

Opening a source shows its text and provenance. **Stored version** reads the copy
in Hindsight; **Current source** returns to the local file. Changing inclusion
keeps the reader open. Excluding a source prevents future uploads but keeps its
stored copy; **Remove from memory** is a separate, confirmed action.

A preview respects the active type, project, repository, search and status filters.
It includes all matching eligible sources, even those beyond the first screen.

With a compatible collector, **Journals** shows each dated entry separately.
**Collect journals** reads the journals locally. **Review these entries** previews
changes before sending them. An unchanged entry already covered by a stored
journal stays current. A new entry gets its own ID and leaves the original intact.

In **Reports**, compatible benchmark sources open on a summary of the published
results, coverage and limitations. **Show report in Finder** locates the full local
report. The upload includes the summary only. A previously uploaded full report
stays current while its source remains unchanged.

When a collector provides structured dialogues, choose **Conversations** to
collect only local chats. **Review these conversations** limits the preview to
the enabled conversations matching the active filters. The reader shows the
dialogue with its questions and responses. **Open archive** opens the original
export. Previously uploaded archives stay current until their source changes.
Structured dialogues use the bank's `conversation` extraction strategy.
One confirmation covers the whole preview. The app sends dialogues and other
documents in separate batches and tracks each batch independently.

If a previous batch is missing on the server, **Refresh Hindsight status**
checks the queue and compares the stored versions again. Nothing is resent.
Review any remaining changes before choosing **Send**. If the status cannot
be verified, open a queued source to check or resume the original batch.

**Separate archives** keeps duplicate conversations, internal reviews and empty exports accessible.
Documents already in the bank can be linked to a matching local source.

For a local bank with correction receipts in its catalog, expand **Agent corrections**
to see the previous and current text. **Show evidence** reveals the cited passage.
**Undo correction** asks for confirmation and checks the current fact before restoring it.
Newer edits are preserved. A manual knowledge page still needs a separate refresh.

The separate native conversation importer has been retired. Previously stored
conversations remain readable in the generic catalog and document views.

## Shortcuts

`⌘K` opens quick navigation, `⌘R` refreshes the current view and `⌘,` opens
Settings. `⌘1…7` opens Home, Memories, Pages, Recall, Documents, Operations and
Models respectively. Use `⌘K` to find Reflect, Entities or any other view in
either language. The sidebar can collapse to icons and remembers your choice.

Quick navigation lists every view, then a few actions: open another bank, switch
between the light and dark themes, refresh the current view. Type a few letters,
move with `↑` and `↓`, and press `Enter`.

## Preferences and updates

Open **Bank Configuration → General** to manage banks and directives. Choose
**Configuration** to adjust Retain, Consolidation, Reflect and Recall.
Each tab shows the essentials. Finer settings are under
**Advanced options**, which marks changed values and values specific to the bank.
On Hindsight 1.3.3 or later, **Retain → Advanced options → Conversation
splitting** offers an experimental **By task** mode. It asks the extraction model
to locate task boundaries in JSON arrays or JSON Lines with a content field per
turn. Other text keeps size-based splitting. Save this setting before a dry run.
Existing documents are unchanged. Use **Retain → Test extraction** to try a short
excerpt with the current draft. The test asks for confirmation before calling
the model and does not store facts in the bank.

**Reset to server settings** removes every value specific to the bank.

**Settings → Server** holds the server address and, for a server on this Mac, its
service, launch script, backups and log.

In **Settings → Application**, choose French under **Interface language**.
The app starts in English; your documents keep their original language.

Under **Application updates**, choose **Check for updates**, then
**Update and restart** when a new version is available. Checks and installation
start only when you request them.
