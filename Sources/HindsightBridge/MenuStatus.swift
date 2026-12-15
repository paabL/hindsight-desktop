import Foundation
import HindsightAPI
import HindsightCore

/// État de la banque choisie lu pour le volet de la barre des menus, gardé 20 s : quelques requêtes légères
/// (statistiques en cache côté serveur, réglages, consolidations actives, opérations en échec).
struct MenuBankReading {
    let bank: String
    let at: Date
    let consolidation: ConsolidationStatus?
    let failed: Int?
}

/// Avancement d'une synchronisation de catalogue lancée en un clic depuis le volet de la barre des menus.
struct MenuCatalogSyncState {
    enum Phase: String { case idle, collecting, comparing, sending, done, error }
    let bank: String
    var phase: Phase
    var sent: Int = 0
    var total: Int = 0
    var message: String?
    var at: Date = Date()
}

/// Volet de la barre des menus : l'essentiel de l'app en un relevé, sans changer la section ouverte dans la
/// fenêtre principale. Ce qui vaut pour toutes les banques (connexion, pause, file, consommation) vient de ce
/// que l'app suit déjà ; seule la banque choisie demande des requêtes, et seulement quand le volet est ouvert.
extension DesktopBridge {
    private var menuConsultationOnly: Bool {
        app.session.map { $0.operations.consultationOnly || $0.consolidation.consultationOnly || $0.dashboard.snapshot?.consultationOnly == true } ?? false
    }

    func collectibleCatalogs(for bank: String) -> [URL] {
        FileCoverageViewModel.storedRoots(settings: settings, bank: bank).compactMap { root in
            guard SourceFolders.isCatalog(root.url, for: bank) else { return nil }
            let repo = SourceFolders.repository(of: root.url)
            guard FileManager.default.fileExists(atPath: repo.appendingPathComponent("collect.py").path) else { return nil }
            return root.url.standardizedFileURL
        }
    }

    private func visibleCatalogSync() -> MenuCatalogSyncState? {
        guard let sync = catalogSync else { return nil }
        if catalogSyncTask != nil { return sync }
        let age = Date().timeIntervalSince(sync.at)
        if sync.phase == .done, age > 600 { return nil }
        if sync.phase == .error, age > 1800 { return nil }
        return sync
    }

    func startMenuCatalogSync() throws {
        guard app.connection.isConnected, let bank = app.selectedBankID else {
            throw BridgeFailure("Connectez le serveur et choisissez une banque.")
        }
        guard !menuConsultationOnly else {
            throw BridgeFailure("Serveur en mode consultation : écritures refusées.")
        }
        if let reason = app.pause.blockReason(bank) {
            throw BridgeFailure(reason)
        }
        guard catalogSyncTask == nil, collectionTask == nil, !app.memoryFolder.collecting else {
            throw BridgeFailure("Une collecte est en cours dans ce dossier.")
        }
        let catalogs = collectibleCatalogs(for: bank)
        guard !catalogs.isEmpty else {
            throw BridgeFailure("Aucun catalogue avec collecteur pour cette banque.")
        }
        catalogSync = MenuCatalogSyncState(bank: bank, phase: .collecting)
        catalogSyncTask = Task { @MainActor [weak self] in
            guard let self else { return }
            var totalSent = 0
            var failed = false
            for root in catalogs {
                let folder = MemoryFolderViewModel()
                folder.choose(root)
                let syncWorkspace = MemoryWorkspace(folder: folder, client: { [self] in self.app.client }, bank: { bank })
                syncWorkspace.pauseGate = self.app.pause.gate
                let sentBefore = totalSent
                let outcome = await syncWorkspace.collectAndSend { [self] phase, sent, total in
                    let mapped: MenuCatalogSyncState.Phase = switch phase {
                    case .collecting: .collecting
                    case .comparing: .comparing
                    case .sending: .sending
                    }
                    self.catalogSync = MenuCatalogSyncState(
                        bank: bank,
                        phase: mapped,
                        sent: sentBefore + sent,
                        total: sentBefore + total,
                        message: nil,
                        at: Date()
                    )
                }
                guard let outcome else {
                    failed = true
                    self.catalogSync = MenuCatalogSyncState(
                        bank: bank,
                        phase: .error,
                        sent: totalSent,
                        total: totalSent,
                        message: syncWorkspace.error ?? folder.error ?? "Envoi du catalogue impossible.",
                        at: Date()
                    )
                    break
                }
                totalSent += outcome.sent
            }
            if !failed {
                let text = totalSent == 0
                    ? "Toutes les sources activées sont à jour."
                    : "\(Format.count(totalSent, "source envoyée", "sources envoyées"))."
                self.catalogSync = MenuCatalogSyncState(
                    bank: bank,
                    phase: .done,
                    sent: totalSent,
                    total: totalSent,
                    message: text,
                    at: Date()
                )
            }
            self.menuBank = nil
            if !self.testing, totalSent > 0 {
                await self.app.consumption.poll()
            }
            if self.openFolder?.catalog == true, self.app.selectedBankID == bank {
                await self.workspace.refresh()
            }
            self.catalogSyncTask = nil
        }
    }

