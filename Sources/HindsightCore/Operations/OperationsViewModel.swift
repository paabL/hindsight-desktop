import Foundation
import HindsightAPI
import Observation

/// Suivi des opérations asynchrones d'une banque : file d'attente, échecs, relance.
/// La consolidation (état, lancement, changements) a sa propre vue : `ConsolidationViewModel`.
@MainActor
@Observable
public final class OperationsViewModel {
    public enum StatusFilter: String, CaseIterable, Sendable, Identifiable {
        case all, pending, processing, failed, completed, cancelled
        public var id: String { rawValue }
        public var title: String { self == .all ? "Toutes" : OperationStatusKind(rawValue).title }
        var apiValue: String? { self == .all ? nil : rawValue }
    }

    public let bank: String
    @ObservationIgnored private let client: HindsightClient

    public private(set) var state: LoadState<Void> = .idle
    public private(set) var rows: [OperationRow] = []
    public private(set) var total = 0
    /// Live bank-wide totals. `/stats` caches its operation counts alongside expensive memory aggregates.
    public private(set) var operationCounts: [String: Int]?
    public private(set) var selectedDetail: LoadState<OperationStatusResponse> = .idle
    public private(set) var selectedID: String?
    public private(set) var isLoadingMore = false

    public var statusFilter: StatusFilter = .all { didSet { if oldValue != statusFilter { invalidateList() } } }
    public var typeFilter: String? { didSet { if oldValue != typeFilter { invalidateList() } } }
    /// Lots parents masqués par défaut : leurs opérations filles portent le travail, et « Relancer les échecs »
    /// ne relance qu'elles. Liste, compteurs et relance comptent ainsi les mêmes opérations.
    public var excludeParents = true { didSet { if oldValue != excludeParents { invalidateList() } } }
    public private(set) var isRefreshing = false
    @ObservationIgnored private var listRevision = UUID()
    @ObservationIgnored private var moreRevision: UUID?
    @ObservationIgnored private var detailRevision = UUID()
    @ObservationIgnored private var nextOffset = 0
    @ObservationIgnored private var exhausted = false

    private struct Query: Equatable, Sendable {
        let status: StatusFilter
        let type: String?
        let excludeParents: Bool
    }
    private var query: Query { Query(status: statusFilter, type: typeFilter, excludeParents: excludeParents) }
    private func invalidateList() {
        listRevision = UUID()
        moreRevision = nil
        rows = []; total = 0; nextOffset = 0; exhausted = false; operationCounts = nil
        isLoadingMore = false; isRefreshing = false; state = .idle
    }
    private func uniqueRows(_ values: [OperationResponse]) -> [OperationRow] {
        var seen = Set<String>()
        return values.filter { seen.insert($0.id).inserted }.map(OperationRow.init)
    }

    /// Dernier résultat d'action (« 3 opérations relancées »), à afficher puis effacer.
    public var actionMessage: String?
    /// Demande de confirmation en attente ; l'UI la présente puis appelle `perform()`.
    /// Estimation de coût d'une action (fournie par la session ; absente dans certains tests).
    @ObservationIgnored public var estimate: (@MainActor (EstimateKind) -> CostEstimate?)?
    /// Refus pendant une pause de la banque (relances et consolidations consomment du LLM).
    @ObservationIgnored public var pauseGate: PauseGate?
    /// Worker du serveur arrêté (par sa configuration) : rien ne serait « lancé maintenant ».
    @ObservationIgnored public var workerOff: @MainActor () -> Bool = { false }
    public var confirmation: ConfirmationRequest?
    public private(set) var isBusy = false
    public private(set) var activityMessage: String?
    public private(set) var consultationOnly = false

    @ObservationIgnored private var pollTask: Task<Void, Never>?

    /// Serveur 1.1.0 : une opération différée peut être lancée tout de suite (réglé par `BankSession`).
    public var serverIs110 = false

