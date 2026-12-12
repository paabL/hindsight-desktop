import Foundation
import HindsightAPI
import HindsightTestSupport
import XCTest
@testable import HindsightCore

extension MemoryWorkspaceTests {
    private func catalog(_ s: Setup, _ rows: [[String: Any]]) throws {
        try JSONSerialization.data(withJSONObject: ["version": 1, "mode": "collection_only", "records": rows])
            .write(to: s.root.appendingPathComponent("collection/catalog.json"))
    }

    private func journal(_ s: Setup, _ slug: String) throws -> [String: Any] {
        let path = "journal/example.md", archive = "p::documents:project/" + path
        let key = "campaign:example:" + slug
        let entry = "## 2026-01-01 — " + slug + "\n"
        let data = Data(entry.utf8)
        try data.write(to: s.root.appendingPathComponent("collection/a/\(slug).md"))
        return ["id": archive + ":" + key, "title": slug, "project": "p", "repository":"example",
                "kind":"documents", "source_id":key, "files":["journal_entry":"a/\(slug).md"],
                "source_updated_at":"2026-01-01T12:00:00+00:00",
                "context":["managed_path":path, "claims":"Recorded decision", "entry_sha256":SHA256.hex(data),
                           "archive_record_id":archive, "archive_sha256":SHA256.hex(Data("old".utf8))]]
    }

    func testExistingArchiveCoversOnlyIdenticalEntriesAndNeverBecomesAnEntryTarget() async throws {
        let s = try setup()
        let entry = try journal(s, "decision")
        let id = try XCTUnwrap(entry["id"] as? String)
        try catalog(s, [entry])
        let original = "source:p::documents:project/journal/example.md"
        installDocument(s, id: original, text: "old")
        await s.vm.prepareSend()
        XCTAssertNil(s.vm.confirmation)
        XCTAssertEqual(state(s.vm, id)["state"] as? String, "current")
        XCTAssertEqual(state(s.vm, id)["can_remove"] as? Bool, false)
        let updated = "## 2026-01-01 — Updated decision\n"
        try Data(updated.utf8).write(to: s.root.appendingPathComponent("collection/a/decision.md"))
        await s.vm.prepareSend()
        let preview = try XCTUnwrap(s.vm.confirmation)
        XCTAssertTrue(s.transport.requests.allSatisfy { $0.method == "GET" })
        await preview.perform()
        let sent = try XCTUnwrap(s.transport.requests.first { $0.method == "POST" }?.bodyJSON?["items"]?[0])
        XCTAssertEqual(sent["document_id"], .string("campaign:example:decision"))
        XCTAssertEqual(sent["strategy"], .string("campaign"))
        XCTAssertEqual(sent["content"], .string(updated))
        XCTAssertEqual(sent["metadata"]?["path"], .string("journal/example.md"))
        XCTAssertEqual(sent["metadata"]?["repo"], .string("example"))
        XCTAssertEqual(sent["timestamp"], .string("2026-01-01T12:00:00+00:00"))
        XCTAssertEqual(sent["context"], .string("Recorded decision"))
        XCTAssertEqual(sent["observation_scopes"], .string("shared"))
        XCTAssertTrue(sent["tags"]?.arrayValue?.contains(.string("source:campaign")) == true)
    }

    func testPolicyForOneEntryDoesNotHideTheEntireJournal() async throws {
        let s = try setup()
        let a = try journal(s,"held"), b = try journal(s,"fresh")
        try catalog(s,[a,b])
        let policy: [String: Any] = ["version":1,"bank_id":testBank,"excluded_document_ids":[:],
            "deferred_document_ids":["campaign:example:held":["source":["repo":"example","path":"journal/example.md"]]]]
        try JSONSerialization.data(withJSONObject:policy).write(to:s.root.appendingPathComponent("memory-policy.json"))
        await s.vm.prepareSend()
        let approval = try XCTUnwrap(s.vm.confirmation)
        XCTAssertFalse(approval.message.contains("campaign:example:held"))
        XCTAssertTrue(approval.message.contains("campaign:example:fresh"))
        installDocument(s, id:"campaign:example:fresh", text:"## 2026-01-01 — fresh\n")
        await s.vm.prepareSend()
        XCTAssertNil(s.vm.confirmation)
        XCTAssertTrue(s.transport.requests.allSatisfy { $0.method == "GET" })
    }

