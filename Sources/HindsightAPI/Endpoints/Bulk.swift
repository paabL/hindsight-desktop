import Foundation

extension HindsightClient {
    /// Le client Desktop ne cible que des identifiants explicites.
    public func deleteDocuments(_ bank: String, ids: [String], dryRun: Bool) async throws -> DeleteDocumentsResponse {
        guard !ids.isEmpty, !ids.contains("") else { throw HindsightError.refused("Sélection de documents vide.") }
        let body = DeleteDocumentsRequest(documentIds: ids, dryRun: dryRun)
        return try await send(try APIRequest.json("POST", Self.bank(bank, "documents", "delete"), body: body, timeout: 120))
    }

    public func invalidateMemories(_ bank: String, ids: [String], reason: String?) async throws -> InvalidateMemoriesResponse {
        guard (1...1000).contains(ids.count), !ids.contains("") else { throw HindsightError.refused("Sélectionnez entre 1 et 1 000 faits.") }
        let body = InvalidateMemoriesRequest(memoryIds: ids, reason: reason)
        return try await send(try APIRequest.json("POST", Self.bank(bank, "memories", "invalidate"), body: body, timeout: 120))
    }
}