    public init(client: HindsightClient, bank: String) {
        self.client = client
        self.bank = bank
    }

    // MARK: Chargement

    public func loadIfNeeded() async {
        if rows.isEmpty, !state.isLoading { await reload() }
    }

    public func reload(silently: Bool = false) async {
        guard !Task.isCancelled else { return }
        let revision = UUID(), requested = query
        listRevision = revision
        moreRevision = nil; isLoadingMore = false; isRefreshing = true
        defer { if listRevision == revision { isRefreshing = false } }
        if !silently { state = .loading }
        do {
            let visibleCount = silently ? max(100, nextOffset) : 100
            // Seules les listes d'opérations : `/stats` relit toute la banque, trop cher pour un écran qui sonde.
            async let list = fetchWindow(requested, visibleCount: visibleCount)
            async let mode = try? client.isConsultationOnly()
            let l = try await list
            let isConsultation = await mode
            try Task.checkCancellation()
            guard revision == listRevision, requested == query else { return }
            consultationOnly = isConsultation ?? consultationOnly
            rows = uniqueRows(l.operations.filter { matches($0, requested) })
            nextOffset = l.nextOffset
            total = l.total
            exhausted = l.exhausted
            operationCounts = l.counts
            state = .loaded(())
            if let id = selectedID { await refreshDetail(id, silently: true) }
        } catch is CancellationError {
            if revision == listRevision, state.isLoading { state = .idle }
        } catch {
            guard revision == listRevision, requested == query else { return }
            state = .failed(error.userMessage)
        }
    }

    public var canLoadMore: Bool { !exhausted && nextOffset < total }

    public func loadMore() async {
        guard canLoadMore, !isLoadingMore, !isRefreshing else { return }
        let token = UUID(), revision = listRevision, requested = query, offset = nextOffset
        moreRevision = token
        isLoadingMore = true
        defer { if moreRevision == token { isLoadingMore = false; moreRevision = nil } }
        do {
            let l = try await client.listOperations(
                bank, status: requested.status.apiValue, type: requested.type, limit: 100, offset: offset,
                excludeParents: requested.excludeParents)
            try Task.checkCancellation()
            guard revision == listRevision, moreRevision == token, requested == query else { return }
            var seen = Set(rows.map(\.id))
            rows += l.operations.filter { matches($0, requested) && seen.insert($0.id).inserted }.map(OperationRow.init)
            nextOffset = offset + l.operations.count
            total = l.total
            exhausted = l.operations.isEmpty
            if requested.type == nil, requested.excludeParents, requested.status != .all {
                operationCounts?[requested.status.rawValue] = l.total
            }
        } catch is CancellationError {
        } catch {
            if revision == listRevision, requested == query { actionMessage = error.userMessage }
        }
    }

