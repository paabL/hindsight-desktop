import Foundation

/// Hindsight takes the first nonempty EXTRA_BODY in the role's fallback chain.
/// Only the service tier belongs to the speed selector. Keep the other options native.
struct CodexSpeed {
    let name: String
    let options: [String: Any]?
    let inherited: [String: Any]?

    static func options(_ assignment: EnvAssignment?) -> [String: Any]? {
        guard let assignment else { return [:] }
        guard !assignment.isDynamic else { return nil }
        if assignment.value == "null" { return [:] }
        return (try? JSONSerialization.jsonObject(with: Data(assignment.value.utf8))) as? [String: Any]
    }

    init?(role: ServerSettingsCatalog.Role, script: LaunchScript) {
        guard let field = role.fields.first(where: { $0.name.hasSuffix("_EXTRA_BODY") }) else { return nil }
        name = field.name
        options = Self.options(script.assignment(name))
        var parent = role.id == "vlm" ? "retain" : role.fallback
        var fallback: [String: Any]? = [:]
        while let id = parent, let role = ServerSettingsCatalog.roles.first(where: { $0.id == id }),
              let field = role.fields.first(where: { $0.name.hasSuffix("_EXTRA_BODY") }) {
            fallback = Self.options(script.assignment(field.name))
            if fallback?.isEmpty != true { break }
            parent = role.fallback
        }
        inherited = fallback
    }

    static func label(_ options: [String: Any]?) -> String {
        guard let options else { return "custom" }
        guard let tier = options["service_tier"] else { return "Standard" }
        switch tier as? String {
        case "default": return "Standard"
        case "priority", "fast": return "Fast"
        default: return "custom"
        }
    }

    var effective: String { Self.label(options?.isEmpty == true ? inherited : options) }

    func apply(_ selection: String, to script: inout LaunchScript) throws {
        guard var body = options, effective != "custom", ["Standard", "Fast"].contains(selection) else {
            throw ServerSettingsViewModel.WorkflowError("Impossible de modifier la vitesse dans ce script.")
        }
        if selection == effective { return }
        if body.isEmpty, let inherited { body = inherited }
        body.removeValue(forKey: "service_tier")
        if selection == "Fast" {
            body["service_tier"] = "priority"
        } else if Self.label(inherited) != "Standard" {
            body["service_tier"] = "default"
        }
        try write(body, to: &script)
    }

    func write(_ body: [String: Any], to script: inout LaunchScript) throws {
        if body.isEmpty || (inherited.map { NSDictionary(dictionary: body).isEqual(to: $0) } == true) {
            script.unset(name)
        } else {
            let data = try JSONSerialization.data(withJSONObject: body, options: [.sortedKeys, .withoutEscapingSlashes])
            script.set(name, to: String(decoding: data, as: UTF8.self))
        }
    }
}

extension ServerSettingsViewModel {
    // The server inherits request options even across providers. An unrelated provider
    // could reject a Codex tier, so check both a change of speed and a change of provider.
    func speedProblems(for script: LaunchScript, replacing original: LaunchScript) -> [String] {
        for role in ServerSettingsCatalog.roles where role.isModelRole && Self.hasOwnClient(role.id, in: script) {
            guard let speed = CodexSpeed(role: role, script: script), speed.effective == "Fast" else { continue }
            let provider = Self.credential("PROVIDER", ofRole: role.id, in: script)?.value
            let previous = Self.credential("PROVIDER", ofRole: role.id, in: original)?.value
            let model = Self.credential("MODEL", ofRole: role.id, in: script)?.value
            let previousModel = Self.credential("MODEL", ofRole: role.id, in: original)?.value
            let wasFast = CodexSpeed(role: role, script: original)?.effective == "Fast"
            // Hindsight 1.3.2 does not pass extra_body to AntigravityLLM.
            if provider == "antigravity" { continue }
            if provider != "openai-codex" {
                if speed.options?.isEmpty == true && (!wasFast || previous == "openai-codex") {
                    return ["Un autre fournisseur hériterait de Fast. Remettez la vitesse héritée sur Standard et activez Fast par usage Codex."]
                }
            } else if (!wasFast || previous != provider || model != previousModel),
                      codexModelChoices.first(where: { $0.id == model })?.supportsFast == false {
                return ["Fast indisponible pour ce modèle. Choisissez Standard ou changez de modèle."]
            }
        }
        return []
    }

    /// Applies to both the diagram and the role editor, including a provider inherited from another role.
    func clearDepartingCodexSpeeds(from previous: LaunchScript, in next: inout LaunchScript) {
        for role in ServerSettingsCatalog.roles where role.isModelRole {
            guard let speed = CodexSpeed(role: role, script: next), var body = speed.options,
                  body["service_tier"] != nil, speed.effective != "custom",
                  Self.credential("PROVIDER", ofRole: role.id, in: previous)?.value == "openai-codex",
                  Self.credential("PROVIDER", ofRole: role.id, in: next)?.value != "openai-codex" else { continue }
            body.removeValue(forKey: "service_tier")
            try? speed.write(body, to: &next)
        }
    }

    public func prepareCodexSpeed(roleID: String, selection: String, revision: String) throws {
        guard let workflow = modelWorkflow, workflow.revision == revision, var next = draft else {
            throw WorkflowError("Les réglages ont changé. Actualisez avant de réessayer.")
        }
        guard let role = ServerSettingsCatalog.roles.first(where: { $0.id == roleID }),
              let speed = CodexSpeed(role: role, script: next),
              Self.hasOwnClient(roleID, in: next),
              workflow.identities[roleID]?.provider == "openai-codex" else {
            throw WorkflowError("La vitesse nécessite le fournisseur ChatGPT / Codex.")
        }
        try speed.apply(selection, to: &next)
        if let original, let initial = CodexSpeed(role: role, script: original),
           initial.effective == selection, let before = initial.options,
           let after = CodexSpeed.options(next.assignment(speed.name)),
           NSDictionary(dictionary: before).isEqual(to: after) {
            next.restore(speed.name, from: original)
        }
        restoreDraft(next)
    }
}
