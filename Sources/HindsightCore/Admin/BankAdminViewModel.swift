import Foundation
import HindsightAPI
import Observation

/// Administration d'une banque (missions et disposition : voir `MemoryDesignViewModel`) : overrides de configuration,
/// directives, modèles mentaux, export / clone / import, zone dangereuse.
/// Toute écriture passe par une `ConfirmationRequest`.
@MainActor
@Observable
public final class BankAdminViewModel {
    /// Fichier produit pour l'utilisateur (archive ZIP ou modèle JSON) ; l'UI propose de l'enregistrer.
    public struct ExportedFile: Identifiable, Sendable {
        public let id = UUID()
        public let filename: String
        public let data: Data
    }

    public let bank: String
    @ObservationIgnored private let client: HindsightClient
    /// Prévenu quand la liste des banques change (création, clone, suppression) ou que leur nombre de faits change.
    @ObservationIgnored public var onBanksChanged: (@MainActor () async -> Void)?
    /// Message qui doit survivre à cette session : après la suppression de la banque, la session est remplacée
    /// et son `actionMessage` ne serait plus jamais affiché.
    @ObservationIgnored public var onAppMessage: (@MainActor (String) -> Void)?

    public private(set) var config: LoadState<BankConfigResponse> = .idle
    public private(set) var directives: LoadState<[DirectiveResponse]> = .idle
    public private(set) var mentalModels: LoadState<[MentalModelResponse]> = .idle
    /// Modèle mental affiché, contenu compris (la liste du serveur ne transmet pas le contenu).
    public private(set) var mentalModelDetail: LoadState<MentalModelResponse> = .idle

    /// Progression d'une opération longue (export, clone, import).
    public private(set) var longTask: String?
    public var exported: ExportedFile?
    public private(set) var templateDryRun: BankTemplateImportResponse?
    @ObservationIgnored private var pendingTemplate: BankTemplateManifest?

    /// Estimation de coût d'une action (fournie par la session ; absente dans certains tests).
    @ObservationIgnored public var estimate: (@MainActor (EstimateKind) -> CostEstimate?)?
    /// Refus pendant une pause de la banque (génération de modèles mentaux).
    @ObservationIgnored public var pauseGate: PauseGate?
    /// Prévenu après une modification de la configuration de la banque (le tableau de bord se recalcule).
    @ObservationIgnored public var onConfigChanged: (@MainActor () async -> Void)?
    public var confirmation: ConfirmationRequest?
    public var actionMessage: String?

    public init(client: HindsightClient, bank: String) {
        self.client = client
        self.bank = bank
    }

    public func loadIfNeeded() async {
        if config.value == nil, !config.isLoading { await reload() }
    }

    public func reload(withTotals: Bool = false) async {
        async let general: Void = reloadGeneral(withTotals: withTotals)
        async let pages: Void = reloadPages()
        _ = await (general, pages)
    }

    public func reloadGeneral(withTotals: Bool = true) async {
        async let c: Void = loadConfig()
        async let d: Void = loadDirectives()
        async let t: Void = withTotals ? loadTotals() : ()
        _ = await (c, d, t)
    }

    /// Le suivi automatique des pages ne nécessite ni la configuration ni les directives.
    public func reloadPages() async {
        async let m: Void = loadMentalModels()
        async let r: Void = loadRefreshing()
        _ = await (m, r)
    }

    /// Faux quand le serveur refuse les réglages par banque (`bank_config_api`) : rien n'est proposé à l'écriture.
    public var configWritable = true
    public var pagesAPI = false
    /// Faits (observations comprises) et observations de la banque, pour ne pas proposer d'effacer ce qui n'existe pas.
    public private(set) var factTotal: Int?
    public private(set) var observationTotal: Int?

    func loadTotals() async {
        async let all = try? client.listMemories(bank, MemoryListQuery(limit: 1)).total
        async let observations = try? client.listMemories(bank, MemoryListQuery(type: "observation", limit: 1)).total
        factTotal = await all
        observationTotal = await observations
    }

    /// Connaissances dont une régénération attend ou tourne (opérations `refresh_mental_model`).
    public private(set) var refreshingIDs: Set<String> = []
    public private(set) var refreshSubmissionErrors: [String: String] = [:]
    private var submittingRefreshes = false
    public internal(set) var knowledgeBatch = KnowledgeRefreshBatch()

