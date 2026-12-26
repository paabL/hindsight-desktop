import Foundation

/// Réglages serveur connus (variables d'environnement `HINDSIGHT_API_*`), regroupés par rôle.
///
/// Source : `hindsight-api-slim/hindsight_api/config.py` du dépôt hindsightai/hindsight (tag v1.3.2,
/// décembre 2026). Les noms peuvent différer selon la version installée : toute variable présente dans le
/// script est de toute façon affichée et éditable, même absente de ce catalogue.
public enum ServerSettingsCatalog {
    public struct Provider: Identifiable, Sendable, Hashable {
        public let id: String
        public let title: String
        public var account: LLMAccount? { LLMAccount(rawValue: id) }
    }

    /// Choix usuels, complétés par les fournisseurs déjà configurés. Ordre du menu : groupé par famille,
    /// les comptes de ce Mac d'abord (session du client officiel, sans clé), puis la connexion ChatGPT
    /// du serveur, les API cloud et les serveurs locaux. `openai-codex` (session Codex de ce Mac) et
    /// `chatgpt` (connexion du serveur, 1.1.0) sont deux fournisseurs distincts : ne pas les fusionner.
    public static let suggestedProviders: [Provider] = [
        // Comptes de ce Mac : la session du client officiel, sans clé d'API.
        Provider(id: "claude-code", title: "Claude Code"),
        Provider(id: "openai-codex", title: "ChatGPT / Codex (ce Mac)"),
        Provider(id: "antigravity", title: "Antigravity"),
        // Connexion ChatGPT du serveur (1.1.0), distincte de la session Codex de ce Mac.
        Provider(id: "chatgpt", title: "ChatGPT (connexion du serveur, 1.1.0)"),
        // API cloud, avec clé d'API.
        Provider(id: "anthropic", title: "Anthropic API"),
        Provider(id: "openai", title: "OpenAI API"),
        Provider(id: "gemini", title: "Gemini"),
        // Serveurs locaux, sans clé.
        Provider(id: "ollama", title: "Ollama"),
        Provider(id: "lmstudio", title: "LM Studio"),
    ]

    public static func providerTitle(_ id: String) -> String {
        suggestedProviders.first { $0.id == id }?.title ?? id
    }

    public struct Field: Sendable, Hashable, Identifiable {
        public var id: String { name }
        public let name: String
        public let label: String
        public let help: String
        public var isSecret: Bool { LaunchScript.isSecret(name) }
    }

    public struct Role: Sendable, Hashable, Identifiable {
        public let id: String
        public let title: String
        public let help: String
        public let fields: [Field]
        /// Rôle dont celui-ci hérite quand ses variables sont absentes (« Défaut » pour retain/consolidation/reflect).
        public let fallback: String?
        /// Avertissement affiché quand on modifie ce rôle.
        public let caution: String?
        public var isModelRole: Bool { ["default", "retain", "consolidation", "reflect", "mental_model", "vlm"].contains(id) }
    }

    /// Où la page Modèles montre cette variable : son rôle (« Extraction des faits ») et son libellé (« Modèle »),
    /// avec leur rang dans le catalogue pour les lister dans l'ordre de la page ; nil si elle n'y figure pas.
    public static func place(forVariable name: String) -> (role: String, label: String, rank: Int)? {
        var rank = 0
        for role in roles {
            for field in role.fields {
                if field.name == name { return (role.title, field.label, rank) }
                rank += 1
            }
        }
        return nil
    }

    /// « Extraction des faits › Modèle » : où la page Modèles montre cette variable ; nil si elle n'y figure pas.
    public static func label(forVariable name: String) -> String? {
        place(forVariable: name).map { "\($0.role) › \($0.label)" }
    }

