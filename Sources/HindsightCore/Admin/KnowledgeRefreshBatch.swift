import Foundation
import HindsightAPI
import Observation

/// Une réponse à POST signifie « accepté ». Seul l'état terminal de l'opération libère la place.
@MainActor
@Observable
public final class KnowledgeRefreshBatch {
    public struct Progress: Encodable, Sendable {
        public let id = UUID().uuidString
        public let bank: String
        public let total: Int
        public fileprivate(set) var phase = "waiting"
        public fileprivate(set) var currentID: String?
        public fileprivate(set) var currentName: String?
        public fileprivate(set) var completed = 0
        public fileprivate(set) var failed = 0
        public fileprivate(set) var skipped = 0
        public fileprivate(set) var issue: String?
    }

    public private(set) var progress: Progress?
    public var isRunning: Bool { task != nil }
    @ObservationIgnored private var task: Task<Void, Never>?
    @ObservationIgnored private var pending = Set<String>()
    @ObservationIgnored var pollInterval: Duration = .seconds(5)

    public init() {}

    public func contains(bank: String, id: String) -> Bool {
        isRunning && progress?.bank == bank && pending.contains(id)
    }

    public func stop() {
        guard let task else { return }
        task.cancel()
        finish("stopped")
    }

    private func finish(_ phase: String, issue: String? = nil) {
        progress?.phase = phase
        progress?.issue = issue.map { SecretMasker.mask($0) }
        progress?.currentID = nil
        progress?.currentName = nil
        pending.removeAll()
        task = nil
    }

    func start(bank: String, ids: [String], names: [String: String], client: HindsightClient, active: Set<String>,
               pause: @escaping @MainActor () -> String?,
               readActive: @escaping @MainActor () async throws -> Set<String>,
               rejected: @escaping @MainActor (String, String) -> Void) {
        guard !isRunning, !ids.isEmpty else { return }
        let batch = Progress(bank: bank, total: ids.count)
        progress = batch
        pending = Set(ids)
        task = Task { @MainActor in
            do {
                var busy = active
                var current: (id: String, operation: String)?
                var cursor = 0
                while !pending.isEmpty {
                    try Task.checkCancellation()
                    if let reason = pause() { throw HindsightError.refused(reason) }
                    if let item = current {
                        let state = try await client.operation(bank, id: item.operation)
                        try Task.checkCancellation()
                        guard state.operationId == item.operation,
                              state.mentalModelId == nil || state.mentalModelId == item.id else {
                            throw HindsightError.refused("Impossible de vérifier la régénération en cours.")
                        }
                        switch state.status {
                        case "pending", "processing", "queued":
                            try await Task.sleep(for: pollInterval)
                            continue
                        case "completed": progress?.completed += 1
                        case "failed", "cancelled": progress?.failed += 1
                        default: throw HindsightError.refused("Impossible de vérifier la régénération en cours.")
                        }
                        pending.remove(item.id)
                        progress?.currentName = nil
                        progress?.currentID = nil
                        current = nil
                        if pending.isEmpty { break }
                        busy = try await readActive()
                        try Task.checkCancellation()
                    }

                    // Ne pas doubler une page lancée entre-temps, ni rejoindre une vague déjà en cours.
                    let skipped = pending.intersection(busy)
                    pending.subtract(skipped)
                    progress?.skipped += skipped.count
                    if pending.isEmpty { break }
                    if !busy.isEmpty {
                        progress?.phase = "waiting"
                        try await Task.sleep(for: pollInterval)
                        busy = try await readActive()
                        continue
                    }
                    while cursor < ids.count && !pending.contains(ids[cursor]) { cursor += 1 }
                    guard cursor < ids.count else { break }
                    let id = ids[cursor]
                    cursor += 1
                    let readOnly = try await client.isConsultationOnly()
                    try Task.checkCancellation()
                    if readOnly { throw HindsightError.refused("Le serveur est en mode consultation. La régénération est désactivée.") }
                    if let reason = pause() { throw HindsightError.refused(reason) }
                    progress?.phase = "running"
                    progress?.currentID = id
                    progress?.currentName = names[id] ?? id
                    do {
                        let accepted = try await client.refreshMentalModel(bank, id: id)
                        try Task.checkCancellation()
                        guard !accepted.operationId.isEmpty else {
                            throw HindsightError.refused("Impossible de vérifier la régénération en cours.")
                        }
                        current = (id, accepted.operationId)
                    } catch {
                        try Task.checkCancellation()
                        rejected(id, error.userMessage)
                        // Après une réponse perdue le serveur a pu accepter la page. Aucun renvoi implicite.
                        guard let status = (error as? HindsightError)?.httpStatus,
                              [400, 403, 404, 422].contains(status) else { throw error }
                        pending.remove(id)
                        progress?.failed += 1
                        progress?.currentID = nil
                        progress?.currentName = nil
                        if !pending.isEmpty { busy = try await readActive() }
                    }
                }
                try Task.checkCancellation()
                finish("completed")
            } catch {
                guard progress?.id == batch.id, !Task.isCancelled else { return }
                finish("interrupted", issue: error.userMessage)
            }
        }
    }
}