    private struct Window: Sendable {
        let operations: [OperationResponse]
        let total: Int
        let nextOffset: Int
        let exhausted: Bool
        let counts: [String: Int]?
    }
    private struct WindowPage: Sendable {
        let offset: Int
        let page: OperationsListResponse
    }
    private struct StatusCount: Sendable {
        let status: String
        let total: Int
    }
    /// Read only one row per counter, and reuse the displayed page's total when its scope matches.
    /// This avoids forcing `/stats` to rescan the bank's memories on every operation poll.
    private func fetchOperationCounts(_ query: Query, first: OperationsListResponse) async throws -> [String: Int] {
        let statuses: [StatusFilter] = [.pending, .processing, .failed]
        // Compteurs de toute la banque, lots parents exclus (même règle que la liste par défaut et la relance).
        let bankWide = query.type == nil && query.excludeParents
        var counts = Dictionary(uniqueKeysWithValues: statuses.map { ($0.rawValue, 0) })
        if bankWide, query.status == .all, first.operations.count == first.total {
            for row in first.operations { counts[row.status, default: 0] += 1 }
            return counts
        }
        if bankWide, query.status != .all { counts[query.status.rawValue] = first.total }
        let client = self.client, bank = self.bank
        return try await withThrowingTaskGroup(of: StatusCount.self) { group in
            for status in statuses where !(bankWide && query.status == status) {
                group.addTask {
                    let page = try await client.listOperations(bank, status: status.rawValue, limit: 1, excludeParents: true)
                    return StatusCount(status: status.rawValue, total: page.total)
                }
            }
            for try await result in group { counts[result.status] = result.total }
            return counts
        }
    }
    private func matches(_ row: OperationResponse, _ query: Query) -> Bool {
        query.status == .all || OperationStatusKind(row.status).rawValue == query.status.rawValue
    }
    /// A quiet refresh preserves the already opened pages. Keep at most four HTTP reads in flight.
    private func fetchWindow(_ query: Query, visibleCount: Int) async throws -> Window {
        let client = self.client, bank = self.bank
        let first = try await client.listOperations(bank, status: query.status.apiValue, type: query.type,
            limit: 100, offset: 0, excludeParents: query.excludeParents)
        async let counts = fetchOperationCounts(query, first: first)
        var values = first.operations
        var end = values.count
        var exhausted = values.isEmpty
        let target = min(visibleCount, first.total)
        if !exhausted, target > end {
            let step = min(100, max(1, first.limit))
            let offsets = Array(stride(from: end, to: target, by: step))
            for start in stride(from: 0, to: offsets.count, by: 4) {
                try Task.checkCancellation()
                let batch = Array(offsets[start..<min(start + 4, offsets.count)])
                let pages = try await withThrowingTaskGroup(of: WindowPage.self) { group in
                    for offset in batch {
                        group.addTask {
                            let page = try await client.listOperations(bank, status: query.status.apiValue, type: query.type,
                                limit: step, offset: offset, excludeParents: query.excludeParents)
                            return WindowPage(offset: offset, page: page)
                        }
                    }
                    var results: [WindowPage] = []
                    for try await result in group { results.append(result) }
                    return results.sorted { $0.offset < $1.offset }
                }
                for result in pages {
                    if result.page.operations.isEmpty { exhausted = true; break }
                    values += result.page.operations
                    end = result.offset + result.page.operations.count
                }
                if exhausted { break }
            }
        }
        return Window(operations: values, total: first.total, nextOffset: end, exhausted: exhausted, counts: try? await counts)
    }

    /// Sélection depuis une liste : l'identifiant change tout de suite (la liste suit), le détail arrive ensuite.
    public func choose(_ id: String?) {
        selectedID = id
        detailRevision = UUID()
        let revision = detailRevision
        selectedDetail = id == nil ? .idle : .loading
        Task { [weak self] in
            guard let self, self.detailRevision == revision, let id else { return }
            await self.refreshDetail(id, silently: false)
        }
    }

    public func select(_ id: String?) async {
        selectedID = id
        detailRevision = UUID()
        guard let id else {
            selectedDetail = .idle
            return
        }
        await refreshDetail(id, silently: false)
    }

    private func refreshDetail(_ id: String, silently: Bool) async {
        let revision = UUID()
        detailRevision = revision
        if !silently { selectedDetail = .loading }
        do {
            let d = try await client.operation(bank, id: id)
            try Task.checkCancellation()
            if selectedID == id, detailRevision == revision { selectedDetail = .loaded(d) }
        } catch is CancellationError {
        } catch {
            if selectedID == id, detailRevision == revision, !silently { selectedDetail = .failed(error.userMessage) }
        }
    }

    // MARK: Indicateurs

    public var activeCount: Int { rows.filter { $0.status.isActive }.count }
    public var failedRows: [OperationRow] { rows.filter { $0.status == .failed } }