    func loadRefreshing() async {
        if let active = try? await activeRefreshIDs(requireAllIDs: false) {
            refreshingIDs = active
            for id in active { refreshSubmissionErrors[id] = nil }
        }
    }

    private func activeRefreshIDs(requireAllIDs: Bool = true) async throws -> Set<String> {
        var ids = Set<String>()
        for status in ["pending", "processing"] {
            var offset = 0
            while true {
                let page = try await client.listOperations(bank, status: status, type: "refresh_mental_model", limit: 100, offset: offset)
                for operation in page.operations where operation.taskType == "refresh_mental_model" && operation.status == status {
                    guard let id = operation.mentalModelId else {
                        if !requireAllIDs { continue }
                        throw HindsightError.refused("Le serveur ne précise pas quelles connaissances sont en cours de régénération.")
                    }
                    ids.insert(id)
                }
                offset += page.operations.count
                if offset >= page.total { break }
                guard !page.operations.isEmpty else {
                    throw HindsightError.refused("La file des régénérations a changé. Réessayez.")
                }
            }
        }
        return ids
    }

    func loadConfig() async {
        config = .loading
        do {
            let r = try await client.bankConfig(bank)
            config = .loaded(r)
        } catch is CancellationError {
        } catch {
            config = .failed(error.userMessage)
        }
    }

    func loadDirectives() async {
        directives = .loading
        do { directives = .loaded(try await client.listDirectives(bank).items) } catch is CancellationError {} catch {
            directives = .failed(error.userMessage)
        }
    }

    /// Toutes les connaissances, page après page : le compteur et le filtre de la page portent sur la banque entière.
    func loadMentalModels() async {
        mentalModels = .loading
        do {
            mentalModels = .loaded(try await allMentalModels())
        } catch is CancellationError {} catch {
            mentalModels = .failed(error.userMessage)
        }
    }

    private func allMentalModels() async throws -> [MentalModelResponse] {
        var all: [MentalModelResponse] = []
        var seen = Set<String>()
        var offset = 0
        while true {
            let page = try await client.listMentalModels(bank, limit: 100, offset: offset)
            let previousCount = all.count
            all += page.items.filter { seen.insert($0.id).inserted }
            offset += page.items.count
            if all.count >= page.total { return all }
            guard all.count > previousCount, offset < page.total else {
                throw HindsightError.refused("La liste des connaissances a changé. Actualisez la vue.")
            }
        }
    }

    // MARK: Configuration

    /// Pose un override arbitraire ; `rawJSON` est la valeur JSON (`true`, `5`, `"texte"`…). Retourne false si invalide.
    @discardableResult
    public func requestSetOverride(key: String, rawJSON: String) -> Bool {
        let k = key.trimmingCharacters(in: .whitespaces)
        guard !k.isEmpty, let value = Self.parseJSONValue(rawJSON) else { return false }
        guard configWritable else {
            actionMessage = ServerCapabilities.bankConfigDisabledMessage
            return true
        }
        confirmation = ConfirmationRequest(
            title: "Modifier « \(k) » pour cette banque ?",
            message: "Nouvelle valeur : \(value.prettyString())\nLe serveur refuse les réglages non surchargeables (ex. modèles LLM : voir « Modèles »).",
            confirmTitle: "Appliquer", severity: .normal
        ) { [weak self] in await self?.patch([k: value], success: "« \(k) » mis à jour.") }
        return true
    }

    static func parseJSONValue(_ raw: String) -> JSONValue? {
        let t = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !t.isEmpty else { return nil }
        if let v = try? JSONDecoder().decode(JSONValue.self, from: Data(t.utf8)) { return v }
        return .string(t)  // texte nu accepté comme chaîne
    }

    private func patch(_ u: [String: JSONValue], success: String) async {
        do {
            _ = try await client.updateBankConfig(bank, updates: u)
            actionMessage = success
            await loadConfig()
            await onConfigChanged?()
        } catch {
            actionMessage = "Refusé par le serveur : \(error.userMessage)"
        }
    }

    // MARK: Directives

