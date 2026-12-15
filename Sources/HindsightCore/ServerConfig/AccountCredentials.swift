import Foundation

/// Clés des usages LLM face aux fournisseurs à compte (Claude Code, Codex).
///
/// Le serveur (memory_engine.py, 1.3.1) résout le fournisseur et la clé de chaque usage ainsi : la valeur propre
/// à l'usage, sinon celle de son parent. Extraction, Consolidation et Réponses héritent de « LLM par défaut »,
/// Connaissances de Réponses, Vision d'Extraction. Une valeur vide ne coupe pas cet héritage (`getenv(...) or None`).
/// claude-code passe la clé reçue à la CLI comme jeton `CLAUDE_CODE_OAUTH_TOKEN` : la clé d'un autre fournisseur
/// y fait échouer chaque appel (401), comme du 25 novembre au 4 décembre 2026 avec une clé Mistral. Codex ignore
/// la clé.
extension ServerSettingsViewModel {
    /// Fournisseurs qui s'authentifient par la session du client officiel de ce Mac.
    public static let accountProviders: Set<String> = ["claude-code", "openai-codex", "chatgpt", "antigravity"]

    /// Fournisseurs que le serveur fait tourner sans clé (`_PROVIDERS_WITHOUT_API_KEY`, provider_auth.py, 1.3.1).
    static let keylessProviders: Set<String> = [
        "ollama", "lmstudio", "llamacpp", "openai-codex", "chatgpt", "claude-code", "cursor", "antigravity",
        "github-copilot", "mock", "none", "vertexai", "litellm", "litellmrouter", "bedrock", "nous", "xai-oauth",
    ]

    /// Parent de chaque usage pour le fournisseur et la clé, tel que le serveur le résout.
    static let credentialParent = [
        "retain": "default", "consolidation": "default", "reflect": "default", "mental_model": "reflect", "vlm": "retain",
    ]

    static func llmPrefix(ofRole id: String) -> String? {
        [
            "default": "HINDSIGHT_API_LLM_", "retain": "HINDSIGHT_API_RETAIN_LLM_",
            "consolidation": "HINDSIGHT_API_CONSOLIDATION_LLM_", "reflect": "HINDSIGHT_API_REFLECT_LLM_",
            "mental_model": "HINDSIGHT_API_MENTAL_MODEL_REFRESH_LLM_", "vlm": "HINDSIGHT_API_VLM_",
        ][id]
    }

    struct Credential {
        let value: String
        let isDynamic: Bool
        /// Usage qui porte la valeur : l'usage lui-même ou l'un de ses parents.
        let role: String
    }

    /// Valeur que le serveur retiendra pour cet usage (`suffix` : PROVIDER, API_KEY, BASE_URL).
    static func credential(_ suffix: String, ofRole id: String, in script: LaunchScript) -> Credential? {
        guard let prefix = llmPrefix(ofRole: id) else { return nil }
        if let assignment = script.assignment(prefix + suffix), !assignment.value.isEmpty {
            return Credential(value: assignment.value, isDynamic: assignment.isDynamic, role: id)
        }
        return credentialParent[id].flatMap { credential(suffix, ofRole: $0, in: script) }
    }

    /// Jeton accepté par claude-code (`claude setup-token`), ou référence à l'environnement qui le nomme.
    static func isClaudeToken(_ key: Credential) -> Bool {
        key.isDynamic ? key.value.lowercased().contains("claude") : key.value.hasPrefix("sk-ant-oat")
    }

    /// Vision n'a son propre client que si l'une de ses variables est posée ; sinon les images passent par
    /// Extraction, déjà vérifiée.
    static func hasOwnClient(_ id: String, in script: LaunchScript) -> Bool {
        guard id == "vlm", let prefix = llmPrefix(ofRole: id) else { return true }
        return ["PROVIDER", "MODEL", "API_KEY", "BASE_URL"].contains { !(script.value(prefix + $0) ?? "").isEmpty }
    }

