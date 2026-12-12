import Foundation
import XCTest
import HindsightAPI
import HindsightTestSupport
@testable import HindsightCore

extension MemoryWorkspaceTests {
    private func makeMixedCatalog() throws -> Setup {
        let s = try setup()
        let root = s.root.appendingPathComponent("collection")
        let rows: [[String: Any]] = try (0..<10).map { i in
            let dialogue = i < 3 || i >= 7
            let name = dialogue ? "dialogue.jsonl" : "document.md"
            let path = "a/\(i)-\(name)"
            let text = dialogue ? #"{"role":"user","content":"Question \#(i)"}"# : "Document \(i)"
            try Data(text.utf8).write(to: root.appendingPathComponent(path))
            return ["id": "entry-\(i)", "title": "Entry \(i)", "kind": dialogue ? "conversations" : "documents", "files": [name: path]]
        }
        try JSONSerialization.data(withJSONObject: ["version": 1, "mode": "collection_only", "records": rows])
            .write(to: root.appendingPathComponent("catalog.json"))
        return s
    }

    private func sent(_ s: Setup) throws -> [RetainRequest] {
        try s.transport.requests.filter { $0.method == "POST" }.map {
            try JSONDecoder().decode(RetainRequest.self, from: XCTUnwrap($0.body))
        }
    }