    /// `onCreated` : appelé après création réussie (l'interface vide alors son formulaire, pas avant).
    public func requestCreateDirective(name: String, content: String, priority: Int = 0, onCreated: @escaping @MainActor @Sendable () -> Void = {}) {
        let n = name.trimmingCharacters(in: .whitespaces), c = content.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !n.isEmpty, !c.isEmpty else { return }
        confirmation = ConfirmationRequest(
            title: "Créer la directive « \(n) » ?", message: c, confirmTitle: "Créer", severity: .normal
        ) { [weak self] in
            guard let self else { return }
            do {
                _ = try await self.client.createDirective(self.bank, CreateDirectiveRequest(name: n, content: c, priority: priority))
                self.actionMessage = "Directive créée."
                onCreated()
                await self.loadDirectives()
            } catch { self.actionMessage = "Échec : \(error.userMessage)" }
        }
    }

    public func requestUpdateDirective(
        _ d: DirectiveResponse, name: String? = nil, content: String? = nil, priority: Int? = nil, isActive: Bool? = nil
    ) {
        let newName = name?.trimmingCharacters(in: .whitespaces), newContent = content?.trimmingCharacters(in: .whitespacesAndNewlines)
        var changes: [String] = []
        if let newName, newName != d.name { changes.append("Nom : \(newName)") }
        if let newContent, newContent != d.content { changes.append("Contenu : \(newContent)") }
        if let priority, priority != d.priority { changes.append("Priorité : \(priority)") }
        if let isActive { changes.append(isActive ? "Elle sera réactivée." : "Elle sera désactivée (conservée).") }
        guard !changes.isEmpty else { return }
        confirmation = ConfirmationRequest(
            title: "Modifier la directive « \(d.name) » ?", message: changes.joined(separator: "\n"), confirmTitle: "Appliquer", severity: .normal
        ) { [weak self] in
            guard let self else { return }
            do {
                _ = try await self.client.updateDirective(
                    self.bank, id: d.id,
                    UpdateDirectiveRequest(
                        name: newName == d.name ? nil : newName, content: newContent == d.content ? nil : newContent,
                        priority: priority == d.priority ? nil : priority, isActive: isActive))
                self.actionMessage = "Directive mise à jour."
                await self.loadDirectives()
            } catch { self.actionMessage = "Échec : \(error.userMessage)" }
        }
    }

    public func requestDeleteDirective(_ d: DirectiveResponse) {
        confirmation = ConfirmationRequest(
            title: "Supprimer la directive « \(d.name) » ?", message: d.content, confirmTitle: "Supprimer"
        ) { [weak self] in
            guard let self else { return }
            do {
                _ = try await self.client.deleteDirective(self.bank, id: d.id)
                self.actionMessage = "Directive supprimée."
                await self.loadDirectives()
            } catch { self.actionMessage = "Échec : \(error.userMessage)" }
        }
    }

    // MARK: Modèles mentaux

    /// Une page ou un modèle mental autonome, généré à partir de `sourceQuery`.
    public func requestCreateMentalModel(name: String, sourceQuery: String, tags: [String] = [], page: Bool = false, onCreated: @escaping @MainActor @Sendable () -> Void = {}) {
        guard !page || pagesAPI else { return }
        let n = name.trimmingCharacters(in: .whitespacesAndNewlines), q = sourceQuery.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !n.isEmpty, !q.isEmpty else { return }
        if let reason = pauseGate?(bank) {
            actionMessage = reason
            return
        }
        confirmation = ConfirmationRequest(
            title: page ? "Créer la page « \(n) » ?" : "Créer le modèle mental « \(n) » ?",
            message: "Question source : \(q)\n\nSon contenu est généré par le LLM (opération asynchrone)."
                + (estimate?(.mentalModelRefresh).map { "\n\n" + $0.summary } ?? ""),
            confirmTitle: "Créer", severity: .normal
        ) { [weak self] in
            guard let self else { return }
            if let reason = self.pauseGate?(self.bank) {
                self.actionMessage = reason
                return
            }
            do {
                if page {
                    let result = try await self.client.createPage(self.bank, CreatePageRequest(name: n, sourceQuery: q, tags: tags.isEmpty ? nil : tags))
                    if result.operationId != nil { self.refreshingIDs.insert(result.mentalModelId) }
                    self.actionMessage = "Page créée. Suivi dans « Configuration de la banque › Opérations »."
                } else {
                    let result = try await self.client.createMentalModel(self.bank, CreateMentalModelRequest(name: n, sourceQuery: q, tags: tags))
                    if let id = result.mentalModelId { self.refreshingIDs.insert(id) }
                    self.actionMessage = "Modèle mental créé ; sa génération est en file : suivi dans « Configuration de la banque › Opérations »."
                }
                onCreated()
                await self.loadMentalModels()
            } catch { self.actionMessage = "Échec : \(error.userMessage)" }
        }
    }

