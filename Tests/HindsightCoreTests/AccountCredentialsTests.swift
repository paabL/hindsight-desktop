import XCTest
import HindsightAPI
import HindsightTestSupport
@testable import HindsightCore

/// Un usage passé sur un compte (Claude Code, Codex) ne doit garder ni recevoir la clé d'un autre fournisseur :
/// claude-code la transmet à la CLI comme jeton de connexion, et chaque appel échoue (401).
@MainActor
final class AccountCredentialsTests: XCTestCase {
    let p = "HINDSIGHT_API_"

    func make(_ body: String) async throws -> (ServerSettingsViewModel, URL) {
        let file = FileManager.default.temporaryDirectory.appendingPathComponent("account-keys-\(UUID()).sh")
        try Data("#!/bin/bash\n\(body)\nexec hindsight-api\n".utf8).write(to: file)
        let client = makeClient(MockTransport())
        let vm = ServerSettingsViewModel(settings: InMemorySettingsStore([SettingsKey.launchScriptPath: file.path]), client: { client }, bank: { testBank })
        await vm.load()
        return (vm, file)
    }

    func testDiagramSwitchToClaudeCodeDropsTheUsagesOwnKeyAndURLButKeepsASetupToken() async throws {
        let (vm, file) = try await make("""
        export HINDSIGHT_API_LLM_PROVIDER=claude-code
        export HINDSIGHT_API_RETAIN_LLM_PROVIDER=openai
        export HINDSIGHT_API_RETAIN_LLM_MODEL=mistral-medium-latest
        export HINDSIGHT_API_RETAIN_LLM_BASE_URL=https://api.mistral.example/v1
        export HINDSIGHT_API_RETAIN_LLM_API_KEY=synthetic-mistral-key
        export HINDSIGHT_API_REFLECT_LLM_PROVIDER=openai
        export HINDSIGHT_API_REFLECT_LLM_API_KEY=sk-ant-oat01-synthetic
        """)
        defer { try? FileManager.default.removeItem(at: file) }
        try vm.prepareModelWorkflow([p + "RETAIN_LLM_PROVIDER": "claude-code", p + "RETAIN_LLM_MODEL": "claude-haiku-5-5"],
                                    revision: vm.modelWorkflow!.revision)
        XCTAssertNil(vm.draft!.value(p + "RETAIN_LLM_API_KEY"))
        XCTAssertNil(vm.draft!.value(p + "RETAIN_LLM_BASE_URL"))
        XCTAssertEqual(vm.draft!.value(p + "RETAIN_LLM_MODEL"), "claude-haiku-5-5")
        // Un jeton claude setup-token est la seule clé que claude-code sait utiliser : il reste.
        try vm.prepareModelWorkflow([p + "REFLECT_LLM_PROVIDER": "claude-code"], revision: vm.modelWorkflow!.revision)
        XCTAssertEqual(vm.draft!.value(p + "REFLECT_LLM_API_KEY"), "sk-ant-oat01-synthetic")
        XCTAssertEqual(vm.configurationProblems, [])
        // La suppression est un brouillon : la ligne est commentée, pas effacée.
        XCTAssertTrue(vm.draft!.text.contains("# export HINDSIGHT_API_RETAIN_LLM_API_KEY=synthetic-mistral-key"))
    }

    func testEditorProviderChangeToAnAccountDropsKeyAndURLAndLeavesKeyedProvidersAlone() async throws {
        let (vm, file) = try await make("""
        export HINDSIGHT_API_LLM_PROVIDER=openai
        export HINDSIGHT_API_LLM_API_KEY=synthetic-openai-key
        export HINDSIGHT_API_CONSOLIDATION_LLM_PROVIDER=gemini
        export HINDSIGHT_API_CONSOLIDATION_LLM_API_KEY=synthetic-gemini-key
        export HINDSIGHT_API_CONSOLIDATION_LLM_BASE_URL=https://gemini.example
        """)
        defer { try? FileManager.default.removeItem(at: file) }
        vm.selectProvider("anthropic", forRole: "consolidation")
        XCTAssertEqual(vm.draft!.value(p + "CONSOLIDATION_LLM_API_KEY"), "synthetic-gemini-key", "Un fournisseur à clé garde la sienne")
        vm.selectProvider("openai-codex", forRole: "consolidation")
        XCTAssertNil(vm.draft!.value(p + "CONSOLIDATION_LLM_API_KEY"))
        XCTAssertNil(vm.draft!.value(p + "CONSOLIDATION_LLM_BASE_URL"))
        XCTAssertEqual(vm.draft!.value(p + "LLM_API_KEY"), "synthetic-openai-key", "Seule la clé de l'usage changé part")
    }