    func testMixedCatalogUsesOneApprovalAndTwoIndependentUploads() async throws {
        let s = try makeMixedCatalog()
        s.transport.on("POST", "\(bankPath)/memories") { request in
            let body = try! JSONDecoder().decode(RetainRequest.self, from: request.body!)
            if body.operationId != nil && Set(body.items.map(\.strategy)).count != 1 {
                return .json(#"{"detail":"operation_id requires all retain items to resolve to a single strategy"}"#, status: 400)
            }
            return .json(#"{"success":true,"bank_id":"b","items_count":\#(body.items.count),"async":true,"operation_id":"\#(body.operationId!)"}"#)
        }
        await s.vm.prepareSend()
        XCTAssertTrue(try sent(s).isEmpty)
        let approval = try XCTUnwrap(s.vm.confirmation)
        await approval.perform()
        await approval.perform()
        XCTAssertNil(s.vm.error)
        let requests = try sent(s)
        XCTAssertEqual(requests.map { $0.items.count }, [6, 4])
        XCTAssertEqual(Set(requests.compactMap(\.operationId)).count, 2)
        XCTAssertEqual(requests.flatMap(\.items).compactMap(\.documentId).sorted(), (0..<10).map { "source:entry-\($0)" })
        for request in requests {
            let id = try XCTUnwrap(request.operationId)
            let packet = s.root.appendingPathComponent("collection/.memory-operations/\(id).json")
            XCTAssertEqual(try JSONDecoder().decode(RetainRequest.self, from: Data(contentsOf: packet)), request)
            s.transport.on("GET", "\(bankPath)/operations/\(id)", json: #"{"operation_id":"\#(id)","status":"processing"}"#)
        }
        await s.vm.refresh()
        XCTAssertTrue((0..<10).allSatisfy { state(s.vm, "entry-\($0)")["state"] as? String == "queued" })
    }

    func testUnknownBatchRecoversFromInventoryOnlyAfterRetainsDrain() async throws {
        let s = try makeMixedCatalog()
        let id = UUID().uuidString
        let pending = Dictionary(uniqueKeysWithValues: (0..<10).map { i in
            ("source:entry-\(i)", SHA256.hex(Data("Document \(i)".utf8)))
        })
        let ledger = s.root.appendingPathComponent("collection/.memory-workspace.json")
        let bankState: [String: Any] = ["tracking_version": 2, "operations": pending.mapValues { _ in id }, "pending": pending,
                                       "enabled": ["entry-9": false], "failures": ["other": "leave alone"]]
        try JSONSerialization.data(withJSONObject: [testBank: bankState]).write(to: ledger)
        installDocument(s, id: "source:entry-3", text: "Document 3")
        s.transport.on("GET", "\(bankPath)/operations/\(id.lowercased())", json: #"{"operation_id":"\#(id.lowercased())","status":"not_found"}"#)
        markRetainQueueActive(s) // An incomplete queue cannot establish that a request is absent.
        await s.vm.refresh()
        XCTAssertEqual(state(s.vm, "entry-0")["state"] as? String, "queued")
        s.transport.on("GET", "\(bankPath)/operations", json: #"{"bank_id":"b","total":1,"limit":100,"offset":0,"operations":[{"id":"busy","task_type":"retain","items_count":1,"status":"processing","created_at":""}]}"#)
        s.transport.on("GET", "\(bankPath)/operations/busy", json: #"{"operation_id":"busy","operation_type":"retain","status":"processing"}"#)
        await s.vm.refresh()
        XCTAssertEqual(state(s.vm, "entry-0")["state"] as? String, "queued")
        s.transport.on("GET", "\(bankPath)/operations", json: #"{"bank_id":"b","total":0,"limit":100,"offset":0,"operations":[]}"#)
        await s.vm.prepareSend(only: ["entry-0", "entry-3"])
        XCTAssertNil(s.vm.error)
        XCTAssertEqual(state(s.vm, "entry-3")["state"] as? String, "current")
        XCTAssertEqual(state(s.vm, "entry-9")["state"] as? String, "excluded")
        let saved = try XCTUnwrap((JSONSerialization.jsonObject(with: Data(contentsOf: ledger)) as? [String: [String: Any]])?[testBank])
        XCTAssertEqual(saved["operations"] as? [String: String], [:])
        XCTAssertEqual(saved["pending"] as? [String: String], [:])
        XCTAssertEqual(saved["failures"] as? [String: String], ["other": "leave alone"])
        XCTAssertTrue(s.transport.requests.allSatisfy { $0.method == "GET" })
        let approval = try XCTUnwrap(s.vm.confirmation)
        await approval.perform()
        XCTAssertEqual(try sent(s).flatMap(\.items).compactMap(\.documentId), ["source:entry-0"])
    }

    func testUncertainOrMismatchedOperationStatusDoesNotUnlockAnotherUpload() async throws {
        let s = try setup()
        await s.vm.prepareSend()
        await (try XCTUnwrap(s.vm.confirmation)).perform()
        let id = try XCTUnwrap(try sent(s).first?.operationId)
        for response in [#"{"operation_id":"foreign","status":"not_found"}"#, #"{"operation_id":"\#(id)","status":"unknown"}"#, "{}"] {
            s.transport.on("GET", "\(bankPath)/operations/\(id)", json: response)
            await s.vm.prepareSend()
            XCTAssertEqual(state(s.vm)["state"] as? String, "queued")
            XCTAssertNil(s.vm.confirmation)
        }
        XCTAssertEqual(try sent(s).count, 1)
    }

    func testRefusedSecondBatchPreservesTheFirstReceiptAndExcludesItFromRetry() async throws {
        let s = try makeMixedCatalog()
        s.transport.on("POST", "\(bankPath)/memories") { request in
            if request.bodyJSON?["items"]?[0]?["strategy"] == .string("doc") {
                return .json(#"{"detail":"Invalid document"}"#, status: 422)
            }
            return .json(#"{"success":true,"bank_id":"b","items_count":6,"async":true}"#)
        }
        await s.vm.prepareSend()
        await (try XCTUnwrap(s.vm.confirmation)).perform()
        let batches = try sent(s)
        let first = try XCTUnwrap(batches.first)
        let id = try XCTUnwrap(first.operationId)
        XCTAssertEqual(state(s.vm, "entry-0")["state"] as? String, "queued")
        XCTAssertEqual(state(s.vm, "entry-3")["state"] as? String, "failed")
        s.transport.on("GET", "\(bankPath)/operations/\(id)", json: #"{"operation_id":"\#(id)","status":"completed"}"#)
        s.server.docs = try first.items.map { item in
            guard case .text(let text) = item.content else { throw HindsightError.invalidResponse }
            return DocumentListItem(id: try XCTUnwrap(item.documentId), contentHash: SHA256.hex(Data(text.utf8)))
        }
        await s.vm.prepareSend()
        let next = try XCTUnwrap(s.vm.confirmation)
        XCTAssertFalse(next.message.contains("source:entry-0"))
        XCTAssertTrue(next.message.contains("source:entry-3"))
        XCTAssertEqual(try sent(s).count, 2)
    }

    func testBadRequestDoesNotLeaveAnUploadInFlight() async throws {
        let s = try setup()
        s.transport.on("POST", "\(bankPath)/memories", json: #"{"detail":"Bad request"}"#, status: 400)
        await s.vm.prepareSend()
        await (try XCTUnwrap(s.vm.confirmation)).perform()
        XCTAssertNotNil(s.vm.error)
        XCTAssertEqual(state(s.vm)["state"] as? String, "failed")
        await s.vm.prepareSend()
        XCTAssertNotNil(s.vm.confirmation)
        XCTAssertEqual(try sent(s).count, 1)
    }
}