    public func requestRefreshAllMentalModels() async {
        guard !submittingRefreshes, !knowledgeBatch.isRunning else { return }
        if let reason = pauseGate?(bank) { actionMessage = reason; return }
        submittingRefreshes = true
        defer { submittingRefreshes = false }
        do {
            if (try? await client.isConsultationOnly()) == true {
                actionMessage = "Le serveur est en mode consultation. La régénération est désactivée."
                return
            }
            let models = try await allMentalModels()
            let active = try await activeRefreshIDs()
            mentalModels = .loaded(models)
            refreshingIDs = active
            let ids = models.map(\.id).filter { !active.contains($0) }
            guard !ids.isEmpty else {
                actionMessage = "Aucune connaissance supplémentaire à régénérer."
                return
            }
            let cost = estimate?(.mentalModelRefresh(count: ids.count))
            confirmation = ConfirmationRequest(
                title: "Tout régénérer dans « \(bank) » ?",
                message: "Le modèle traitera \(Format.count(ids.count, "connaissance")) sur \(Format.number(models.count)), y compris celles masquées par le filtre. Les régénérations déjà en file ou en cours seront ignorées. L’app attendra la fin de chaque traitement avant d’envoyer le suivant. Gardez-la ouverte jusqu’à la fin du lot."
                    + (cost.map { "\n\n" + $0.summary } ?? ""),
                confirmTitle: "Tout régénérer", severity: .normal
            ) { [weak self] in
                await self?.submitRefreshes(ids, names: Dictionary(uniqueKeysWithValues: models.map { ($0.id, $0.name) }))
            }
        } catch { actionMessage = "Échec : \(error.userMessage)" }
    }

    private func submitRefreshes(_ ids: [String], names: [String: String]) async {
        guard !submittingRefreshes, !knowledgeBatch.isRunning else { return }
        if let reason = pauseGate?(bank) { actionMessage = reason; return }
        submittingRefreshes = true
        defer { submittingRefreshes = false }
        do {
            let active = try await activeRefreshIDs()
            try Task.checkCancellation()
            refreshingIDs = active
            refreshSubmissionErrors = [:]
            knowledgeBatch.start(bank: bank, ids: ids, names: names, client: client, active: active,
                pause: { self.pauseGate?(self.bank) },
                readActive: { try await self.activeRefreshIDs() },
                rejected: { id, message in self.refreshSubmissionErrors[id] = message })
        } catch { actionMessage = "Échec : \(error.userMessage)" }
    }

    public func requestRefreshMentalModel(_ m: MentalModelResponse) {
        if let reason = pauseGate?(bank) {
            actionMessage = reason
            return
        }
        guard !refreshingIDs.contains(m.id), !knowledgeBatch.contains(bank: bank, id: m.id) else {
            actionMessage = "Une régénération de « \(m.name) » est déjà en cours ou en file."
            return
        }
        confirmation = ConfirmationRequest(
            title: "Régénérer « \(m.name) » ?",
            message: (m.belongsToPage
                ? "La page de connaissance est régénérée par le LLM (opération asynchrone)."
                : "Le modèle mental est régénéré par le LLM (opération asynchrone).")
                + (estimate?(.mentalModelRefresh).map { "\n\n" + $0.summary } ?? ""),
            confirmTitle: "Régénérer", severity: .normal
        ) { [weak self] in
            guard let self else { return }
            if let reason = self.pauseGate?(self.bank) {
                self.actionMessage = reason
                return
            }
            do {
                _ = try await self.client.refreshMentalModel(self.bank, id: m.id)
                self.refreshingIDs.insert(m.id)
                self.refreshSubmissionErrors[m.id] = nil
                self.actionMessage = "Régénération de « \(m.name) » mise en file : suivi dans « Configuration de la banque › Opérations »."
            } catch { self.actionMessage = "Échec : \(error.userMessage)" }
        }
    }