    func menuStatus(live: Bool?) async -> [String: Any] {
        if let live, live != menuLive {
            menuLive = live
            // Volet ouvert : la file et les traces sont relevées plus souvent (toutes les 20 s et 10 s).
            app.consumption.setLive("menubar", live)
        }
        let connected = app.connection.isConnected
        var connectionError: String?
        if case .failed(let text) = app.connection { connectionError = text }
        let local = ["127.0.0.1", "localhost", "::1", "[::1]"].contains(app.serverURL.host?.lowercased() ?? "")
        if menuLive, local, !testing, !app.service.isBusy, serviceTask == nil, Date().timeIntervalSince(menuServiceCheckedAt) > 15 {
            menuServiceCheckedAt = Date()
            await app.service.refresh()
        }
        var bankReading: MenuBankReading?
        if connected, let bank = app.selectedBankID, !testing {
            if let cached = menuBank, cached.bank == bank, !menuLive || Date().timeIntervalSince(cached.at) < 20 {
                bankReading = cached
            } else if menuLive {
                bankReading = await readMenuBank(bank)
                menuBank = bankReading
            }
        }
        let monitor = app.consumption!
        let summary = monitor.summary
        let running = monitor.running.prefix(4).map { op -> [String: Any] in
            let progress = op.row.raw.progress
            return ["id": op.id, "bank": op.bank, "type": op.row.typeKey, "title": op.row.title, "target": wire(op.row.target),
                    "createdAt": op.row.raw.createdAt, "stage": wire(progress?.stage),
                    "processed": wire(progress?.processed), "total": wire(progress?.total)]
        }
        let service = app.service!
        let (messages, keys) = emittedMessages()
        let bankCatalogs = app.selectedBankID.map { collectibleCatalogs(for: $0) } ?? []
        let visibleSync = visibleCatalogSync()
        let syncBusy = catalogSyncTask != nil || collectionTask != nil || app.memoryFolder.collecting
        let syncPhase: String
        if let visibleSync, catalogSyncTask != nil || visibleSync.bank == app.selectedBankID {
            syncPhase = visibleSync.phase.rawValue
        } else if syncBusy {
            syncPhase = MenuCatalogSyncState.Phase.collecting.rawValue
        } else {
            syncPhase = MenuCatalogSyncState.Phase.idle.rawValue
        }
        let syncMatchesBank = visibleSync?.bank == app.selectedBankID
        return [
            "connected": connected,
            "connecting": { if case .connecting = app.connection { return true } else { return false } }(),
            "connectionError": wire(connectionError),
            "serverURL": app.serverURL.absoluteString,
            "version": wire(app.connection.version?.apiVersion),
            "banks": wire(app.banks),
            "bank": wire(app.selectedBankID),
            "pause": pauseSnapshot().merging(["busy": app.pause.isBusy, "progress": wire(app.pause.progress)]) { $1 },
            "consultationOnly": menuConsultationOnly,
            "service": [
                "local": local, "installed": service.isInstalled, "known": service.status != .unknown,
                "running": service.status.isRunning, "phase": service.phase,
                "canStart": service.canStart, "canStop": service.canStop,
                "busy": service.isBusy || serviceTask != nil,
            ],
            "catalog": [
                "available": !bankCatalogs.isEmpty,
                "count": bankCatalogs.count,
                "busy": syncBusy,
                "phase": syncPhase,
                "bank": wire(visibleSync?.bank),
                "sent": visibleSync?.sent ?? 0,
                "total": visibleSync?.total ?? 0,
                "message": wire(syncMatchesBank ? visibleSync?.message.map { SecretMasker.mask($0) } : nil),
                "at": wire(visibleSync?.at),
            ],
            "activity": [
                "pending": monitor.pendingTotal, "processing": monitor.processingTotal, "running": running,
                "queues": monitor.queues.map { ["bank": $0.bank, "pending": $0.pending, "processing": $0.processing] },
            ],
            "bankStatus": bankReading.map { reading -> [String: Any] in
                ["bank": reading.bank, "consolidation": wire(reading.consolidation), "failed": wire(reading.failed)]
            } ?? NSNull(),
            "usage": [
                "tracked": app.connection.version?.features.llmTrace ?? false,
                "today": summary.today.dollars, "todayTokens": summary.today.tokens.input + summary.today.tokens.output,
                "subscription5h": summary.last5h.subscriptionTokens,
                "tokensPerMinute": summary.rate.tokensPerMinute, "idle": summary.rate.isIdle,
                "gauges": monitor.gauges.map { ["id": $0.id, "used": $0.used, "limit": $0.limit, "fraction": $0.fraction,
                                                "level": $0.level.rawValue, "resetsAt": wire($0.resetsAt)] },
            ],
            "confirmations": confirmationsPayload(),
            "messages": messages.map { SecretMasker.mask($0) },
            "messageKeys": keys,
            "at": wire(Date()),
        ]
    }

    private func readMenuBank(_ bank: String) async -> MenuBankReading {
        let client = app.client
        async let stats = try? client.bankStats(bank)
        async let config = try? client.bankConfig(bank)
        async let active = ConsolidationStatus.activeOperations(client, bank)
        async let failed = try? client.listOperations(bank, status: "failed", limit: 1, excludeParents: true).total
        let consolidation: ConsolidationStatus?
        if let stats = await stats {
            consolidation = ConsolidationStatus(
                stats: stats, config: await config, serverObservations: app.connection.version?.features.observations,
                operations: await active ?? ActiveConsolidations())
        } else {
            consolidation = nil
        }
        return MenuBankReading(bank: bank, at: Date(), consolidation: consolidation, failed: await failed)
    }
}
