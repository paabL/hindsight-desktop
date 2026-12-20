import Foundation
import HindsightAPI
import HindsightCore

extension DesktopBridge {
    var serverIs133: Bool { ServerCapabilities.atLeast(app.connection.version?.apiVersion, "1.3.3") }

    /// Bind confirmations to the session and the exact rows that were shown to the user.
    func prepareBulkAction(documents: Bool, ids: [String], bank: String, reason: String) async throws {
        let s = try session(), chosen = Set(ids), client = app.client
        let stale = "La sélection a changé. Actualisez la liste."
        guard serverIs133, bank == s.bank, !chosen.isEmpty, chosen.count == ids.count,
              !chosen.contains(""), app.connection.isConnected else { throw BridgeFailure(stale) }
        if documents {
            let rows = s.documents.items.filter { chosen.contains($0.id) }
            guard Set(rows.map(\.id)) == chosen else { throw BridgeFailure(stale) }
            let preview = try await client.deleteDocuments(bank, ids: ids, dryRun: true)
            guard preview.dryRun, let counts = preview.counts, counts.documents == ids.count,
                  app.session === s else { throw BridgeFailure(stale) }
            ownConfirmation = ConfirmationRequest(
                title: "Supprimer définitivement la sélection ?",
                message: "Banque « \(bank) »\nDocuments supprimés · \(counts.documents)\nFaits supprimés · \(counts.memoryUnits)\nObservations supprimées · \(counts.observations)\nFaits à reconsolider · \(counts.sourcesRequeued)\nLes fichiers locaux restent intacts.",
                confirmTitle: "Supprimer", requiredText: bank
            ) { [weak self] in
                guard let self else { return }
                do {
                    guard self.app.session === s, self.app.connection.isConnected,
                          s.documents.items.filter({ chosen.contains($0.id) }) == rows else { throw BridgeFailure(stale) }
                    let check = try await client.deleteDocuments(bank, ids: ids, dryRun: true)
                    guard check.dryRun, check.counts == counts, self.app.session === s else { throw BridgeFailure(stale) }
                    let result = try await client.deleteDocuments(bank, ids: ids, dryRun: false)
                    guard !result.dryRun, let operation = result.operationId, !operation.isEmpty else {
                        throw BridgeFailure("Vérifiez la suppression dans Traitements avant de réessayer.")
                    }
                    self.note = "Suppression en attente dans Traitements · \(operation)"
                } catch { self.note = error.userMessage }
            }
        } else {
            let rows = s.timeline.facts.filter { chosen.contains($0.id) }
            guard section == "facts", ids.count <= 1000, Set(rows.map(\.id)) == chosen,
                  rows.allSatisfy({ ["world", "experience"].contains($0.type ?? "") && $0.state != "invalidated" })
            else { throw BridgeFailure(stale) }
            let why = reason.trimmingCharacters(in: .whitespacesAndNewlines)
            ownConfirmation = ConfirmationRequest(
                title: "Invalider les faits sélectionnés ?",
                message: "Banque « \(bank) »\nFaits à invalider · \(ids.count)\nLes faits quittent la recherche. Les documents sont conservés. Les observations concernées seront recalculées." + (why.isEmpty ? "" : "\nMotif · \(why)"),
                confirmTitle: "Invalider"
            ) { [weak self] in
                guard let self else { return }
                guard self.app.session === s, self.app.connection.isConnected,
                      s.timeline.facts.filter({ chosen.contains($0.id) }) == rows else { self.note = stale; return }
                do {
                    let response = try await client.invalidateMemories(bank, ids: ids, reason: why.isEmpty ? nil : why)
                    let results = response.results
                    let done = results.filter { $0.status == "invalidated" }.count
                    let archived = results.filter { $0.status == "already_invalidated" }.count
                    self.note = "Faits invalidés · \(done) / Déjà invalidés · \(archived) / Non traités · \(ids.count - done - archived)"
                    await s.timeline.reload()
                } catch { self.note = error.userMessage }
            }
        }
    }
}
