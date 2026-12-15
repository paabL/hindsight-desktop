# Privacy

Last updated: 2026-12-15.

Hindsight Desktop is an independent community client. The app adds no ads,
analytics or publisher-operated collection service. It connects to the
Hindsight server you configure and does not host your memories.

- **Local files.** Your selected memory folder contains source files, catalogs
  and upload state. Configured collectors may read conversations, repositories
  and documents. Review the preview before sending.
- **Memory impact.** For a local server on port 8888, opening this view reads
  recent compatible event logs in `~/.hindsight/coding-agents-logs/` and
  correction receipts in the selected bank’s configured catalogs. They may
  contain memory identifiers, filenames, page titles, agent names, links between turns, hint flags and written
  assessments. The app does not scan chat transcripts for this view. Choosing
  **Read memory** requests that item from the selected bank. Your labels and
  replay scores stay in local webview storage until cleared with the selectors
  or removed with the app’s website data. No reports go to the publisher.
- **Source browsing.** Opening the catalog reads its local manifest, then checks
  files and the selected bank's document inventory. It does not run collectors or
  upload sources. File fingerprints are cached in memory; full source texts are
  reread for upload preparation and confirmation. **Refresh folder** explicitly
  runs the configured collectors in the background; these may contact their own
  source services.
- **Uploads and queries.** The server receives the documents and queries needed
  for your requested actions. It may send them to its configured model
  providers, whose fees and retention policies apply. A local server does not
  necessarily mean local model processing.
- **App storage.** macOS preferences are stored under `local.hindsight.desktop`.
  The local ledger at
  `~/Library/Application Support/HindsightDesktop/usage-ledger.json` stores
  counts, provider/model names, timestamps and bank/document identifiers,
  without prompt or response text. Files, saved upload plans and backups in
  the memory folder may contain your document content. A failed in-app update
  is recorded in `~/Library/Logs/local.hindsight.desktop.tauri/updates.log`
  (time, versions and the technical error, which can include file paths),
  without memory content.
- **Accounts.** Sign-in uses separately installed official clients. Hindsight
  Cloud stores its key in `~/.hindsight/cloud/credentials.json`. Local sign-out
  does not revoke that cloud key. On a local server, opening Models checks
  Antigravity sign-in with `agy login --status`. When signed in, `agy models`
  can contact Google for the model list. These checks send no memory content.
  The official client manages the session. When you assign a role to Antigravity,
  the server sends its prompts to Google through that client and uses your quota.
- **Updates and GitHub.** Choosing **Check for updates** contacts the public
  beta feed at
  `https://raw.githubusercontent.com/paabL/hindsight-desktop/main/updates/beta.json`.
  Choosing **Update and restart** downloads the signed app package from GitHub
  Releases. These requests send no memory, document or conversation content;
  GitHub receives normal connection information such as your IP address and
  request headers. No update check or download runs automatically. Advanced
  source update checks contact your configured Git repository. GitHub downloads
  and issue reports are subject to GitHub's terms.

Removing the app leaves your server, memory banks, memory folder and official
accounts in place. To erase server memories, use confirmed server deletions and
check your host's backup policy. Never post conversations, credentials or
complete logs in a public report. See [Security](SECURITY.md).