    /// Passer un usage sur un compte retire la clé et l'URL qui lui sont propres : Claude Code prendrait la clé
    /// pour un jeton de connexion, Codex l'ignore, et l'URL d'un autre fournisseur ne leur sert à rien. Un jeton
    /// claude setup-token reste. Un usage resté sur un fournisseur à clé ne change pas.
    static func dropAccountCredentials(ofRole id: String, in script: inout LaunchScript) {
        guard let prefix = llmPrefix(ofRole: id),
              let provider = credential("PROVIDER", ofRole: id, in: script)?.value.lowercased(),
              accountProviders.contains(provider) else { return }
        let keyName = prefix + "API_KEY", urlName = prefix + "BASE_URL"
        if let key = script.assignment(keyName), !key.value.isEmpty,
           !(provider == "claude-code" && isClaudeToken(Credential(value: key.value, isDynamic: key.isDynamic, role: id))) {
            script.unset(keyName)
        }
        if !(script.value(urlName) ?? "").isEmpty { script.unset(urlName) }
    }

    private static func roleTitle(_ id: String) -> String {
        ServerSettingsCatalog.roles.first { $0.id == id }?.title ?? id
    }

    /// « A », « A et B », « A, B et C ».
    static func frenchList(_ items: [String]) -> String {
        items.count < 2 ? items.joined() : items.dropLast().joined(separator: ", ") + " et " + items.last!
    }

    /// Usages qui échoueraient à cause de leur clé, un message par clé en cause : Claude Code recevrait la clé
    /// d'un autre fournisseur (échec certain, que le brouillon y touche ou non), ou des usages à clé perdraient
    /// la leur dans ce brouillon. Une référence à l'environnement (`$VAR`) n'est jamais signalée : l'app ne peut
    /// pas savoir si elle désigne un jeton.
    func credentialProblems(for draft: LaunchScript, replacing original: LaunchScript) -> [String] {
        var foreign: [(holder: String, users: [String])] = [], lost: [(holder: String, users: [String])] = []
        func add(_ user: String, to holder: String, in groups: inout [(holder: String, users: [String])]) {
            if let i = groups.firstIndex(where: { $0.holder == holder }) { groups[i].users.append(user) } else { groups.append((holder, [user])) }
        }
        for role in ServerSettingsCatalog.roles where role.isModelRole && Self.hasOwnClient(role.id, in: draft) {
            let provider = Self.credential("PROVIDER", ofRole: role.id, in: draft)?.value.lowercased() ?? ""
            let key = Self.credential("API_KEY", ofRole: role.id, in: draft)
            if provider == "claude-code", let key, !key.isDynamic, !Self.isClaudeToken(key) {
                add(role.id, to: key.role, in: &foreign)
            } else if key == nil, !provider.isEmpty, !Self.keylessProviders.contains(provider),
                      let before = Self.credential("API_KEY", ofRole: role.id, in: original) {
                add(role.id, to: before.role, in: &lost)
            }
        }
        let consequence = "Claude Code la prendrait pour un jeton de connexion et chaque appel échouerait (erreur 401)."
        return foreign.map { holder, users in
            let others = Self.frenchList(users.filter { $0 != holder }.map(Self.roleTitle))
            if users.contains(holder) {
                return "\(Self.roleTitle(holder)) utilise Claude Code avec sa propre clé d'API\(others.isEmpty ? "" : ", que reçoivent aussi \(others)") : \(consequence) Retirez cette clé dans ses réglages ; sans clé, Claude Code utilise la session de ce Mac."
            }
            return "La clé d'API de « \(Self.roleTitle(holder)) » irait à Claude Code pour \(others) : \(consequence) Une clé vide ne coupe pas cet héritage : mettez cette clé sur les seuls usages qui en ont besoin, plutôt que sur « \(Self.roleTitle(holder)) »."
        } + lost.map { holder, users in
            let names = Self.frenchList(users.map(Self.roleTitle))
            let origin = users == [holder] ? "" : " : elle venait de « \(Self.roleTitle(holder)) »"
            return users.count == 1
                ? "\(names) n'aurait plus de clé d'API\(origin). Donnez-lui sa propre clé dans ses réglages, ou choisissez un fournisseur à compte."
                : "\(names) n'auraient plus de clé d'API\(origin). Donnez-leur une clé dans leurs réglages, ou choisissez un fournisseur à compte."
        }
    }
}
