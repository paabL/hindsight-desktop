# Model settings

**Models** sits at the bottom of the sidebar, next to Settings, and is available
without a selected memory bank. It is the only place for model settings. From top
to bottom:

1. **Save bar.** It appears only when something remains to do and stays at the top
   while you scroll. With prepared changes it names them in the page's words
   (role › setting: “before” → “after”, keys masked) and offers **See details**,
   **Cancel** and **Save**. After saving, it says the server applies the script at
   its next start and offers **Restart the server…**, or **Settings › Server** when
   the app does not manage the service. Script problems and warnings follow it.
2. **Who does what.** The diagram of each memory function (Answers, Extraction &
   consolidation, Knowledge, Search), with the model of each step. Writing models
   are chosen here. The decision and ranking steps show their model and where it
   runs, and lead to their row in Specialized models: each setting has one place.
3. **Specialized models.** One row each for the **Decision** model, **Ranking**
   (the reranker), **Dates in questions** and **Embeddings**: a summary, and where
   it runs in one click (Hindsight Cloud, On this Mac, Off, or the provider set by
   hand). Details unfold under the row: the decision service on this Mac (install,
   start, stop, log), the engine on this Mac with its measured quality and speed,
   the last engine change and a link to all the role's settings.
4. **Accounts.** Claude Code, ChatGPT / Codex and Hindsight Cloud. Account
   providers use the session on this Mac and need no key.
5. **Fine tuning**, collapsed. One card per role for providers, keys, endpoints,
   reasoning effort, custom models and per-operation overrides, plus **Test
   models**. Its title counts the roles with prepared changes, and each changed
   card is flagged.

Everything shares one draft. In the diagram, **Other provider…** and a decision
step's own settings open the matching role card in place.

![Model choices and the Answer decision loop — fictional data](images/hindsight-desktop.png)

The diagram shows the launch-script draft, not the state of an already running process. Save reviews the changes through the existing confirmation; applying the saved settings restarts the server through a separate confirmed action. Bank-specific behavior settings can override server defaults.

In **Answer**, one reflection model writes search queries and the final answer. Without a specialized decision model, search results return to that model, which decides whether to search again. With one, the decision model filters evidence and checks sufficiency; insufficient evidence returns to reflection for another query. These are simplified paths: budget limits and server fallback behavior still apply.

**Search** ranking and **Answer** evidence evaluation are independent. Starting with 1.3.3, Search inherits the global decision provider, including Hindsight. Select `none` for the Search decision provider to keep the dedicated reranker. Earlier servers require explicit opt-in for Hindsight ranking. For a local Mac decision service installed before Desktop 0.4.14, update the service script as well. The 1.3.3 server checks the System One model header. When enabled, the Answer diagram links its ranking stage to Search. A per-operation model, URL or key override is displayed as a separate configuration rather than falsely labelled as shared. Pages use the reflection decision client; their two behavior flags remain available in advanced settings.

Each role has a short explanation on hover, keyboard focus or tap. Provider changes, custom model identifiers, vision, default models, keys and per-operation overrides are in the role cards of **Fine tuning**. Quick selection offers existing model choices and keeps unconnected Cloud destinations unavailable. Embeddings are read-only on the page: changing their model or dimensions makes the existing vectors incompatible until everything is reindexed, so it goes through the role card.

The diagram prepares only allowed model names and decision flags, with an optimistic revision check against the current script draft. It cannot change embeddings, credentials or endpoints through the batch command. Dynamic shell values must be edited explicitly through advanced settings. No selection triggers ingestion, inference or a server restart.

In a role card, Provider and Model are dropdowns. Switching provider updates the model menu inside the modal, without changing the native draft until Prepare is selected. The menus include configured custom providers/models and the existing native catalog; Codex also uses its local public model catalog. Cancel discards these modal choices. Provider-specific embedding and reranker fields remain independent.

Only the selected provider's applicable advanced fields are shown. **Other model…**
opens an explicit custom-name field when a configured identifier is not in the
catalog. This is separate from choosing an existing model in the quick view.

### Codex speed

In **Models → Fine tuning**, open a role using **ChatGPT / Codex** and choose
**Speed → Fast** or **Standard**. Choose **Prepare these changes**, review
the changes, save and restart the server. Fast can use more of your Codex
allowance. Availability depends on the model and account. Reasoning effort
is independent of speed.

