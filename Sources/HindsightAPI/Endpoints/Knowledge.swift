import Foundation

// MARK: - Modèles mentaux & pages de connaissance

extension MentalModelResponse {
    /// Le champ actuel prévaut si le serveur expose aussi l'ancien.
    public var belongsToPage: Bool { isPage ?? isKnowledgePage ?? false }
}

extension HindsightClient {
    public func listMentalModels(_ bank: String, tags: TagFilter = TagFilter(), limit: Int = 100, offset: Int = 0) async throws
        -> MentalModelListResponse
    {
        var query = Q.list("tags", tags.isEmpty ? nil : tags.tags)
        if !tags.isEmpty { query += Q.str("tags_match", tags.match.rawValue) }
        query += Q.int("limit", limit) +++ Q.int("offset", offset)
        return try await send(APIRequest("GET", Self.bank(bank, "mental-models"), query: query))
    }

    public func mentalModel(_ bank: String, id: String) async throws -> MentalModelResponse {
        try await send(APIRequest("GET", Self.bank(bank, "mental-models", id)))
    }

    public func createMentalModel(_ bank: String, _ request: CreateMentalModelRequest) async throws -> CreateMentalModelResponse {
        try await send(try APIRequest.json("POST", Self.bank(bank, "mental-models"), body: request))
    }

    public func updateMentalModel(_ bank: String, id: String, _ request: UpdateMentalModelRequest) async throws
        -> MentalModelResponse
    {
        try await send(try APIRequest.json("PATCH", Self.bank(bank, "mental-models", id), body: request))
    }

    /// `POST …/mental-models/{id}/refresh` — appelle le LLM ; opération asynchrone.
    public func refreshMentalModel(_ bank: String, id: String) async throws -> AsyncOperationSubmitResponse {
        try await send(APIRequest("POST", Self.bank(bank, "mental-models", id, "refresh")))
    }

    /// `DELETE …/mental-models/{id}` — destructif.
    public func deleteMentalModel(_ bank: String, id: String) async throws -> JSONValue {
        try await send(APIRequest("DELETE", Self.bank(bank, "mental-models", id)))
    }

    public func mentalModelHistory(_ bank: String, id: String) async throws -> JSONValue {
        try await send(APIRequest("GET", Self.bank(bank, "mental-models", id, "history")))
    }

    /// Génération asynchrone d'une page à la racine. Le serveur fixe sa politique de mise à jour.
    public func createPage(_ bank: String, _ request: CreatePageRequest) async throws -> CreatePageResponse {
        try await send(try APIRequest.json("POST", Self.bank(bank, "pages"), body: request))
    }

    // MARK: Base de connaissance
    // Chemins `knowledge-base/*` : dépréciés en 1.3 au profit de `pages/*`, mais seuls présents en 1.2.

    /// `detail=basic` (1.3.1) : l'arbre sans les métadonnées des pages, plus léger ; un serveur plus ancien ignore
    /// ce paramètre et renvoie l'arbre complet.
    public func knowledgeTree(_ bank: String, detail: String? = nil, pagesAPI: Bool = false) async throws -> PageTreeResponse {
        try await send(APIRequest("GET", Self.bank(bank, pagesAPI ? "pages" : "knowledge-base", "tree"), query: Q.str("detail", detail)))
    }

    public func knowledgePage(_ bank: String, id: String) async throws -> PageResponse {
        try await send(APIRequest("GET", Self.bank(bank, "knowledge-base", "pages", id)))
    }

    public func searchKnowledgeBase(_ bank: String, q: String, limit: Int = 20) async throws -> PageSearchResponse {
        try await send(
            APIRequest("GET", Self.bank(bank, "knowledge-base", "search"), query: Q.str("q", q) +++ Q.int("limit", limit)))
    }

    public func deleteKnowledgeNode(_ bank: String, id: String) async throws -> JSONValue {
        try await send(APIRequest("DELETE", Self.bank(bank, "knowledge-base", "nodes", id)))
    }

    /// `PATCH …/knowledge-base/nodes/{id}` — renomme une page (son nœud et le modèle qui la porte, ensemble) ou
    /// change ses options. Une nouvelle `source_query` fait régénérer la page par le serveur (appel LLM).
    /// Un `parentId` nil n'est pas envoyé : la page ne bouge pas dans l'arborescence.
    public func updateKnowledgeNode(_ bank: String, id: String, _ request: UpdateNodeRequest, pagesAPI: Bool = false) async throws -> PageNode {
        try await send(try APIRequest.json("PATCH", Self.bank(bank, pagesAPI ? "pages" : "knowledge-base", "nodes", id), body: request))
    }
}