    /// Opérations échouées regroupées par cause, de la plus fréquente à la plus rare.
    public var failureGroups: [FailureGroup] {
        var buckets: [String: (sample: String, ids: [String])] = [:]
        for r in failedRows {
            let sig = r.failureSignature ?? "(aucun message d'erreur)"
            var b = buckets[sig] ?? (r.errorMessage ?? sig, [])
            b.ids.append(r.id)
            buckets[sig] = b
        }
        return buckets.map { FailureGroup(signature: $0.key, sampleMessage: $0.value.sample, operationIDs: $0.value.ids) }
            .sorted { ($1.count, $0.signature) < ($0.count, $1.signature) }
    }

    public var knownTypes: [String] {
        Array(Set(rows.map(\.typeKey))).sorted()
    }

    // MARK: Suivi automatique

    /// Rafraîchit périodiquement tant que la vue est visible : toutes les `seconds` secondes quand des
    /// opérations sont actives, `idleFactor` fois moins souvent sinon (les listes coûtent sur une grosse banque).
    public func startAutoRefresh(every seconds: Double = 4, idleFactor: Double = 5) {
        stopAutoRefresh()
        pollTask = Task { [weak self] in
            while !Task.isCancelled {
                let active = (self?.activeCount ?? 0) > 0
                try? await Task.sleep(for: .seconds(active ? seconds : seconds * idleFactor))
                if Task.isCancelled { break }
                await self?.reload(silently: true)
            }
        }
    }

    public func stopAutoRefresh() {
        pollTask?.cancel()
        pollTask = nil
    }

    // MARK: Actions (toutes passent par une confirmation)

    /// Vrai si la pause interdit l'action (le message est alors affiché).
    private func blockedByPause() -> Bool {
        guard let reason = pauseGate?(bank) else { return false }
        actionMessage = reason
        return true
    }

    public func requestRetry(_ row: OperationRow) {
        guard !consultationOnly, !blockedByPause() else { return }
        confirmation = ConfirmationRequest(
            title: "Relancer cette opération ?",
            message:
                "« \(row.title) »\(row.target.map { " — \($0)" } ?? "") sera remise en file. Selon son type, cela peut consommer des appels LLM.",
            confirmTitle: "Relancer", severity: .normal
        ) { [weak self] in
            guard let self, !self.blockedByPause() else { return }
            await self.retry(row.id)
        }
    }

    /// Opération en attente d'une nouvelle tentative (`next_retry_at` futur) : le serveur 1.1.0 la lance tout de suite.
    public func canRunNow(_ row: OperationRow, now: Date = Date()) -> Bool {
        serverIs110 && !consultationOnly && !workerOff() && row.status == .pending && (row.nextRetryAt.map { $0 > now } ?? false)
    }

    public func requestRunNow(_ row: OperationRow) {
        guard canRunNow(row), !blockedByPause() else { return }
        confirmation = ConfirmationRequest(
            title: "Exécuter cette opération maintenant ?",
            message:
                "« \(row.title) » attend sa prochaine tentative\(row.nextRetryAt.map { " (\(Format.dateTime($0)))" } ?? ""). Elle sera exécutée tout de suite ; selon son type, cela peut consommer des appels LLM.",
            confirmTitle: "Exécuter maintenant", severity: .normal
        ) { [weak self] in
            guard let self, !self.blockedByPause() else { return }
            await self.retry(row.id)
        }
    }

    // Réunir toutes les pages avant de modifier le filtre côté serveur, sinon les décalages sautent des lignes.
    private func failedOperationIDs() async throws -> [String] {
        var found: [String] = []
        var seen: Set<String> = []
        var offset = 0
        var target: Int?
        repeat {
            try Task.checkCancellation()
            let page = try await client.listOperations(bank, status: "failed", limit: 100,
                                                       offset: offset, excludeParents: true)
            if target == nil { target = page.total }
            guard page.offset == offset, !page.operations.isEmpty || offset >= (target ?? 0) else {
                throw HindsightError.refused("La liste des échecs a changé pendant le chargement. Réessayez.")
            }
            for row in page.operations where row.status == "failed" && !row.id.isEmpty && seen.insert(row.id).inserted {
                found.append(row.id)
            }
            offset += page.operations.count
            activityMessage = "Recherche des échecs : \(Format.count(found.count, "trouvé"))…"
        } while offset < (target ?? 0)
        try Task.checkCancellation()
        return found
    }

