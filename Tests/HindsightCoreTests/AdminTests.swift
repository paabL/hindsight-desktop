import XCTest
import HindsightAPI
import HindsightTestSupport
@testable import HindsightCore

@MainActor
final class FactCurationTests: XCTestCase {
    func make(_ t: MockTransport, hit: FactHit) -> FactDetailViewModel {
        t.on("GET", "\(bankPath)/memories/m1", json: Fixture.string("memory_m1"))
        t.on("GET", "/v1/default/chunks/codex-abc-task-002_0", json: Fixture.string("chunk_m1"))
        t.on("PATCH", "\(bankPath)/memories/m1", json: #"{"success":true}"#)
        return FactDetailViewModel(client: makeClient(t), bank: testBank, hit: hit)
    }
    var m1: FactHit { FactHit(id: "m1", text: "Les tests de l'étape 1 ont échoué trois fois.", type: "experience", context: "task 002") }

    func testEditSendsOnlyChangedFieldsPlusTextAfterConfirmation() async throws {
        let t = MockTransport()
        let vm = make(t, hit: m1)
        await vm.load()
        var changed = 0
        vm.onChanged = { changed += 1 }
        XCTAssertTrue(vm.canCurate)
        vm.beginEdit()
        vm.edit?.occurredStart = "2026-10-17T19:00:00Z"
        vm.requestSaveEdit()
        XCTAssertTrue(vm.confirmation!.message.contains("exige le texte"))
        XCTAssertTrue(t.requests.filter { $0.method == "PATCH" }.isEmpty)
        await vm.confirmation!.perform()
        let body = try XCTUnwrap(t.requests.first { $0.method == "PATCH" }?.bodyJSON)
        XCTAssertEqual(body["occurred_start"], "2026-10-17T19:00:00Z")
        XCTAssertEqual(body["text"], .string(m1.text))
        XCTAssertNil(body["context"], "champ inchangé omis")
        XCTAssertNil(body["fact_type"])
        XCTAssertNil(vm.edit)
        XCTAssertEqual(vm.actionMessage, "Fait corrigé.")
        XCTAssertEqual(changed, 1)
    }

    func testNoChangeMeansNoRequest() async {
        let t = MockTransport()
        let vm = make(t, hit: m1)
        await vm.load()
        vm.beginEdit()
        vm.requestSaveEdit()
        XCTAssertNil(vm.confirmation)
        XCTAssertNil(vm.edit)
    }

    func testInvalidateAndRevalidate() async throws {
        let t = MockTransport()
        let vm = make(t, hit: m1)
        vm.requestInvalidate(reason: "  doublon ")
        XCTAssertEqual(vm.confirmation?.severity, .destructive)
        await vm.confirmation!.perform()
        var body = try XCTUnwrap(t.requests.last { $0.method == "PATCH" }?.bodyJSON)
        XCTAssertEqual(body["state"], "invalidated")
        XCTAssertEqual(body["reason"], "doublon")
        vm.requestRevalidate()
        await vm.confirmation!.perform()
        body = try XCTUnwrap(t.requests.last { $0.method == "PATCH" }?.bodyJSON)
        XCTAssertEqual(body["state"], "valid")
    }

    func testObservationsCannotBeCurated() async {
        let vm = make(MockTransport(), hit: FactHit(id: "o", text: "x", type: "observation"))
        XCTAssertFalse(vm.canCurate)
    }

    func testRefusalIsReported() async {
        let t = MockTransport()
        let vm = make(t, hit: m1)
        t.on("PATCH", "\(bankPath)/memories/m1", json: #"{"detail":"Only world/experience facts can be curated"}"#, status: 400)
        vm.requestInvalidate(reason: "")
        await vm.confirmation!.perform()
        XCTAssertTrue(vm.actionMessage!.contains("can be curated"))
    }
}

@MainActor
final class DocumentAdminTests: XCTestCase {
    func reader(_ t: MockTransport) async -> DocumentReaderViewModel {
        t.installStandardRoutes()
        let c = makeClient(t)
        let r = DocumentReaderViewModel(client: c, bank: testBank, documentID: "codex-abc-task-002", attachmentLoader: AttachmentLoader(client: c))
        await r.load()
        return r
    }

    func testTagsReplaceTheWholeSet() async throws {
        let t = MockTransport()
        let r = await reader(t)
        t.on("PATCH", "\(bankPath)/documents/codex-abc-task-002", json: #"{"success":true}"#)
        r.requestUpdateTags(["task:002", "source:codex"])
        XCTAssertNil(r.confirmation, "même ensemble : rien à faire")
        r.requestUpdateTags(["task:002", "revu", " "])
        let c = try XCTUnwrap(r.confirmation)
        XCTAssertEqual(c.severity, .destructive, "un tag retiré")
        XCTAssertTrue(c.message.contains("Ajoutées : revu"))
        XCTAssertTrue(c.message.contains("Retirées : source:codex"))
        await c.perform()
        let body = try XCTUnwrap(t.requests.first { $0.method == "PATCH" }?.bodyJSON)
        XCTAssertEqual(body["tags"], ["revu", "task:002"])
    }

    func testReprocessAndDeleteRequireConfirmationAndTypedID() async throws {
        let t = MockTransport()
        let r = await reader(t)
        t.on("POST", "\(bankPath)/documents/codex-abc-task-002/reprocess", json: #"{"success":true,"operation_id":"op9","items_count":1}"#)
        t.on("DELETE", "\(bankPath)/documents/codex-abc-task-002", json: #"{"success":true,"message":"ok","document_id":"codex-abc-task-002","memory_units_deleted":30}"#)
        await r.requestReprocess()
        XCTAssertTrue(r.confirmation!.message.hasPrefix("Ses 30 faits seront supprimés puis ré-extraits"))
        await r.confirmation!.perform()
        XCTAssertEqual(r.actionMessage, "Retraitement en file : suivez-le dans « Configuration de la banque › Opérations ».", "pas d'identifiant technique")
        var deleted = false
        r.onDeleted = { deleted = true }
        r.requestDelete()
        let c = try XCTUnwrap(r.confirmation)
        XCTAssertFalse(c.isSatisfied(by: "codex"))
        XCTAssertTrue(c.isSatisfied(by: "codex-abc-task-002"))
        await c.perform()
        XCTAssertTrue(deleted)
        XCTAssertEqual(r.actionMessage, "Document supprimé (30 faits).")
    }
}

@MainActor
final class BankAdminTests: XCTestCase {
    func testRefreshAllChecksBothQueuesAndOnlySubmitsConfirmedItems() async throws {
        let t = MockTransport()
        let vm = make(t)
        let estimator = CostEstimator(settings: InMemorySettingsStore(), client: { makeClient(t) })
        vm.estimate = { estimator.estimate($0, bank: testBank) }
        t.on("GET", "\(bankPath)/mental-models") { req in
            let offset = Int(req.queryValue("offset") ?? "") ?? 0
            let ids = offset == 0 ? ["page", "pending", "processing"] : ["late", "model", "rejected"]
            let rows = ids.map { id in
                #"{"id":"\#(id)","bank_id":"b","name":"\#(id)","tags":[],"is_knowledge_page":\#(id == "page")}"#
            }.joined(separator: ",")
            return .json(#"{"items":[\#(rows)],"limit":3,"offset":\#(offset),"total":6}"#)
        }
        func queue(includeLate: Bool) {
            t.on("GET", "\(bankPath)/operations") { req in
                let status = req.queryValue("status") ?? ""
                let offset = Int(req.queryValue("offset") ?? "") ?? 0
                let ids = status == "processing" ? ["processing"] : ["other", "pending"] + (includeLate ? ["late"] : [])
                let id = ids[offset]
                let row = #"{"id":"op-\#(id)","task_type":"refresh_mental_model","mental_model_id":"\#(id)","items_count":1,"status":"\#(status)","created_at":"2026-12-10T10:00:00Z"}"#
                return .json(#"{"operations":[\#(row)],"bank_id":"b","total":\#(ids.count),"limit":1,"offset":\#(offset)}"#)
            }
        }
        vm.knowledgeBatch.pollInterval = .milliseconds(10)
        t.on("GET", "/health", json: "{}")
        t.on("GET", "\(bankPath)/operations/op-r", json: #"{"operation_id":"op-r","status":"processing"}"#)
        queue(includeLate: false)
        t.on("POST", "\(bankPath)/mental-models/*/refresh", json: #"{"operation_id":"op-r","status":"queued"}"#)
        t.on("POST", "\(bankPath)/mental-models/rejected/refresh", json: #"{"detail":"refused"}"#, status: 403)
        await vm.requestRefreshAllMentalModels()
        let confirmation = try XCTUnwrap(vm.confirmation)
        XCTAssertTrue(confirmation.title.contains(testBank))
        XCTAssertTrue(confirmation.message.contains("4 connaissances sur 6"))
        XCTAssertTrue(confirmation.message.contains(estimator.estimate(.mentalModelRefresh(count: 4), bank: testBank).summary))
        XCTAssertTrue(t.requests.allSatisfy { $0.method == "GET" })
        queue(includeLate: true)
        await confirmation.perform()
        try await waitForBatch { vm.knowledgeBatch.progress?.skipped == 1 }
        XCTAssertEqual(vm.knowledgeBatch.progress?.phase, "waiting")
        XCTAssertFalse(t.requests.contains { $0.method == "POST" })
        t.on("GET", "\(bankPath)/operations", json: #"{"operations":[],"bank_id":"b","limit":100,"offset":0,"total":0}"#)
        try await waitForBatch { t.requests.filter { $0.path.hasSuffix("/operations/op-r") }.count >= 2 }
        XCTAssertEqual(t.requests.filter { $0.method == "POST" }.map(\.path), ["\(bankPath)/mental-models/page/refresh"])
        XCTAssertEqual(vm.knowledgeBatch.progress?.currentName, "page")
        t.on("GET", "\(bankPath)/operations/op-r", json: #"{"operation_id":"op-r","status":"completed"}"#)
        try await waitForBatch { !vm.knowledgeBatch.isRunning }
        XCTAssertEqual(t.requests.filter { $0.method == "POST" }.map(\.path),
                       ["page", "model", "rejected"].map { "\(bankPath)/mental-models/\($0)/refresh" })
        XCTAssertEqual(vm.knowledgeBatch.progress?.completed, 2)
        XCTAssertEqual(vm.knowledgeBatch.progress?.failed, 1)
        XCTAssertEqual(vm.knowledgeBatch.progress?.skipped, 1)
        XCTAssertEqual(vm.knowledgeBatch.progress?.phase, "completed")
        XCTAssertFalse(vm.refreshingIDs.contains("rejected"))
        XCTAssertTrue(vm.refreshSubmissionErrors["rejected"]?.contains("403") == true)
    }

    private func waitForBatch(_ condition: () -> Bool) async throws {
        let deadline = ContinuousClock.now + .seconds(4)
        while !condition(), ContinuousClock.now < deadline { try await Task.sleep(for: .milliseconds(5)) }
        XCTAssertTrue(condition())
    }

    func testRefreshBatchDoesNotReplayOrContinueAnUncertainSubmission() async throws {
        let t = MockTransport()
        t.on("GET", "/health", json: "{}")
        t.on("POST", "\(bankPath)/mental-models/one/refresh", json: #"{"detail":"lost connection"}"#, status: 503)
        let batch = KnowledgeRefreshBatch()
        batch.start(bank: testBank, ids: ["one", "two"], names: [:], client: makeClient(t), active: [],
                    pause: { nil }, readActive: { [] }, rejected: { _, _ in })
        try await waitForBatch { !batch.isRunning }
        XCTAssertEqual(batch.progress?.phase, "interrupted")
        XCTAssertTrue(batch.progress?.issue?.contains("503") == true)
        XCTAssertEqual(t.requests.filter { $0.method != "GET" }.map(\.path), ["\(bankPath)/mental-models/one/refresh"])
    }

    func testRefreshBatchCountsTerminalFailureAndStopOnlyDropsFutureSubmissions() async throws {
        let t = MockTransport()
        t.on("GET", "/health", json: "{}")
        for (id, status) in [("one", "failed"), ("two", "pending")] {
            t.on("POST", "\(bankPath)/mental-models/\(id)/refresh", json: #"{"operation_id":"op-\#(id)","status":"pending"}"#)
            t.on("GET", "\(bankPath)/operations/op-\(id)", json: #"{"operation_id":"op-\#(id)","status":"\#(status)"}"#)
        }
        let batch = KnowledgeRefreshBatch()
        batch.start(bank: testBank, ids: ["one", "two", "three"], names: [:], client: makeClient(t), active: [],
                    pause: { nil }, readActive: { [] }, rejected: { _, _ in })
        try await waitForBatch { t.requests.contains { $0.path.hasSuffix("/operations/op-two") } }
        XCTAssertEqual(batch.progress?.failed, 1)
        XCTAssertTrue(batch.contains(bank: testBank, id: "three"))
        XCTAssertFalse(batch.contains(bank: "other", id: "three"))
        batch.stop()
        XCTAssertEqual(batch.progress?.phase, "stopped")
        XCTAssertFalse(batch.isRunning)
        XCTAssertEqual(t.requests.filter { $0.method != "GET" }.map(\.path),
                       ["one", "two"].map { "\(bankPath)/mental-models/\($0)/refresh" })
    }

    func testRefreshAllRechecksPauseAndRefusesAnUnreadableQueue() async throws {
        let t = MockTransport()
        let vm = make(t)
        t.on("GET", "/health") { _ in MockResponse(headers: ["X-Hindsight-Mode": "consultation"]) }
        await vm.requestRefreshAllMentalModels()
        XCTAssertNil(vm.confirmation)
        XCTAssertTrue(vm.actionMessage?.contains("consultation") == true)
        t.on("GET", "/health", json: "{}")
        t.on("GET", "\(bankPath)/operations", json: #"{"operations":[],"bank_id":"b","limit":100,"offset":0,"total":0}"#)
        await vm.requestRefreshAllMentalModels()
        let confirmation = try XCTUnwrap(vm.confirmation)
        vm.pauseGate = { _ in "Pause" }
        await confirmation.perform()
        XCTAssertEqual(vm.actionMessage, "Pause")
        vm.pauseGate = nil
        t.on("GET", "\(bankPath)/operations", json: #"{"detail":"offline"}"#, status: 503)
        await confirmation.perform()
        XCTAssertTrue(vm.actionMessage?.contains("503") == true)
        XCTAssertTrue(t.requests.allSatisfy { $0.method == "GET" })
    }

    func make(_ t: MockTransport) -> BankAdminViewModel {
        t.on("GET", "\(bankPath)/config", json: #"{"bank_id":"b","config":{"reflect_mission":"Aider l’utilisateur","disposition_skepticism":4,"disposition_literalism":3,"disposition_empathy":2,"audit_log_enabled":false},"overrides":{"disposition_skepticism":4}}"#)
        t.on("GET", "\(bankPath)/directives", json: #"{"items":[{"id":"d1","bank_id":"b","name":"Style","content":"Réponds en français","priority":0,"is_active":true,"tags":[]}],"total":1,"limit":100,"offset":0}"#)
        t.on("GET", "\(bankPath)/mental-models", json: #"{"items":[{"id":"mm1","bank_id":"b","name":"Synthèse","tags":[]}],"total":1,"limit":100,"offset":0}"#)
        t.on("PATCH", "\(bankPath)/config", json: #"{"bank_id":"b","config":{},"overrides":{}}"#)
        return BankAdminViewModel(client: makeClient(t), bank: testBank)
    }

    func testMentalModelDetailIsReadWithItsContentAndRefreshPolicy() async throws {
        let t = MockTransport()
        let vm = make(t)
        t.on("GET", "\(bankPath)/mental-models/mm1", json: ###"{"id":"mm1","bank_id":"b","name":"Synthèse","content":"## Titre\nTexte","tags":[],"trigger":{"mode":"delta","refresh_after_consolidation":true,"refresh_cron":"0 6 * * *","exclude_mental_models":true}}"###)
        await vm.loadMentalModel("mm1")
        let m = try XCTUnwrap(vm.mentalModelDetail.value)
        XCTAssertEqual(m.content, "## Titre\nTexte", "la liste ne transmet pas le contenu : il vient du détail")
        XCTAssertEqual(BankAdminViewModel.refreshPolicy(m.trigger), "Automatique : après chaque consolidation et selon l'horaire « 0 6 * * * »")
        XCTAssertEqual(BankAdminViewModel.refreshPolicy(nil), "À la main seulement")
        XCTAssertFalse(t.requests.contains { $0.method != "GET" }, "lire un modèle mental n'écrit rien")
    }

    // MARK: Modifier le nom et la question d'une connaissance

    /// Modèle mental ouvert (la liste ne porte pas la question : la modification part de la page complète).
    private func openModel(_ t: MockTransport, _ vm: BankAdminViewModel, page: Bool = false) async throws -> MentalModelResponse {
        let id = page ? "mm2" : "mm1"
        t.on("GET", "\(bankPath)/mental-models/\(id)", json: #"{"id":"\#(id)","bank_id":"b","name":"TODO","source_query":"Mes échéances ?","tags":[],"is_knowledge_page":\#(page)}"#)
        await vm.loadMentalModel(id)
        return try XCTUnwrap(vm.mentalModelDetail.value)
    }

    func testRenamingAMentalModelSendsOnlyItsNameAfterConfirmation() async throws {
        let t = MockTransport()
        let vm = make(t)
        let m = try await openModel(t, vm)
        t.on("PATCH", "\(bankPath)/mental-models/mm1", json: #"{"id":"mm1","bank_id":"b","name":"Échéances","source_query":"Mes échéances ?","tags":[]}"#)
        vm.requestUpdateMentalModel(m, name: "  Échéances ", sourceQuery: "Mes échéances ?")
        let c = try XCTUnwrap(vm.confirmation)
        XCTAssertEqual(c.title, "Renommer le modèle mental « TODO » ?")
        XCTAssertEqual(c.message, "Nouveau nom : « Échéances »\n\nSon contenu ne change pas.")
        XCTAssertEqual(c.confirmTitle, "Enregistrer")
        XCTAssertFalse(t.requests.contains { $0.method != "GET" }, "rien n'est écrit avant la confirmation")
        await c.perform()
        let body = try XCTUnwrap(t.requests.first { $0.method == "PATCH" }?.bodyJSON)
        XCTAssertEqual(body, .object(["name": "Échéances"]), "seul le champ modifié part")
        XCTAssertFalse(t.requests.contains { $0.path.hasSuffix("/refresh") }, "un nouveau nom ne régénère rien")
        XCTAssertFalse(vm.refreshingIDs.contains("mm1"))
        XCTAssertEqual(vm.actionMessage, "Modèle mental renommé.")
    }

    func testANewQuestionIsSavedAndRegeneratedUnderOneConfirmation() async throws {
        let t = MockTransport()
        let vm = make(t)
        let m = try await openModel(t, vm)
        t.on("PATCH", "\(bankPath)/mental-models/mm1", json: #"{"id":"mm1","bank_id":"b","name":"TODO","source_query":"Mes échéances des six prochaines semaines ?","tags":[]}"#)
        t.on("POST", "\(bankPath)/mental-models/mm1/refresh", json: #"{"operation_id":"op-r","status":"pending"}"#)
        vm.requestUpdateMentalModel(m, name: "TODO", sourceQuery: "Mes échéances des six prochaines semaines ?\n")
        let c = try XCTUnwrap(vm.confirmation)
        XCTAssertEqual(c.title, "Modifier la question de « TODO » ?")
        XCTAssertEqual(c.message, "Nouvelle question : Mes échéances des six prochaines semaines ?\n\nLe modèle mental est aussitôt régénéré par le LLM pour cette question (opération asynchrone).")
        XCTAssertEqual(c.confirmTitle, "Enregistrer et régénérer")
        await c.perform()
        let body = try XCTUnwrap(t.requests.first { $0.method == "PATCH" }?.bodyJSON)
        XCTAssertEqual(body, .object(["source_query": "Mes échéances des six prochaines semaines ?"]))
        let writes = t.requests.filter { $0.method != "GET" }.map { "\($0.method) \($0.path)" }
        XCTAssertEqual(writes, ["PATCH \(bankPath)/mental-models/mm1", "POST \(bankPath)/mental-models/mm1/refresh"], "la question d'abord, puis sa régénération")
        XCTAssertTrue(vm.refreshingIDs.contains("mm1"))
        XCTAssertEqual(vm.actionMessage, "Question de « TODO » modifiée ; régénération mise en file : suivi dans « Configuration de la banque › Opérations ».")
        XCTAssertEqual(vm.mentalModelDetail.value?.id, "mm1", "la page ouverte est relue")
    }

    func testPageCreationNeedsSupportAndConfirmationAndKeepsServerDefaults() async throws {
        let t = MockTransport()
        let vm = make(t)
        vm.requestCreateMentalModel(name: "Plan", sourceQuery: "Objectifs ?", page: true)
        XCTAssertNil(vm.confirmation)
        vm.pagesAPI = true
        t.on("POST", "\(bankPath)/pages", json: #"{"page_id":"kp-4","mental_model_id":"m-4","operation_id":"op-4"}"#)
        vm.requestCreateMentalModel(name: " Plan ", sourceQuery: " Objectifs ? ", page: true)
        let confirmation = try XCTUnwrap(vm.confirmation)
        XCTAssertEqual(confirmation.title, "Créer la page « Plan » ?")
        XCTAssertTrue(t.requests.isEmpty)
        vm.pauseGate = { _ in "Pause" }
        await confirmation.perform()
        XCTAssertTrue(t.requests.isEmpty)
        vm.pauseGate = nil
        vm.requestCreateMentalModel(name: " Plan ", sourceQuery: " Objectifs ? ", page: true)
        let resumed = try XCTUnwrap(vm.confirmation)
        await resumed.perform()
        let posts = t.requests.filter { $0.method == "POST" }
        XCTAssertEqual(posts.map(\.path), ["\(bankPath)/pages"])
        XCTAssertEqual(posts.first?.bodyJSON, .object(["name": "Plan", "source_query": "Objectifs ?"]))
        XCTAssertTrue(vm.refreshingIDs.contains("m-4"))
    }

    func testCurrentPageFieldAndRouteTakePrecedenceOverDeprecatedAlias() async throws {
        let t = MockTransport()
        let vm = make(t)
        vm.pagesAPI = true
        t.on("GET", "\(bankPath)/mental-models/mm", json: #"{"id":"mm","bank_id":"b","name":"TODO","tags":[],"is_page":true,"is_knowledge_page":false}"#)
        t.on("GET", "\(bankPath)/pages/tree", json: #"{"roots":[{"id":"kp","kind":"page","name":"TODO","mental_model_id":"mm","managed":false,"tags":[],"children":[]}]}"#)
        t.on("PATCH", "\(bankPath)/pages/nodes/kp", json: #"{"id":"kp","kind":"page","name":"Plan","mental_model_id":"mm","managed":false,"tags":[],"children":[]}"#)
        await vm.loadMentalModel("mm")
        let page = try XCTUnwrap(vm.mentalModelDetail.value)
        vm.requestUpdateMentalModel(page, name: "Plan", sourceQuery: "")
        let c = try XCTUnwrap(vm.confirmation)
        XCTAssertEqual(c.title, "Renommer la page de connaissance « TODO » ?")
        await c.perform()
        XCTAssertEqual(t.requests.filter { $0.method != "GET" }.map(\.path), ["\(bankPath)/pages/nodes/kp"])
    }

    func testAKnowledgePageChangesThroughItsNodeAndTheServerRegeneratesIt() async throws {
        let t = MockTransport()
        let vm = make(t)
        let m = try await openModel(t, vm, page: true)
        t.on("GET", "\(bankPath)/knowledge-base/tree", json: #"{"roots":[{"id":"kf-1","kind":"folder","name":"Projets","managed":false,"tags":[],"children":[{"id":"kp-9","kind":"page","name":"TODO","parent_id":"kf-1","mental_model_id":"mm2","managed":false,"tags":[],"children":[]}]}]}"#)
        t.on("PATCH", "\(bankPath)/knowledge-base/nodes/kp-9", json: #"{"id":"kp-9","kind":"page","name":"Échéances","parent_id":"kf-1","mental_model_id":"mm2","managed":false,"tags":[],"children":[]}"#)
        vm.requestUpdateMentalModel(m, name: "Échéances", sourceQuery: "Mes échéances datées ?")
        let c = try XCTUnwrap(vm.confirmation)
        XCTAssertEqual(c.title, "Modifier la question de « TODO » ?")
        XCTAssertEqual(c.message, "Nouveau nom : « Échéances »\n\nNouvelle question : Mes échéances datées ?\n\nLa page de connaissance est aussitôt régénérée par le LLM pour cette question (opération asynchrone).")
        await c.perform()
        let patch = try XCTUnwrap(t.requests.first { $0.method == "PATCH" })
        XCTAssertEqual(patch.path, "\(bankPath)/knowledge-base/nodes/kp-9", "le nœud de la page, trouvé dans un dossier")
        XCTAssertEqual(patch.bodyJSON, .object(["name": "Échéances", "source_query": "Mes échéances datées ?"]), "sans parent_id : la page ne bouge pas")
        XCTAssertFalse(t.requests.contains { $0.path.hasSuffix("/refresh") }, "le serveur régénère lui-même la page")
        XCTAssertFalse(t.requests.contains { $0.path.hasSuffix("/mental-models/mm2") && $0.method == "PATCH" })
        XCTAssertTrue(vm.refreshingIDs.contains("mm2"))
        XCTAssertEqual(vm.actionMessage, "Question de « Échéances » modifiée ; régénération mise en file : suivi dans « Configuration de la banque › Opérations ».")
    }

    func testAPageMissingFromTheTreeIsNotChanged() async throws {
        let t = MockTransport()
        let vm = make(t)
        let m = try await openModel(t, vm, page: true)
        t.on("GET", "\(bankPath)/knowledge-base/tree", json: #"{"roots":[]}"#)
        vm.requestUpdateMentalModel(m, name: "Échéances", sourceQuery: "Mes échéances ?")
        await vm.confirmation!.perform()
        XCTAssertFalse(t.requests.contains { $0.method != "GET" })
        XCTAssertEqual(vm.actionMessage, "Cette page n'apparaît plus dans la base de connaissance : rien n'a été modifié.")
    }

    func testNothingToSaveOrAnEmptyFieldAsksNothing() async throws {
        let t = MockTransport()
        let vm = make(t)
        let m = try await openModel(t, vm)
        vm.requestUpdateMentalModel(m, name: "TODO ", sourceQuery: " Mes échéances ?")
        XCTAssertNil(vm.confirmation)
        XCTAssertEqual(vm.actionMessage, "Aucune modification à enregistrer.")
        vm.requestUpdateMentalModel(m, name: " ", sourceQuery: "Autre ?")
        XCTAssertNil(vm.confirmation)
        XCTAssertEqual(vm.actionMessage, "Le nom ne peut pas être vide.")
        vm.requestUpdateMentalModel(m, name: "TODO", sourceQuery: "\n")
        XCTAssertNil(vm.confirmation)
        XCTAssertEqual(vm.actionMessage, "La question ne peut pas être vide.")
        XCTAssertFalse(t.requests.contains { $0.method != "GET" })
    }

    func testPauseRefusesANewQuestionButNotARename() async throws {
        let t = MockTransport()
        let vm = make(t)
        let m = try await openModel(t, vm)
        vm.pauseGate = { _ in "Banque en pause." }
        vm.requestUpdateMentalModel(m, name: "TODO", sourceQuery: "Autre question ?")
        XCTAssertNil(vm.confirmation, "une régénération ne part pas pendant une pause")
        XCTAssertEqual(vm.actionMessage, "Banque en pause.")
        vm.requestUpdateMentalModel(m, name: "Échéances", sourceQuery: "Mes échéances ?")
        XCTAssertEqual(vm.confirmation?.confirmTitle, "Enregistrer", "renommer n'appelle pas le LLM")
    }

    func testARegenerationThatCannotStartAfterSavingIsNamed() async throws {
        let t = MockTransport()
        let vm = make(t)
        let m = try await openModel(t, vm)
        t.on("PATCH", "\(bankPath)/mental-models/mm1", json: #"{"id":"mm1","bank_id":"b","name":"TODO","source_query":"Autre ?","tags":[]}"#)
        t.on("POST", "\(bankPath)/mental-models/mm1/refresh", json: #"{"detail":"boom"}"#, status: 500)
        vm.requestUpdateMentalModel(m, name: "TODO", sourceQuery: "Autre ?")
        await vm.confirmation!.perform()
        let message = try XCTUnwrap(vm.actionMessage)
        XCTAssertTrue(message.hasPrefix("Question enregistrée, mais la régénération n'a pas pu partir : "), message)
        XCTAssertTrue(message.hasSuffix(" Utilisez « Régénérer »."), message)
        XCTAssertFalse(vm.refreshingIDs.contains("mm1"))
    }

    func testLoadsDirectivesAndMentalModels() async throws {
        let vm = make(MockTransport())
        await vm.reload()
        XCTAssertEqual(vm.directives.value?.count, 1)
        XCTAssertEqual(vm.mentalModels.value?.first?.name, "Synthèse")
        XCTAssertNotNil(vm.config.value)
    }

    func testOverrideParsing() async {
        XCTAssertEqual(BankAdminViewModel.parseJSONValue("true"), .bool(true))
        XCTAssertEqual(BankAdminViewModel.parseJSONValue("12"), .int(12))
        XCTAssertEqual(BankAdminViewModel.parseJSONValue("\"x\""), .string("x"))
        XCTAssertEqual(BankAdminViewModel.parseJSONValue("texte libre"), .string("texte libre"))
        XCTAssertNil(BankAdminViewModel.parseJSONValue("  "))
        let vm = make(MockTransport())
        XCTAssertFalse(vm.requestSetOverride(key: " ", rawJSON: "1"))
        XCTAssertTrue(vm.requestSetOverride(key: "recall_max_tokens", rawJSON: "8000"))
        XCTAssertNotNil(vm.confirmation)
    }

    func testRefusedOverrideExplains() async {
        let t = MockTransport()
        let vm = make(t)
        t.on("PATCH", "\(bankPath)/config", json: #"{"detail":"llm_model is not configurable per bank"}"#, status: 400)
        vm.requestSetOverride(key: "llm_model", rawJSON: "\"x\"")
        await vm.confirmation!.perform()
        XCTAssertTrue(vm.actionMessage!.hasPrefix("Refusé par le serveur"))
    }

    func testExportArchiveWaitsAndDownloads() async throws {
        let t = MockTransport()
        let vm = make(t)
        t.on("POST", "\(bankPath)/transfer/export", json: #"{"operation_id":"exp1","status":"pending"}"#)
        let calls = Counter()
        t.on("GET", "\(bankPath)/operations/exp1") { _ in
            calls.increment() < 2
                ? .json(#"{"operation_id":"exp1","status":"processing","progress":{"stage":"documents","at":"x"}}"#)
                : .json(#"{"operation_id":"exp1","status":"completed","result_metadata":{"download_url":"/v1/default/files/download/banks%2Fb%2Fx.zip","filename":"b.zip","byte_size":4}}"#)
        }
        t.on("GET", "/v1/default/files/download/banks/b/x.zip") { _ in .bytes(Data("PK\u{3}\u{4}".utf8), contentType: "application/zip") }
        await vm.exportArchiveForTests()
        XCTAssertEqual(vm.exported?.filename, "b.zip")
        XCTAssertEqual(vm.exported?.data.count, 4)
        XCTAssertNil(vm.longTask)
        XCTAssertEqual(t.requests.first { $0.path.hasSuffix("/transfer/export") }?.queryValue("include_history"), "false")
    }

    func testFailedExportIsReported() async {
        let t = MockTransport()
        let vm = make(t)
        t.on("POST", "\(bankPath)/transfer/export", json: #"{"operation_id":"exp1","status":"pending"}"#)
        t.on("GET", "\(bankPath)/operations/exp1", json: #"{"operation_id":"exp1","status":"failed","error_message":"disque plein"}"#)
        await vm.exportArchiveForTests()
        XCTAssertTrue(vm.actionMessage!.contains("disque plein"))
        XCTAssertNil(vm.exported)
    }

    func testFailedExportNeverReturnsThePreviousFile() async {
        let t = MockTransport()
        let vm = make(t)
        t.on("POST", "\(bankPath)/transfer/export", json: #"{"operation_id":"exp1","status":"pending"}"#)
        t.on("GET", "\(bankPath)/operations/exp1", json: #"{"operation_id":"exp1","status":"completed","result_metadata":{"download_url":"/v1/default/files/download/banks%2Fb%2Fx.zip","filename":"b.zip","byte_size":4}}"#)
        t.on("GET", "/v1/default/files/download/banks/b/x.zip") { _ in .bytes(Data("PK\u{3}\u{4}".utf8), contentType: "application/zip") }
        await vm.exportArchiveForTests()
        XCTAssertEqual(vm.exported?.filename, "b.zip")
        t.on("GET", "\(bankPath)/export", json: #"{"detail":"boom"}"#, status: 500)
        await vm.exportTemplate()
        XCTAssertNil(vm.exported, "l'archive précédente ne doit pas passer pour la structure demandée")
        XCTAssertTrue(vm.actionMessage!.hasPrefix("Échec de l'export"))
    }

    func testCloneAndDangerZoneNeedTypedBankID() async throws {
        let t = MockTransport()
        let vm = make(t)
        var refreshed = 0
        vm.onBanksChanged = { refreshed += 1 }
        t.on("POST", "\(bankPath)/clone", json: #"{"operation_id":"cl1"}"#)
        t.on("GET", "\(bankPath)/operations/cl1", json: #"{"operation_id":"cl1","status":"completed"}"#)
        vm.requestClone(targetBankID: testBank)
        XCTAssertNil(vm.confirmation, "même banque refusée")
        vm.requestClone(targetBankID: "copie", includeConfig: true)
        XCTAssertTrue(vm.confirmation!.message.contains("webhooks"))
        await vm.confirmation!.perform()
        XCTAssertEqual(t.requests.first { $0.path.hasSuffix("/clone") }?.queryValue("target_bank_id"), "copie")
        XCTAssertEqual(refreshed, 1)

        t.on("DELETE", "\(bankPath)", json: #"{"success":true}"#)
        var appMessages: [String] = []
        vm.onAppMessage = { appMessages.append($0) }
        vm.requestDeleteBank()
        XCTAssertEqual(vm.confirmation?.requiredText, testBank)
        XCTAssertFalse(vm.confirmation!.isSatisfied(by: "codex"))
        await vm.confirmation!.perform()
        XCTAssertEqual(refreshed, 2)
        XCTAssertEqual(appMessages, ["Banque supprimée."], "le message survit à la session de la banque supprimée")
        XCTAssertNotEqual(vm.actionMessage, "Banque supprimée.", "pas de doublon dans la session remplacée")
        t.on("DELETE", "\(bankPath)/memories", json: #"{"success":true,"deleted_count":4}"#)
        vm.requestDeleteMemories(type: "observation")
        XCTAssertEqual(vm.confirmation?.requiredText, testBank)
        await vm.confirmation!.perform()
        XCTAssertEqual(vm.actionMessage, "4 faits effacés.")
        XCTAssertEqual(refreshed, 3, "le nombre de faits de la banque est relu")
        vm.requestClearObservations()
        XCTAssertEqual(vm.confirmation?.requiredText, testBank)
    }

    func testTemplateDryRunThenApply() async throws {
        let t = MockTransport()
        let vm = make(t)
        t.on("POST", "\(bankPath)/import") { r in
            r.queryValue("dry_run") == "true"
                ? .json(#"{"bank_id":"b","config_applied":true,"directives_created":["Style"],"dry_run":true}"#)
                : .json(#"{"bank_id":"b","config_applied":true,"directives_created":["Style"],"dry_run":false}"#)
        }
        await vm.validateTemplate(Data(#"{"version":"1","directives":[{"name":"Style","content":"x"}]}"#.utf8))
        XCTAssertEqual(vm.templateDryRun?.directivesCreated, ["Style"])
        XCTAssertTrue(t.requests.allSatisfy { $0.queryValue("dry_run") != "false" })
        vm.requestApplyTemplate()
        XCTAssertTrue(vm.confirmation!.message.contains("1 directive créée"), vm.confirmation!.message)
        await vm.confirmation!.perform()
        XCTAssertEqual(vm.actionMessage, "Gabarit appliqué.")
        await vm.validateTemplate(Data("pas du json".utf8))
        XCTAssertTrue(vm.actionMessage!.contains("invalide"))
    }
}

@MainActor
final class CreateBankTests: XCTestCase {
    func testCreateBankChecksExistenceThenPutsAndSelects() async throws {
        let t = MockTransport()
        t.installStandardRoutes()
        t.on("PUT", "/v1/default/banks/nouvelle", json: #"{"bank_id":"nouvelle","name":"N","disposition":{"skepticism":3,"literalism":3,"empathy":3},"mission":""}"#)
        t.on("PATCH", "/v1/default/banks/nouvelle/config", json: #"{"bank_id":"nouvelle","config":{},"overrides":{}}"#)
        let app = AppModel(settings: InMemorySettingsStore(), transport: t, runner: FakeRunner())
        await app.connect()
        XCTAssertNotNil(app.validateNewBankID(testBank))
        XCTAssertNotNil(app.validateNewBankID("a b"))
        XCTAssertNil(app.validateNewBankID("nouvelle"))
        app.requestCreateBank(id: "nouvelle", name: "N", mission: "Mémoire des sessions Codex")
        XCTAssertTrue(t.requests.allSatisfy { $0.method == "GET" })
        await app.confirmation!.perform()
        XCTAssertNotNil(t.requests.first { $0.method == "PUT" })
        let patch = try XCTUnwrap(t.requests.first { $0.method == "PATCH" }?.bodyJSON)
        XCTAssertEqual(patch["updates"]?["reflect_mission"], "Mémoire des sessions Codex")
        // La liste fixture ne contient pas « nouvelle » : la sélection retombe sur la première banque.
        XCTAssertNotNil(app.selectedBankID)
    }

    func testServerSettingsAreGlobal() async {
        let app = AppModel(settings: InMemorySettingsStore(), transport: MockTransport(), runner: FakeRunner())
        XCTAssertEqual(app.serverSettings.scriptPath, ServerSettingsViewModel.defaultScriptPath)
    }
}

final class Counter: @unchecked Sendable {
    private let lock = NSLock()
    private var n = 0
    func increment() -> Int {
        lock.lock()
        defer { lock.unlock() }
        n += 1
        return n - 1
    }
}