With Hindsight 1.3.2, Fast sends `service_tier: "priority"` through the role's
`EXTRA_BODY`. The server inherits the first nonempty set of request options.
Vision can inherit from extraction, and knowledge pages can inherit from
answers. Choose Standard on a child role to override inherited Fast. The editor
preserves other request options and leaves dynamic or unrecognized settings
under script control.

## Account providers and API keys

The server resolves each LLM role's provider and key from the role's own value,
then from its parent: Extraction, Consolidation and Answers inherit from Default
LLM, Knowledge from Answers, Vision from Extraction. An empty value does not stop
this inheritance. Claude Code passes the key it receives to its CLI as a login
token, so another provider's key makes every call fail with a 401.

Switching a role to an account provider (Claude Code, ChatGPT / Codex) therefore
removes that role's own API key and base URL from the draft; a `claude setup-token`
token stays. Saving is refused, with the roles named, when Claude Code would still
receive another provider's key through inheritance, or when a role that needs a
key would lose it. A reference to the environment (`$VAR`) is never flagged.

## Server 1.3.1 settings

- **Dates in questions** (`HINDSIGHT_API_QUERY_ANALYZER`): text2date, the server
  default from 1.3.1, a small model that reads dates such as “last week” in 16
  languages without an LLM call; or dateparser, the previous rule-based reader.
  Older servers only offer dateparser. Its languages and the frequent-word cutoff
  of exact-text search are in the **Question reading** role card.
- **Neighboring chunk context (tokens)** (`HINDSIGHT_API_RETAIN_CHUNK_CONTEXT_TOKENS`,
  Extraction): each chunk is read with the end of the previous one and the start of
  the next, as context only. 0, the default, turns it off; more context costs more
  tokens per call.
- **Retries after a provider outage**
  (`HINDSIGHT_API_CONSOLIDATION_MAX_OUTAGE_RETRIES`, Consolidation): how many passes
  an outage or quota error may interrupt on the same fact before it is marked as
  failed; default 5.
- **Search: fall back to the reranker** (`HINDSIGHT_API_RECALL_DECISION_MODEL_FALLBACK`,
  Decision model, server 1.3.0): when the decision model does not answer, the
  reranker ranks the search instead of the search failing.

Search results show a relevance figure whose hover details each score (ranking,
meaning, words, then the final score with its date, recency and evidence boosts),
and how many facts back each observation. The Overview summarizes the last 30 days
from the server's summary: facts per day, documents added, most mentioned topics
and the best-supported observation.

![Account connection indicators — fictional data](images/hindsight-accounts.png)

Green means a session is available or the account is signed in. Red means
disconnected, unavailable or failed; amber means checking or connecting; gray
means unchecked. The status text remains visible. These indicators do not test
whether a particular model is accessible or whether subscription quota remains.

Validation:

- `swift test --disable-sandbox -c release --filter 'ModelWorkflowTests|ServerSettingsViewModelTests'`
- `cd desktop && npm run bridge:build && npm test`
- `cd desktop && node tests/model-workflow-ui.mjs`
- `cd desktop && npm run test:models && npm run test:navigation && npm run test:i18n`
- `cd desktop && node tests/model-workflow-stress.mjs`

The native test uses temporary launch scripts and a local HTTP fixture, verifies confirmation and replay protection, and checks that existing embedding lines and secrets are preserved. Browser checks use only the fictional demo state.

## Local models and service recovery

For Hindsight models on your Mac, use the **On this Mac** choices in
**Specialized models**: the decision model uses the local service on port 8766,
which must be installed and started first (its row's details say how); the local
reranker uses provider `local` with `hindsight-ai/hs-rerank-1`. Provider `hindsight` for reranking means
Hindsight Cloud and requires its account or key. Existing embeddings are separate.
New Cloud selections without an explicit credential or connected account cannot
be saved over a working script.

The advanced decision editor groups fields into Model, Search, Answer,
Consolidation and Pages. Technical options are collapsed; the footer stays visible.
The service shows startup progress and keeps polling while offline. Startup errors
appear beside its controls, including errors from a literal log redirection in the
launch script. A successful managed restart clears the pending-restart notice only
for the exact saved script that started.

Managed launch agents enable the bank LLM diagnostic by default. The diagnostic
endpoint is available; running a diagnostic is still an explicit action and may
call your configured providers. An explicit script setting can disable it.