    public func requestClearFailed() async {
        guard !isBusy, !consultationOnly else { return }
        isBusy = true
        activityMessage = "Recherche des opérations en échec…"
        defer { isBusy = false; activityMessage = nil }
        do {
            let ids = try await failedOperationIDs()
            guard !ids.isEmpty else {
                actionMessage = "Aucune opération en échec à supprimer."
                await reload(silently: true)
                return
            }
            confirmation = ConfirmationRequest(
                title: "Supprimer \(Format.count(ids.count, "échec")) de « \(bank) » ?",
                message: "Les entrées en échec de cette banque seront supprimées de l’historique du serveur, même celles hors écran. Vous ne pourrez plus les relancer depuis cette liste. Les documents, les faits, les connaissances et les traitements actifs sont conservés.",
                confirmTitle: "Vider les échecs", severity: .destructive
            ) { [weak self] in await self?.clearFailed(ids) }
        } catch is CancellationError {
        } catch { actionMessage = "Échec : \(error.userMessage)" }
    }

    private func clearFailed(_ ids: [String]) async {
        guard !isBusy, !consultationOnly else { return }
        isBusy = true
        defer { isBusy = false; activityMessage = nil }
        var removed = 0
        var problem: String?
        do {
            consultationOnly = try await client.isConsultationOnly()
            guard !consultationOnly else {
                actionMessage = "Le serveur est en mode consultation. Suppression impossible."
                return
            }
            var activeParents: [String: Bool] = [:]
            for (index, id) in ids.enumerated() {
                try Task.checkCancellation()
                activityMessage = "Suppression des échecs · \(Format.number(index + 1)) sur \(Format.number(ids.count))…"
                do {
                    // Le serveur autorise aussi la suppression des succès et des annulations.
                    let row = try await client.operation(bank, id: id)
                    guard row.operationId == id, row.status == "failed",
                          row.resultMetadata?["is_parent"]?.boolValue != true else { continue }
                    // Retirer un enfant pendant un lot actif fausserait son résultat global.
                    if let parent = row.resultMetadata?["parent_operation_id"]?.stringValue {
                        if activeParents[parent] == nil {
                            let group = try await client.operation(bank, id: parent)
                            activeParents[parent] = !["completed", "failed", "cancelled"].contains(group.status)
                        }
                        guard activeParents[parent] == false else { continue }
                    }
                    try Task.checkCancellation()
                    let response = try await client.deleteOperation(bank, id: id)
                    guard response.success else { throw HindsightError.refused(response.message) }
                    if selectedID == id { choose(nil) }
                    removed += 1
                } catch is CancellationError { throw CancellationError() }
                catch {
                    if problem == nil { problem = error.userMessage }
                    if let status = (error as? HindsightError)?.httpStatus, [401, 403, 429].contains(status) { break }
                }
            }
        } catch is CancellationError {
            problem = "Annulé"
        } catch { problem = error.userMessage }
        let result = "\(Format.count(removed, "échec supprimé", "échecs supprimés")) sur \(Format.number(ids.count))."
        actionMessage = result + (problem.map { " \($0)" } ?? "")
        await reload(silently: true)
    }