    func testClaudeCodeInheritingAnotherProvidersKeyBlocksTheSave() async throws {
        // La panne de novembre : « LLM par défaut » sur Mistral avec sa clé, l'extraction passée sur Claude Code.
        let (vm, file) = try await make("""
        export HINDSIGHT_API_LLM_PROVIDER=openai
        export HINDSIGHT_API_LLM_BASE_URL=https://api.mistral.example/v1
        export HINDSIGHT_API_LLM_API_KEY=synthetic-mistral-key
        """)
        defer { try? FileManager.default.removeItem(at: file) }
        XCTAssertEqual(vm.configurationProblems, [])
        try vm.prepareModelWorkflow([p + "RETAIN_LLM_PROVIDER": "claude-code", p + "RETAIN_LLM_MODEL": "claude-haiku-5-5"],
                                    revision: vm.modelWorkflow!.revision)
        XCTAssertEqual(vm.configurationProblems.count, 1)
        let problem = try XCTUnwrap(vm.configurationProblems.first)
        XCTAssertTrue(problem.hasPrefix("La clé d'API de « LLM par défaut » irait à Claude Code pour Extraction des faits :"), problem)
        XCTAssertFalse(problem.contains("synthetic-mistral-key"), "Le message ne montre jamais la clé")
        vm.requestSave()
        XCTAssertNil(vm.confirmation, "Un script voué au 401 ne s'enregistre pas")
        XCTAssertEqual(vm.actionMessage, problem)
        // Mettre la clé sur l'usage qui en a besoin et passer le défaut sur un compte règle le problème.
        vm.setValue(p + "VLM_PROVIDER", "openai")
        vm.setValue(p + "VLM_API_KEY", "synthetic-mistral-key")
        vm.selectProvider("claude-code", forRole: "default")
        XCTAssertEqual(vm.configurationProblems, [])
    }

    func testAKeyedUsageThatLosesItsInheritedKeyIsReported() async throws {
        let (vm, file) = try await make("""
        export HINDSIGHT_API_LLM_PROVIDER=gemini
        export HINDSIGHT_API_LLM_API_KEY=synthetic-gemini-key
        export HINDSIGHT_API_REFLECT_LLM_PROVIDER=gemini
        """)
        defer { try? FileManager.default.removeItem(at: file) }
        vm.selectProvider("claude-code", forRole: "default")
        XCTAssertNil(vm.draft!.value(p + "LLM_API_KEY"))
        // Connaissances suit Réponses (Gemini) : une seule clé perdue, un seul message pour les deux usages.
        XCTAssertEqual(vm.configurationProblems, [
            "Réponses et Connaissances n'auraient plus de clé d'API : elle venait de « LLM par défaut ». Donnez-leur une clé dans leurs réglages, ou choisissez un fournisseur à compte.",
        ])
    }

    func testVisionChecksOnlyWhenItHasItsOwnClient() async throws {
        let (vm, file) = try await make("""
        export HINDSIGHT_API_LLM_PROVIDER=claude-code
        export HINDSIGHT_API_VLM_API_KEY=synthetic-mistral-key
        """)
        defer { try? FileManager.default.removeItem(at: file) }
        // Vision hérite du fournisseur de l'extraction (claude-code) mais garde sa clé Mistral : 401 sur les images.
        XCTAssertEqual(vm.configurationProblems.count, 1)
        XCTAssertTrue(vm.configurationProblems[0].hasPrefix("Vision (VLM) utilise Claude Code avec sa propre clé"))
        vm.setValue(p + "VLM_PROVIDER", "openai")
        XCTAssertEqual(vm.configurationProblems, [])
        vm.setValue(p + "VLM_PROVIDER", nil)
        vm.setValue(p + "VLM_API_KEY", nil)
        XCTAssertEqual(vm.configurationProblems, [], "Sans variable VLM, les images passent par l'extraction")
    }

    func testOneForeignKeyGivesOneProblemAndEnvironmentReferencesAreLeftAlone() async throws {
        let (vm, file) = try await make("""
        export HINDSIGHT_API_LLM_PROVIDER=claude-code
        export HINDSIGHT_API_LLM_API_KEY=synthetic-mistral-key
        """)
        defer { try? FileManager.default.removeItem(at: file) }
        XCTAssertEqual(vm.configurationProblems, [
            "LLM par défaut utilise Claude Code avec sa propre clé d'API, que reçoivent aussi Extraction des faits, Consolidation, Réponses et Connaissances : Claude Code la prendrait pour un jeton de connexion et chaque appel échouerait (erreur 401). Retirez cette clé dans ses réglages ; sans clé, Claude Code utilise la session de ce Mac.",
        ])
        // Une référence à l'environnement peut désigner un jeton : ni blocage, ni avertissement.
        vm.setValue(p + "LLM_API_KEY", nil)
        vm.restoreDraft(LaunchScript(text: vm.draft!.text + "export HINDSIGHT_API_LLM_API_KEY=\"$MY_TOKEN\"\n"))
        XCTAssertEqual(vm.draft!.assignment(p + "LLM_API_KEY")?.isDynamic, true)
        XCTAssertEqual(vm.configurationProblems, [])
        XCTAssertEqual(vm.actionableWarnings, [])
    }
}
