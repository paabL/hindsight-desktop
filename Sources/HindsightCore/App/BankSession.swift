import Foundation
import HindsightAPI
import Observation

/// Tout ce qui concerne la banque sélectionnée : un client, les ViewModels de chaque section.
@MainActor
@Observable
public final class BankSession {
    public let bank: String
    public let client: HindsightClient
    public let attachmentLoader: AttachmentLoader

    public let dashboard: DashboardViewModel
    public let documents: DocumentsViewModel
    public let operations: OperationsViewModel
    public let consolidation: ConsolidationViewModel
    public let search: SearchViewModel
    public let reflection: SearchViewModel
    public private(set) var entities: [EntityListItem] = []
    public private(set) var entityTotal = 0
    public private(set) var entityError: String?
    private var entityOffset = 0
    public var hasMoreEntities: Bool { entityOffset < entityTotal }

    /// Les entités isolées ne figurent pas dans le graphe. La liste suit sa propre pagination.
    public func loadEntities(more: Bool = false) async {
        if more && !hasMoreEntities { return }
        entityError = nil
        do {
            let offset = more ? entityOffset : 0
            let page = try await client.listEntities(bank, limit: 100, offset: offset)
            var seen = more ? Set(entities.map(\.id)) : []
            let added = page.items.filter { seen.insert($0.id).inserted }
            entities = more ? entities + added : added
            entityTotal = page.total
            // Une banque peut changer entre deux lectures. Ne pas boucler sur une page déjà reçue.
            entityOffset = added.isEmpty ? page.total : offset + page.items.count
        } catch {
            entityError = error.userMessage
        }
    }

    public let timeline: TimelineViewModel
    public let graph: GraphViewModel
    public let audit: AuditViewModel
    public let usage: UsageViewModel
    public let reads: ReadsViewModel
    public let catalog: BankCatalog
    public let admin: BankAdminViewModel
    public let memoryDesign: MemoryDesignViewModel
    public let services: AppServices?

    public init(client: HindsightClient, bank: String, features: FeaturesInfo? = nil, services: AppServices? = nil, apiVersion: String? = nil) {
        self.services = services
        self.bank = bank
        self.client = client
        let loader = AttachmentLoader(client: client)
        self.attachmentLoader = loader
        self.dashboard = DashboardViewModel(client: client, bank: bank)
        self.documents = DocumentsViewModel(client: client, bank: bank, attachmentLoader: loader)
        self.operations = OperationsViewModel(client: client, bank: bank)
        self.consolidation = ConsolidationViewModel(client: client, bank: bank)
        self.search = SearchViewModel(client: client, bank: bank)
        self.reflection = SearchViewModel(client: client, bank: bank)
        self.timeline = TimelineViewModel(client: client, bank: bank)
        self.graph = GraphViewModel(client: client, bank: bank)
        self.audit = AuditViewModel(client: client, bank: bank, features: features)
        self.usage = UsageViewModel(client: client, bank: bank, services: services, features: features)
        self.reads = ReadsViewModel(client: client, bank: bank)
        self.reads.callers = services?.callers
        self.audit.callers = services?.callers
        self.catalog = BankCatalog(client: client, bank: bank)
        self.admin = BankAdminViewModel(client: client, bank: bank)
        self.memoryDesign = MemoryDesignViewModel(client: client, bank: bank, estimator: services?.estimator)
        applyCapabilities(apiVersion: apiVersion, features: features)
        let estimate: @MainActor (EstimateKind) -> CostEstimate? = { [weak services] kind in
            services?.estimator.estimate(kind, bank: bank)
        }
        let dashboard = self.dashboard
        // Un tableau de bord jamais ouvert n'a rien à recharger : `loadIfNeeded` s'en chargera.
        let configChanged: @MainActor () async -> Void = { [weak dashboard] in
            guard let dashboard, dashboard.snapshot != nil else { return }
            await dashboard.reload()
        }
        self.audit.onConfigChanged = configChanged
        self.memoryDesign.onConfigChanged = configChanged
        self.admin.onConfigChanged = configChanged
        self.operations.estimate = estimate
        self.consolidation.estimate = estimate
        self.documents.estimate = estimate
        self.search.estimate = estimate
        self.reflection.estimate = estimate
        self.admin.estimate = estimate
    }

    /// Une reconnexion peut suivre une mise à jour. Conserver la banque et ses brouillons.
    func applyCapabilities(apiVersion: String?, features: FeaturesInfo?) {
        let is110 = ServerCapabilities.is110(apiVersion)
        operations.serverIs110 = is110
        consolidation.serverObservations = features?.observations
        documents.serverIs110 = is110
        memoryDesign.serverIs110 = is110
        let configWritable = ServerCapabilities.bankConfigWritable(features)
        memoryDesign.configWritable = configWritable
        admin.configWritable = configWritable
        admin.pagesAPI = ServerCapabilities.atLeast(apiVersion, "1.3.0")
        let is120 = ServerCapabilities.is120(apiVersion)
        memoryDesign.serverIs120 = is120
        search.serverIs120 = is120
    }
}