    public func requestRetryAllFailed() async {
        guard !isBusy, !consultationOnly, !blockedByPause() else { return }
        isBusy = true
        activityMessage = "Recherche des opérations en échec…"
        defer { isBusy = false; activityMessage = nil }
        let ids: [String]
        do {
            ids = try await failedOperationIDs()
        } catch is CancellationError {
            return
        } catch {
            actionMessage = "Impossible de préparer la relance : \(error.userMessage)"
            return
        }
        guard !ids.isEmpty else {
            actionMessage = "Aucune opération en échec à relancer."
            await reload(silently: true)
            return
        }
        confirmation = ConfirmationRequest(
            title: "Relancer \(Format.count(ids.count, "opération échouée", "opérations échouées")) ?",
            message: "Tous les échecs de la banque ont été recherchés, indépendamment des filtres de l'écran. Les sous-opérations seront remises en file ; les lots parents suivront leur progression. Cela peut consommer des appels LLM. Vérifiez d'abord les réglages des modèles : la relance ne corrige pas un quota épuisé ou une erreur de connexion.",
            confirmTitle: "Tout relancer", severity: .normal
        ) { [weak self] in
            guard let self, !self.isBusy, !self.blockedByPause() else { return }
            self.isBusy = true
            defer { self.isBusy = false; self.activityMessage = nil }
            var ok = 0
            var failures: [String] = []
            for (index, id) in ids.enumerated() {
                self.activityMessage = "Relance : \(Format.number(index + 1)) sur \(Format.number(ids.count))…"
                do {
                    try Task.checkCancellation()
                    let r = try await self.client.retryOperation(self.bank, id: id)
                    if r.success { ok += 1 } else { failures.append(r.message) }
                } catch is CancellationError {
                    self.actionMessage = "Relance interrompue : \(Format.count(ok, "opération remise", "opérations remises")) en file."
                    await self.reload(silently: true)
                    return
                } catch {
                    failures.append(error.userMessage)
                }
            }
            self.actionMessage = failures.isEmpty
                ? "\(Format.count(ok, "opération relancée", "opérations relancées"))."
                : "\(Format.count(ok, "opération relancée", "opérations relancées")), \(Format.count(failures.count, "refusée", "refusées")) : \(failures.first!)"
            await self.reload(silently: true)
        }
    }

    public func requestCancel(_ row: OperationRow) {
        confirmation = ConfirmationRequest(
            title: "Annuler cette opération ?",
            message: row.status == .processing
                ? "« \(row.title) » s'arrête après le lot en cours. Ce qui est déjà fait est gardé ; rien n'est perdu."
                : "« \(row.title) » ne sera pas traitée.",
            confirmTitle: "Annuler l'opération"
        ) { [weak self] in
            await self?.run("Opération annulée.") { c, b in
                let r = try await c.cancelOperation(b, id: row.id)
                guard r.success else { throw HindsightError.refused(r.message) }
                return ""
            }
        }
    }

    public func requestDelete(_ row: OperationRow) {
        confirmation = ConfirmationRequest(
            title: "Supprimer cette entrée ?",
            message: "L'entrée d'historique « \(row.title) » sera supprimée du serveur. Les faits déjà créés ne sont pas touchés.",
            confirmTitle: "Supprimer"
        ) { [weak self] in
            await self?.run("Entrée supprimée.") { c, b in
                let r = try await c.deleteOperation(b, id: row.id)
                guard r.success else { throw HindsightError.refused(r.message) }
                return ""
            }
        }
    }

    private func retry(_ id: String) async {
        await run("Opération relancée.") { c, b in
            let r = try await c.retryOperation(b, id: id)
            guard r.success else { throw HindsightError.refused(r.message) }
            return ""
        }
    }

    private func run(_ fallback: String, _ work: @Sendable (HindsightClient, String) async throws -> String) async {
        guard !isBusy, !consultationOnly else { return }
        isBusy = true
        defer { isBusy = false }
        do {
            // Message du moteur, en français et sans identifiant : jamais le texte anglais du serveur.
            let msg = try await work(client, bank)
            actionMessage = msg.isEmpty ? fallback : msg
        } catch {
            actionMessage = "Échec : \(error.userMessage)"
        }
        // A refusal can mean another client already completed or retried the operation.
        await reload(silently: true)
    }
}