    static func llmFields(_ prefix: String) -> [Field] {
        [
            Field(name: "HINDSIGHT_API_\(prefix)PROVIDER", label: "Fournisseur", help: "ex. claude-code, gemini, openai, anthropic, ollama…"),
            Field(name: "HINDSIGHT_API_\(prefix)MODEL", label: "Modèle", help: "Nom exact du modèle ; vide = réglage hérité ou défaut du serveur"),
            Field(name: "HINDSIGHT_API_\(prefix)BASE_URL", label: "URL de base", help: "Pour un serveur compatible OpenAI, Ollama, LM Studio…"),
            Field(name: "HINDSIGHT_API_\(prefix)API_KEY", label: "Clé d'API", help: "Conservée dans le script de lancement ; masquée dans l'app"),
            Field(name: "HINDSIGHT_API_\(prefix)MAX_CONCURRENT", label: "Requêtes simultanées", help: "Plafond de concurrence vers ce LLM"),
            Field(name: "HINDSIGHT_API_\(prefix)TIMEOUT", label: "Timeout (s)", help: ""),
            Field(
                name: "HINDSIGHT_API_\(prefix)REASONING_EFFORT", label: "Effort de raisonnement",
                help: "Niveaux du fournisseur choisi (low, medium, high…) ; vide = réglage hérité ou défaut du fournisseur. Hindsight 1.2 sans modification l'ignore pour claude-code, anthropic, gemini et cursor : un avertissement le signale dans le journal du serveur au démarrage."),
            Field(name: "HINDSIGHT_API_\(prefix)EXTRA_BODY", label: "Vitesse", help: ""),
        ]
    }