    func testBenchmarkUploadsTheSummaryAndRecognizesAnUnchangedFullReport() async throws {
        let s = try setup()
        let row: [String:Any] = ["id":"report", "kind":"benchmarks", "repository":"example", "source_id":"reports/a/report.json",
            "files":["report.json":"a/report.json", "benchmark_summary":"a/document.md"],
            "context":["archive_sha256":SHA256.hex(Data("full report".utf8)), "summary_sha256":SHA256.hex(try Data(contentsOf:s.text))]]
        try catalog(s,[row])
        installDocument(s,id:"source:report",text:"full report")
        await s.vm.prepareSend()
        XCTAssertNil(s.vm.confirmation)
        XCTAssertEqual(state(s.vm,"report")["state"] as? String, "current")
        try Data("New summary".utf8).write(to:s.text)
        await s.vm.prepareSend()
        await (try XCTUnwrap(s.vm.confirmation)).perform()
        let item = try XCTUnwrap(s.transport.requests.first { $0.method == "POST" }?.bodyJSON?["items"]?[0])
        XCTAssertEqual(item["content"], .string("New summary"))
        XCTAssertEqual(item["strategy"], .string("report"))
        XCTAssertEqual(item["metadata"]?["path"], .string("reports/a/report.json"))
        XCTAssertEqual(item["document_id"], .string("source:report"))
    }

    func testTargetedCatalogReadsStayLocal() async throws {
        let s = try setup()
        for scope in [MemoryFolderViewModel.CollectionScope.journals, .benchmarks] {
            await s.vm.refreshSources(scope:scope)
            XCTAssertEqual(s.runner.calls.last?.arguments.suffix(2), ["--source", scope.rawValue])
        }
        XCTAssertTrue(s.transport.requests.isEmpty)
    }
}

extension MemoryWorkspaceTests {
    func testPartialBatchOnlyRetriesFailedChildrenAndKeepsRawApprovalHash() async throws {
        let s = try setup()
        let first = try journal(s, "first"), second = try journal(s, "second")
        try catalog(s, [first, second])
        let clean = "Text\nwith\ttabs and accents é"
        let raw = "\u{0001}" + clean + "\u{007f}"
        try Data(raw.utf8).write(to: s.root.appendingPathComponent("collection/a/first.md"))
        await s.vm.prepareSend()
        await (try XCTUnwrap(s.vm.confirmation)).perform()
        let post = try XCTUnwrap(s.transport.requests.first { $0.method == "POST" }?.bodyJSON)
        let id = try XCTUnwrap(post["operation_id"]?.stringValue)
        XCTAssertEqual(id, id.lowercased())
        XCTAssertEqual(post["items"]?[0]?["content"], .string(raw))
        s.server.docs = [
            DocumentListItem(id: "campaign:example:first", contentHash: SHA256.hex(Data(clean.utf8))),
            DocumentListItem(id: "campaign:example:second", contentHash: SHA256.hex(Data("## 2026-01-01 — second\n".utf8))),
        ]
        s.transport.on("GET", "\(bankPath)/operations/\(id)", json: """
        {"operation_id":"\(id)","operation_type":"batch_retain","status":"failed","child_operations":[
          {"operation_id":"a","status":"completed","sub_batch_index":1,"items_count":1},
          {"operation_id":"b","status":"failed","sub_batch_index":2,"items_count":1}
        ]}
        """)
        await s.vm.prepareSend()
        let next = try XCTUnwrap(s.vm.confirmation)
        XCTAssertFalse(next.message.contains("campaign:example:first"))
        XCTAssertTrue(next.message.contains("campaign:example:second"))
        XCTAssertEqual(s.transport.requests.filter { $0.method == "POST" }.count, 1)
        await s.vm.refresh()
        XCTAssertEqual(state(s.vm, first["id"] as! String)["state"] as? String, "current")
        XCTAssertEqual(state(s.vm, second["id"] as! String)["state"] as? String, "failed")
    }
}