    /// Modifie le nom ou la question d'une connaissance, depuis sa page.
    ///
    /// Une nouvelle question rend le contenu caduc : elle part avec sa régénération, sous une seule confirmation
    /// qui en annonce le coût. Le nom seul ne touche pas au contenu. Une page de connaissance se modifie par son
    /// nœud de la base de connaissance : le nom de la page et le modèle qui la porte changent ensemble, et le
    /// serveur la régénère lui-même quand la question change. Un modèle mental se modifie directement, puis sa
    /// régénération est demandée. Une régénération déjà en file lira la nouvelle question ; une régénération en
    /// cours est suivie d'une autre (le serveur les enchaîne). `m` est le modèle complet, question comprise.
    public func requestUpdateMentalModel(_ m: MentalModelResponse, name: String, sourceQuery: String) {
        let n = name.trimmingCharacters(in: .whitespacesAndNewlines)
        let q = sourceQuery.trimmingCharacters(in: .whitespacesAndNewlines)
        let current = (m.sourceQuery ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        guard !n.isEmpty else { actionMessage = "Le nom ne peut pas être vide."; return }
        guard !q.isEmpty || current.isEmpty else { actionMessage = "La question ne peut pas être vide."; return }
        let rename = n != m.name, requery = q != current
        guard rename || requery else { actionMessage = "Aucune modification à enregistrer."; return }
        if requery, let reason = pauseGate?(bank) {
            actionMessage = reason
            return
        }
        let page = m.belongsToPage
        var lines: [String] = []
        if rename { lines.append("Nouveau nom : « \(n) »") }
        if requery { lines.append("Nouvelle question : \(q)") }
        lines.append(requery
            ? (page ? "La page de connaissance est aussitôt régénérée" : "Le modèle mental est aussitôt régénéré")
                + " par le LLM pour cette question (opération asynchrone)."
                + (estimate?(.mentalModelRefresh).map { "\n\n" + $0.summary } ?? "")
            : "Son contenu ne change pas.")
        confirmation = ConfirmationRequest(
            title: requery
                ? "Modifier la question de « \(m.name) » ?"
                : page ? "Renommer la page de connaissance « \(m.name) » ?" : "Renommer le modèle mental « \(m.name) » ?",
            message: lines.joined(separator: "\n\n"),
            confirmTitle: requery ? "Enregistrer et régénérer" : "Enregistrer", severity: .normal
        ) { [weak self] in
            guard let self else { return }
            if requery, let reason = self.pauseGate?(self.bank) {
                self.actionMessage = reason
                return
            }
            let newName = rename ? n : nil, newQuery = requery ? q : nil
            do {
                if page {
                    guard let node = try await self.knowledgeNodeID(of: m.id) else {
                        self.actionMessage = "Cette page n'apparaît plus dans la base de connaissance : rien n'a été modifié."
                        return
                    }
                    _ = try await self.client.updateKnowledgeNode(
                        self.bank, id: node, UpdateNodeRequest(name: newName, sourceQuery: newQuery), pagesAPI: self.pagesAPI)
                } else {
                    _ = try await self.client.updateMentalModel(
                        self.bank, id: m.id, UpdateMentalModelRequest(name: newName, sourceQuery: newQuery))
                    if requery {
                        do { _ = try await self.client.refreshMentalModel(self.bank, id: m.id) } catch {
                            self.actionMessage = "Question enregistrée, mais la régénération n'a pas pu partir : \(error.userMessage) Utilisez « Régénérer »."
                            await self.reloadEdited(m.id)
                            return
                        }
                    }
                }
                if requery { self.refreshingIDs.insert(m.id) }
                self.actionMessage = requery
                    ? "Question de « \(n) » modifiée ; régénération mise en file : suivi dans « Configuration de la banque › Opérations »."
                    : page ? "Page de connaissance renommée." : "Modèle mental renommé."
                await self.reloadEdited(m.id)
            } catch { self.actionMessage = "Échec : \(error.userMessage)" }
        }
    }

    /// Nœud de la base de connaissance qui porte ce modèle (une page), cherché dans toute l'arborescence. Sans
    /// l'état « à régénérer » (`detail=basic`, 1.3.1), que le serveur calcule en relisant les faits de chaque page.
    private func knowledgeNodeID(of modelID: String) async throws -> String? {
        func find(_ nodes: [PageNode]) -> String? {
            for node in nodes {
                if node.mentalModelId == modelID { return node.id }
                if let id = find(node.children) { return id }
            }
            return nil
        }
        return find(try await client.knowledgeTree(bank, detail: "basic", pagesAPI: pagesAPI).roots)
    }

    /// Après une modification : la liste relue et, si elle est ouverte, la page aussi.
    private func reloadEdited(_ id: String) async {
        await loadMentalModels()
        if mentalModelDetail.value?.id == id { await loadMentalModel(id) }
    }

    /// Charge un modèle mental complet (contenu, question source, déclenchement). Lecture seule, sans appel LLM.
    public func loadMentalModel(_ id: String) async {
        if mentalModelDetail.value?.id != id { mentalModelDetail = .loading }
        do { mentalModelDetail = .loaded(try await client.mentalModel(bank, id: id)) } catch is CancellationError {} catch {
            mentalModelDetail = .failed(error.userMessage)
        }
    }

    /// Quand le modèle mental se rafraîchit tout seul, en clair.
    public static func refreshPolicy(_ t: MentalModelTriggerOutput?) -> String {
        guard let t else { return "À la main seulement" }
        var parts: [String] = []
        if t.refreshAfterConsolidation { parts.append("après chaque consolidation") }
        if let cron = t.refreshCron, !cron.isEmpty { parts.append("selon l'horaire « \(cron) »") }
        guard !parts.isEmpty else { return "À la main seulement" }
        return "Automatique : " + parts.joined(separator: " et ")
    }

    public func requestDeleteMentalModel(_ m: MentalModelResponse) {
        // Le serveur distingue les pages de connaissance des modèles mentaux autonomes : chacun garde son nom.
        let page = m.belongsToPage
        confirmation = ConfirmationRequest(
            title: page ? "Supprimer la page de connaissance « \(m.name) » ?" : "Supprimer le modèle mental « \(m.name) » ?",
            message: "Son contenu et son historique sont supprimés.",
            confirmTitle: "Supprimer"
        ) { [weak self] in
            guard let self else { return }
            do {
                _ = try await self.client.deleteMentalModel(self.bank, id: m.id)
                self.actionMessage = page ? "Page de connaissance supprimée." : "Modèle mental supprimé."
                if self.mentalModelDetail.value?.id == m.id { self.mentalModelDetail = .idle }
                await self.loadMentalModels()
            } catch { self.actionMessage = "Échec : \(error.userMessage)" }
        }
    }

    // MARK: Export / clone / import

    /// Export complet (archive ZIP asynchrone) : attend l'opération puis télécharge l'archive.
    /// Intervalle de sondage des opérations (raccourci dans les tests).
    @ObservationIgnored var pollInterval: Duration = .seconds(2)

    func exportArchiveForTests() async {
        pollInterval = .milliseconds(10)
        await exportArchive()
    }

    public func exportArchive(includeData: Bool = true, includeConfig: Bool = true, includeHistory: Bool = false) async {
        // Un export qui échoue ne doit jamais rendre le fichier d'un export précédent (peut-être de l'autre sorte).
        exported = nil
        longTask = "Export en cours…"
        defer { longTask = nil }
        do {
            let sub = try await client.exportBank(
                bank, includeData: includeData, includeBankConfig: includeConfig, includeHistory: includeHistory)
            let done = try await OperationWaiter.wait(client: client, bank: bank, operationID: sub.operationId, interval: pollInterval) { [weak self] s in
                self?.longTask = "Export : \(s.progress?.stage ?? s.status)…"
            }
            let target = OperationWaiter.downloadTarget(done)
            longTask = "Téléchargement de l'archive…"
            let data: Data
            if let url = target.url { data = try await client.downloadFile(url: url) } else if let key = target.key {
                data = try await client.downloadFile(key: key)
            } else {
                throw HindsightError.refused("L'export est terminé mais le serveur n'indique pas où télécharger l'archive.")
            }
            exported = ExportedFile(filename: target.filename ?? "\(bank)-export.zip", data: data)
            actionMessage = "Archive prête (\(Format.bytes(data.count)))."
        } catch {
            actionMessage = "Échec de l'export : \(error.userMessage)"
        }
    }

    /// Modèle de banque (configuration, modèles mentaux, directives) en JSON.
    public func exportTemplate() async {
        exported = nil
        do {
            let m = try await client.exportTemplate(bank)
            let enc = JSONEncoder()
            enc.outputFormatting = [.prettyPrinted, .sortedKeys, .withoutEscapingSlashes]
            exported = ExportedFile(filename: "\(bank)-template.json", data: try enc.encode(m))
        } catch {
            actionMessage = "Échec de l'export : \(error.userMessage)"
        }
    }

    public func requestClone(targetBankID: String, includeData: Bool = true, includeConfig: Bool = true, includeHistory: Bool = false) {
        let target = targetBankID.trimmingCharacters(in: .whitespaces)
        guard !target.isEmpty else { return }
        guard target != bank else {
            actionMessage = "Le clone doit porter un nouvel identifiant."
            return
        }
        confirmation = ConfirmationRequest(
            title: "Cloner « \(bank) » vers « \(target) » ?",
            message: "Une nouvelle banque est créée (elle ne doit pas exister). Sans appel LLM : faits ré-indexés, entités résolues à nouveau."
                + (includeConfig ? " Attention : la configuration copiée inclut les webhooks de la banque source." : ""),
            confirmTitle: "Cloner", severity: .normal
        ) { [weak self] in
            guard let self else { return }
            self.longTask = "Clonage…"
            defer { self.longTask = nil }
            do {
                let sub = try await self.client.cloneBank(
                    self.bank, targetBankID: target, includeData: includeData, includeBankConfig: includeConfig,
                    includeHistory: includeHistory)
                _ = try await OperationWaiter.wait(client: self.client, bank: self.bank, operationID: sub.operationId, interval: pollInterval) { [weak self] s in
                    self?.longTask = "Clonage : \(s.progress?.stage ?? s.status)…"
                }
                self.actionMessage = "Banque « \(target) » créée."
                await self.onBanksChanged?()
            } catch { self.actionMessage = "Échec du clonage : \(error.userMessage)" }
        }
    }

    /// Import d'une archive ZIP. `restore` crée `target` (qui ne doit pas exister) ; `merge` ajoute à cette banque.
    public func requestImportArchive(data: Data, filename: String, merge: Bool, target: String?, conflict: String = "skip") {
        let t = target?.trimmingCharacters(in: .whitespaces)
        confirmation = ConfirmationRequest(
            title: merge ? "Importer l'archive dans « \(bank) » ?" : "Restaurer l'archive dans une nouvelle banque ?",
            message: merge
                ? "Les documents de l'archive sont ajoutés à la banque. Documents déjà présents : \(conflict == "replace" ? "REMPLACÉS" : conflict == "new-id" ? "importés sous un nouvel identifiant" : "ignorés")."
                : "La banque « \(t?.isEmpty == false ? t! : "(id de l'archive)") » sera créée ; elle ne doit pas exister.",
            confirmTitle: merge ? "Importer" : "Restaurer", severity: merge && conflict == "replace" ? .destructive : .normal
        ) { [weak self] in
            guard let self else { return }
            self.longTask = "Import…"
            defer { self.longTask = nil }
            do {
                let sub = try await self.client.importBankArchive(
                    self.bank, archive: data, filename: filename, mode: merge ? "merge" : "restore",
                    targetBankID: merge ? nil : (t?.isEmpty == false ? t : nil), documentConflict: conflict)
                _ = try await OperationWaiter.wait(client: self.client, bank: self.bank, operationID: sub.operationId, interval: pollInterval) { [weak self] s in
                    self?.longTask = "Import : \(s.progress?.stage ?? s.status)…"
                }
                self.actionMessage = "Import terminé."
                await self.onBanksChanged?()
            } catch { self.actionMessage = "Échec de l'import : \(error.userMessage)" }
        }
    }

    /// Valide un modèle JSON (dry run) ; l'application demande ensuite une confirmation.
    public func validateTemplate(_ data: Data) async {
        templateDryRun = nil
        pendingTemplate = nil
        do {
            let m = try JSONDecoder().decode(BankTemplateManifest.self, from: data)
            templateDryRun = try await client.importTemplate(bank, manifest: m, dryRun: true)
            pendingTemplate = m
        } catch let e as DecodingError {
            actionMessage = "Fichier de modèle invalide : \(HindsightClient.describe(e))"
        } catch {
            actionMessage = "Échec de la validation : \(error.userMessage)"
        }
    }

    public func requestApplyTemplate() {
        guard let m = pendingTemplate, let dry = templateDryRun else { return }
        let parts = [
            dry.configApplied ? "configuration" : nil,
            dry.mentalModelsCreated.isEmpty ? nil : Format.count(dry.mentalModelsCreated.count, "modèle mental créé", "modèles mentaux créés"),
            dry.mentalModelsUpdated.isEmpty ? nil : Format.count(dry.mentalModelsUpdated.count, "modèle mental mis à jour", "modèles mentaux mis à jour"),
            dry.directivesCreated.isEmpty ? nil : Format.count(dry.directivesCreated.count, "directive créée", "directives créées"),
            dry.directivesUpdated.isEmpty ? nil : Format.count(dry.directivesUpdated.count, "directive mise à jour", "directives mises à jour"),
        ].compactMap { $0 }
        confirmation = ConfirmationRequest(
            title: "Appliquer le gabarit à « \(bank) » ?", message: "Effet prévu : " + (parts.isEmpty ? "aucun changement" : parts.joined(separator: ", ")) + ".",
            confirmTitle: "Appliquer le gabarit", severity: .normal
        ) { [weak self] in
            guard let self else { return }
            do {
                _ = try await self.client.importTemplate(self.bank, manifest: m, dryRun: false)
                self.actionMessage = "Gabarit appliqué."
                self.templateDryRun = nil
                self.pendingTemplate = nil
                await self.reload()
            } catch { self.actionMessage = "Échec : \(error.userMessage)" }
        }
    }

    // MARK: Zone dangereuse (identifiant de banque à retaper)

    public func requestClearObservations() {
        if observationTotal == 0 {
            actionMessage = "Aucune observation à effacer."
            return
        }
        // Recréées seulement si la banque crée des observations (réglage lu avec la page).
        let recreated = config.value.map { ConsolidationStatus.createsObservations($0, serverObservations: nil) } ?? true
        confirmation = ConfirmationRequest(
            title: "Effacer toutes les observations de « \(bank) » ?",
            message: recreated
                ? "Les faits sont conservés ; les observations seront recréées par une nouvelle consolidation (appels LLM)."
                : "Les faits sont conservés. Cette banque ne crée pas d'observations : elles ne seront pas recréées tant que « Créer des observations » reste désactivé.",
            confirmTitle: "Effacer les observations", requiredText: bank
        ) { [weak self] in
            guard let self else { return }
            do {
                let r = try await self.client.clearObservations(self.bank)
                let n = r.deletedCount ?? 0
                self.actionMessage = n == 0 ? "Aucune observation à effacer." : Format.count(n, "observation effacée", "observations effacées") + "."
                // Le nombre de faits affiché pour la banque inclut les observations.
                await self.loadTotals()
                await self.onBanksChanged?()
            } catch { self.actionMessage = "Échec : \(error.userMessage)" }
        }
    }

    /// `type` : world, experience, observation, ou nil pour tous les faits.
    public func requestDeleteMemories(type: String?) {
        if type == nil, factTotal == 0 {
            actionMessage = "Aucun fait à effacer."
            return
        }
        confirmation = ConfirmationRequest(
            title: type.map { "Effacer tous les faits « \($0) » de « \(bank) » ?" } ?? "Effacer TOUS les faits de « \(bank) » ?",
            message: "Irréversible. Les documents restent, mais leurs faits disparaissent. Exportez la banque d'abord.",
            confirmTitle: "Effacer les faits", requiredText: bank
        ) { [weak self] in
            guard let self else { return }
            do {
                let r = try await self.client.deleteAllMemories(self.bank, type: type)
                let n = r.deletedCount ?? 0
                self.actionMessage = n == 0 ? "Aucun fait à effacer." : Format.count(n, "fait effacé", "faits effacés") + "."
                await self.loadTotals()
                await self.onBanksChanged?()
            } catch { self.actionMessage = "Échec : \(error.userMessage)" }
        }
    }

    public func requestDeleteBank() {
        confirmation = ConfirmationRequest(
            title: "Supprimer définitivement la banque « \(bank) » ?",
            message: "Faits, documents, entités, observations, configuration : tout est supprimé, sans retour possible. Exportez-la d'abord.",
            confirmTitle: "Supprimer la banque", requiredText: bank
        ) { [weak self] in
            guard let self else { return }
            do {
                _ = try await self.client.deleteBank(self.bank)
                if let onAppMessage = self.onAppMessage { onAppMessage("Banque supprimée.") } else { self.actionMessage = "Banque supprimée." }
                await self.onBanksChanged?()
            } catch { self.actionMessage = "Échec : \(error.userMessage)" }
        }
    }
}