    public static let roles: [Role] = [
        Role(id: "default", title: "LLM par défaut", help: "Utilisé par tous les rôles qui n'ont pas leurs propres réglages.",
            fields: llmFields("LLM_") + [
                Field(name: "HINDSIGHT_API_LLM_CODEX_HOME", label: "Dossier de connexion Codex", help: "Vide = dossier Codex habituel sur ce Mac"),
                Field(
                    name: "HINDSIGHT_API_LLM_CHATGPT_HOME", label: "Dossier de connexion ChatGPT",
                    help: "Fournisseur chatgpt (serveur 1.1.0) ; vide = ~/.hindsight/chatgpt"),
            ], fallback: nil, caution: nil),
        Role(id: "retain", title: "Extraction des faits", help: "LLM qui lit les documents et extrait les faits.",
            fields: llmFields("RETAIN_LLM_") + [
                Field(
                    name: "HINDSIGHT_API_RETAIN_CHUNK_CONTEXT_TOKENS", label: "Contexte des extraits voisins (jetons)",
                    help: "0 = désactivé (défaut). Sinon, chaque extrait est lu avec la fin du précédent et le début du suivant, coupés à ce nombre de jetons et donnés en contexte seulement : les pronoms et renvois d'un extrait à l'autre se comprennent mieux, chaque appel coûte plus de jetons. Serveur 1.3.1"),
            ], fallback: "default", caution: nil),
        Role(id: "consolidation", title: "Consolidation", help: "LLM qui fusionne les faits en observations.",
            fields: llmFields("CONSOLIDATION_LLM_") + [
                Field(name: "HINDSIGHT_API_CONSOLIDATION_LLM_BATCH_SIZE", label: "Taille de lot", help: ""),
                Field(name: "HINDSIGHT_API_CONSOLIDATION_LLM_PARALLELISM", label: "Parallélisme",
                    help: "N'agit qu'entre portées d'observation différentes : les lots d'une même portée passent l'un après l'autre"),
                Field(
                    name: "HINDSIGHT_API_CONSOLIDATION_MAX_OUTAGE_RETRIES", label: "Reprises après une panne du fournisseur",
                    help: "Passes qu'une panne du fournisseur (service indisponible, quota) peut interrompre sur un même fait avant qu'il soit marqué en échec ; défaut 5, minimum 1. Serveur 1.3.1"),
            ], fallback: "default", caution: nil),
        Role(id: "reflect", title: "Reflect", help: "LLM qui rédige les réponses à partir de la mémoire.",
            fields: llmFields("REFLECT_LLM_"), fallback: "default", caution: nil),
        Role(id: "mental_model", title: "Pages", help: "LLM qui régénère les connaissances (pages de connaissance et modèles mentaux).",
            fields: llmFields("MENTAL_MODEL_REFRESH_LLM_"), fallback: "reflect", caution: nil),
        Role(id: "vlm", title: "Vision (VLM)", help: "Modèle qui décrit les images des documents.",
            fields: llmFields("VLM_").filter { field in
                ["_PROVIDER", "_MODEL", "_BASE_URL", "_API_KEY", "_EXTRA_BODY"].contains { field.name.hasSuffix($0) }
            }, fallback: nil, caution: nil),
        Role(
            id: "decision", title: "Modèle de décision",
            help: "Modèle qui répond à des questions typées (choix, score) à la place d'un appel LLM, partagé par la recherche, les réponses, la consolidation et les pages de connaissance. N'écrit pas de texte ; hors plafonds de dépense. Serveur 1.1.0 et suivants ; fournisseur hindsight à partir de la 1.2.0.",
            fields: [
                Field(
                    name: "HINDSIGHT_API_DECISION_MODEL_PROVIDER", label: "Fournisseur",
                    help: "none (défaut), hindsight (Hindsight Inference, 1.2.0), typesafe, cloudflare, openai, gemini (1.3.3)"),
                Field(name: "HINDSIGHT_API_DECISION_MODEL_MODEL", label: "Modèle", help: "Vide = défaut du fournisseur (hindsight : hs-decide-1-flash)"),
                Field(name: "HINDSIGHT_API_DECISION_MODEL_BASE_URL", label: "URL de base", help: "Vide = défaut du fournisseur ; http://127.0.0.1:8766 pour hs-decide-1-flash installé sur ce Mac"),
                Field(
                    name: "HINDSIGHT_API_DECISION_MODEL_API_KEY", label: "Clé d'API",
                    help: "Masquée dans l'app ; hindsight : vide = clé enregistrée par « hindsight-admin cloud login »"),
                Field(name: "HINDSIGHT_API_DECISION_MODEL_MAX_CONCURRENT", label: "Requêtes simultanées", help: "Défaut 24"),
                Field(name: "HINDSIGHT_API_DECISION_MODEL_TIMEOUT", label: "Timeout (s)", help: "Défaut 60"),
                Field(name: "HINDSIGHT_API_DECISION_MODEL_MAX_REQUEST_TOKENS", label: "Jetons max par requête", help: "Défaut 26 000 (hindsight : 54 000)"),
                Field(
                    name: "HINDSIGHT_API_RECALL_DECISION_MODEL_PROVIDER", label: "Recall : fournisseur",
                    help: "Vide = fournisseur global (sauf hindsight avant 1.3.3). Choisissez none pour conserver le classement dédié."),
                Field(
                    name: "HINDSIGHT_API_RECALL_DECISION_MODEL_PRUNE", label: "Recall : écarter les faits inutiles",
                    help: "true / false (défaut) ; sans requête de plus. Serveur 1.2.0"),
                Field(
                    name: "HINDSIGHT_API_RECALL_DECISION_MODEL_DEDUP", label: "Recall : retirer les doublons",
                    help: "true / false (défaut) ; une requête de plus par recherche. Serveur 1.2.0"),
                Field(
                    name: "HINDSIGHT_API_RECALL_DECISION_MODEL_FALLBACK", label: "Recall : se replier sur le reranker",
                    help: "false (défaut) : si le modèle de décision ne répond pas, la recherche qu'il classe échoue ; true : elle est classée par le reranker, avec une réponse moins bonne. Serveur 1.3.0"),
            ] + ["RECALL", "REFLECT", "CONSOLIDATION"].flatMap { operation in
                // Noms des fonctions tels que l'app les affiche partout (Recall, Reflect, Consolidation).
                let name = ["RECALL": "Recall", "REFLECT": "Reflect"][operation] ?? "Consolidation"
                return (operation == "RECALL" ? [] : [Field(name: "HINDSIGHT_API_\(operation)_DECISION_MODEL_PROVIDER", label: "\(name) : fournisseur", help: "Vide = héritage global ; none = désactivé")]) + [
                    Field(name: "HINDSIGHT_API_\(operation)_DECISION_MODEL_MODEL", label: "\(name) : modèle", help: "Modèle propre à cette opération"),
                    Field(name: "HINDSIGHT_API_\(operation)_DECISION_MODEL_BASE_URL", label: "\(name) : URL", help: "URL propre à cette opération"),
                    Field(name: "HINDSIGHT_API_\(operation)_DECISION_MODEL_API_KEY", label: "\(name) : clé", help: "Clé propre à cette opération, masquée"),
                ]
            } + [
                Field(name: "HINDSIGHT_API_REFLECT_USE_DECISION_MODEL", label: "Reflect : utiliser la décision", help: "true (défaut) / false ; une banque peut remplacer ce réglage"),
                Field(name: "HINDSIGHT_API_CONSOLIDATION_USE_DECISION_MODEL", label: "Consolidation : utiliser la décision", help: "true (défaut) / false"),
                Field(name: "HINDSIGHT_API_MENTAL_MODEL_REFRESH_USE_DECISION_MODEL", label: "Pages de connaissance : décision pendant la régénération", help: "true (défaut) / false ; parcours de repli"),
                Field(name: "HINDSIGHT_API_MENTAL_MODEL_DELTA_USE_DECISION_MODEL", label: "Pages de connaissance : filtrage des nouveaux faits", help: "true (défaut) / false ; régénération incrémentale"),
            ], fallback: nil,
            caution: "Ignoré par un serveur 1.0.0. Le fournisseur hindsight et les options prune/dedup demandent un serveur 1.2.0 ; sans URL locale, il envoie le contenu des faits à Hindsight Inference, le cloud de Hindsight AI."),
        Role(id: "embeddings", title: "Embeddings", help: "Vectorisation des faits.",
            fields: [
                Field(
                    name: "HINDSIGHT_API_EMBEDDINGS_PROVIDER", label: "Fournisseur",
                    help: "local, hindsight (hs-embed-1, 1.2.0), google (Gemini), openai, cohere, tei, litellm…"),
                Field(name: "HINDSIGHT_API_EMBEDDINGS_GEMINI_MODEL", label: "Modèle Gemini", help: ""),
                Field(name: "HINDSIGHT_API_EMBEDDINGS_GEMINI_API_KEY", label: "Clé Gemini", help: ""),
                Field(name: "HINDSIGHT_API_EMBEDDINGS_GEMINI_OUTPUT_DIMENSIONALITY", label: "Dimensions Gemini", help: ""),
                Field(name: "HINDSIGHT_API_EMBEDDINGS_OPENAI_MODEL", label: "Modèle OpenAI", help: ""),
                Field(name: "HINDSIGHT_API_EMBEDDINGS_OPENAI_API_KEY", label: "Clé OpenAI", help: ""),
                Field(name: "HINDSIGHT_API_EMBEDDINGS_OPENAI_BASE_URL", label: "URL OpenAI", help: ""),
                Field(name: "HINDSIGHT_API_EMBEDDINGS_OPENAI_DIMENSIONS", label: "Dimensions OpenAI", help: ""),
                Field(name: "HINDSIGHT_API_EMBEDDINGS_COHERE_MODEL", label: "Modèle Cohere", help: ""),
                Field(name: "HINDSIGHT_API_EMBEDDINGS_COHERE_API_KEY", label: "Clé Cohere", help: ""),
                Field(name: "HINDSIGHT_API_EMBEDDINGS_COHERE_BASE_URL", label: "URL Cohere", help: ""),
                Field(name: "HINDSIGHT_API_EMBEDDINGS_TEI_URL", label: "URL TEI", help: ""),
                Field(name: "HINDSIGHT_API_EMBEDDINGS_LITELLM_MODEL", label: "Modèle LiteLLM", help: ""),
                Field(name: "HINDSIGHT_API_EMBEDDINGS_LITELLM_API_KEY", label: "Clé LiteLLM", help: ""),
                Field(name: "HINDSIGHT_API_EMBEDDINGS_LITELLM_API_BASE", label: "URL LiteLLM", help: ""),
                Field(
                    name: "HINDSIGHT_API_EMBEDDINGS_LOCAL_MODEL", label: "Modèle local",
                    help: "Vide = BAAI/bge-small-en-v1.5 ; hindsight-ai/hs-embed-1 (384 dimensions, multilingue, sur CPU)"),
                Field(
                    name: "HINDSIGHT_API_EMBEDDINGS_HINDSIGHT_API_KEY", label: "Clé Hindsight Inference",
                    help: "Vide = clé enregistrée par « hindsight-admin cloud login »"),
            ], fallback: nil,
            caution: "Changer de modèle ou de dimension d'embeddings rend les vecteurs existants incompatibles : la recherche se dégrade jusqu'au recalcul des vecteurs (« hindsight-admin reembed », serveur 1.2.1, après une sauvegarde)."),
        Role(id: "reranker", title: "Classement", help: "Le reranker : il réordonne les résultats de chaque recherche.",
            fields: [
                Field(
                    name: "HINDSIGHT_API_RERANKER_PROVIDER", label: "Fournisseur",
                    help: "local, hindsight (hs-rerank-1, 1.2.0), cohere, tei, litellm, google…"),
                Field(name: "HINDSIGHT_API_RERANKER_COHERE_MODEL", label: "Modèle Cohere", help: ""),
                Field(name: "HINDSIGHT_API_RERANKER_COHERE_API_KEY", label: "Clé Cohere", help: ""),
                Field(name: "HINDSIGHT_API_RERANKER_COHERE_BASE_URL", label: "URL Cohere", help: ""),
                Field(name: "HINDSIGHT_API_RERANKER_TEI_URL", label: "URL TEI", help: ""),
                Field(name: "HINDSIGHT_API_RERANKER_LITELLM_MODEL", label: "Modèle LiteLLM", help: ""),
                Field(name: "HINDSIGHT_API_RERANKER_LITELLM_API_KEY", label: "Clé LiteLLM", help: ""),
                Field(name: "HINDSIGHT_API_RERANKER_LITELLM_API_BASE", label: "URL LiteLLM", help: ""),
                Field(name: "HINDSIGHT_API_RERANKER_GOOGLE_MODEL", label: "Modèle Google", help: ""),
                Field(name: "HINDSIGHT_API_RERANKER_GOOGLE_PROJECT_ID", label: "Projet Google", help: ""),
                Field(name: "HINDSIGHT_API_RERANKER_GOOGLE_SERVICE_ACCOUNT_KEY", label: "Clé du compte de service Google", help: ""),
                Field(
                    name: "HINDSIGHT_API_RERANKER_LOCAL_MODEL", label: "Modèle local",
                    help: "Vide = hindsight-ai/hs-rerank-1 en 1.2.0 (cross-encoder/ms-marco-MiniLM-L-6-v2 avant), sur CPU"),
                Field(
                    name: "HINDSIGHT_API_RERANKER_HINDSIGHT_API_KEY", label: "Clé Hindsight Inference",
                    help: "Vide = clé enregistrée par « hindsight-admin cloud login »"),
                Field(
                    name: "HINDSIGHT_API_RECENCY_ALPHA", label: "Poids de la récence",
                    help: "Vide = 0.2 : après le reranker, un fait récent gagne jusqu'à α/2 et un ancien perd autant ; 0 = ignorer la date. Serveur 1.3.0"),
            ], fallback: nil,
            caution: "Le reranker ne touche pas aux vecteurs : on peut en changer sans ré-indexer. En 1.2.0, le modèle local par défaut devient hs-rerank-1."),
        Role(
            id: "query", title: "Lecture des questions",
            help: "Comment la recherche lit une question : ses dates (« la semaine dernière ») et ses mots.",
            fields: [
                Field(
                    name: "HINDSIGHT_API_QUERY_ANALYZER", label: "Lecture des dates",
                    help: "text2date (défaut, serveur 1.3.1) : un petit modèle livré avec le serveur lit les dates d'une question en 16 langues, en 1 ms environ, sans appel à un LLM ; dateparser : la lecture d'avant (bibliothèque et règles), plus de 200 langues."),
                Field(
                    name: "HINDSIGHT_API_QUERY_ANALYZER_LANGUAGES", label: "Langues de dateparser",
                    help: "Codes séparés par des virgules (ex. fr,en) pour limiter la détection de langue ; seulement avec dateparser : text2date lit toutes ses langues."),
                Field(
                    name: "HINDSIGHT_API_TEXT_SEARCH_EXTENSION_NATIVE_MAX_TERM_DOC_FREQ", label: "Écarter les mots trop fréquents",
                    help: "Recherche par mots (PostgreSQL) : part des faits au-delà de laquelle un mot de la question est ignoré, ex. 0.5 pour les mots présents dans plus de la moitié des faits ; 1.0 = tous gardés (défaut). Le mot le plus rare reste toujours. Serveur 1.3.1"),
            ], fallback: nil, caution: nil),
        Role(id: "observability", title: "Journalisation", help: "Audit des accès et traces des appels LLM.",
            fields: [
                Field(name: "HINDSIGHT_API_AUDIT_LOG_ENABLED", label: "Journal d'audit", help: "true / false"),
                Field(name: "HINDSIGHT_API_LLM_TRACE_ENABLED", label: "Traces LLM", help: "true / false"),
                Field(name: "HINDSIGHT_API_AUDIT_LOG_RETENTION_DAYS", label: "Rétention de l'audit (jours)", help: "-1 = pour toujours (défaut)"),
                Field(name: "HINDSIGHT_API_LLM_TRACE_RETENTION_DAYS", label: "Rétention des traces LLM (jours)", help: "1 par défaut ; -1 = pour toujours. Plus long = consommation visible plus longtemps"),
            ], fallback: nil, caution: nil),
    ]

    public static var knownNames: Set<String> { Set(roles.flatMap { $0.fields.map(\.name) }) }

    /// Fournisseurs LLM connus avec leur modèle par défaut : copie de PROVIDER_DEFAULT_MODELS (config.py, 1.3.2),
    /// dans le même ordre. Le serveur prend ce modèle quand un rôle nomme un fournisseur sans modèle.
    public static let providerDefaultModels: [(provider: String, model: String)] = [
        ("openai", "gpt-6-luna"), ("openai-responses", "gpt-5.6"), ("anthropic", "claude-haiku-5-5"),
        ("gemini", "gemini-3.8-flash"), ("groq", "openai/gpt-oss-120b"), ("minimax", "MiniMax-M3"),
        ("deepseek", "deepseek-v4-flash"), ("zai", "glm-5.3-flash"), ("opencode-go", "deepseek-v4-flash"),
        ("atlas", "deepseek-ai/deepseek-v4-pro"), ("meta", "muse-spark-1.3"), ("ollama", "gemma3:12b"),
        ("ollama-cloud", "gemma3:12b"), ("llamacpp", "gemma-4-e2b-it"), ("lmstudio", "local-model"),
        ("vertexai", "google/gemini-3.1-flash-lite"), ("openai-codex", "gpt-5.6-luna"), ("chatgpt", "gpt-6-luna"),
        ("claude-code", "claude-sonnet-5-5"), ("cursor", "auto"), ("antigravity", "gemini-3.8-flash-low"),
        ("github-copilot", "gpt-5.6-terra"), ("mock", "mock-model"), ("none", "none"), ("litellm", "gpt-6-luna"),
        ("bedrock", "us.amazon.nova-2-lite-v1:0"), ("volcano", "doubao-pro-32k"), ("openrouter", "qwen/qwen3.5-9b"),
        ("requesty", "openai/gpt-6-luna"), ("fireworks", "accounts/fireworks/models/deepseek-v4-flash"),
        ("nous", "deepseek/deepseek-v4-flash"), ("xai-oauth", "grok-4.5"),
    ]

    public static func defaultModel(for provider: String) -> String? {
        providerDefaultModels.first { $0.provider == provider }?.model
    }
}
