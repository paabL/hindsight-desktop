import Foundation
import XCTest
import HindsightAPI
import HindsightTestSupport
@testable import HindsightCore

extension MemoryWorkspaceTests {
    func testConversationScopeDoesNotStartOtherCollectorsOrUploadUnselectedRows() async throws {
        let s = try setup()
        await s.vm.refreshSources(conversationsOnly: true)
        XCTAssertEqual(s.runner.calls.first?.arguments.suffix(2), ["--source", "conversations"])
        XCTAssertTrue(s.transport.requests.isEmpty)
        await s.vm.prepareSend(only: [])
        XCTAssertNil(s.vm.confirmation)
        await s.vm.prepareSend(only: ["project:repo:note"])
        XCTAssertNotNil(s.vm.confirmation)
        XCTAssertTrue(s.transport.requests.allSatisfy { $0.method == "GET" })
    }

    private func prepareDialogue(_ s: Setup, copy: Bool = false) throws -> String {
        let content = #"{"role":"user","content":"Choix B"}"#
        try Data(content.utf8).write(to: s.text.deletingLastPathComponent().appendingPathComponent("dialogue.jsonl"))
        let archive = SHA256.hex(try Data(contentsOf: s.text))
        var row: [String: Any] = ["id":"project:repo:note", "kind":"conversations", "title":"Exchange",
            "source_id":"test://session", "context":["provider":"example", "archive_sha256":archive],
            "files":["document.md":"a/document.md", "dialogue.jsonl":"a/dialogue.jsonl"]]
        if copy { row["duplicate_of"] = "another-record" }
        try JSONSerialization.data(withJSONObject: ["version":1, "mode":"collection_only", "records":[row]])
            .write(to: s.root.appendingPathComponent("collection/catalog.json"))
        return content
    }

    func testDialogueKeepsProvenanceAndUsesConversationStrategy() async throws {
        let s = try setup(), content = try prepareDialogue(s)
        await s.vm.prepareSend()
        XCTAssertTrue(s.transport.requests.allSatisfy { $0.method == "GET" })
        let approval = try XCTUnwrap(s.vm.confirmation)
        XCTAssertTrue(approval.message.contains("Dialogue"))
        await approval.perform()
        let item = try XCTUnwrap(s.transport.requests.first { $0.method == "POST" }?.bodyJSON?["items"]?[0])
        XCTAssertEqual(item["strategy"], .string("conversation"))
        XCTAssertEqual(item["observation_scopes"], .string("shared"))
        XCTAssertEqual(item["metadata"]?["provider"], .string("example"))
        XCTAssertTrue(item["context"]?.stringValue?.contains("REF-ID: test://session") == true)
        XCTAssertEqual(item["content"], .string(content))
    }

    func testNewRepresentationDoesNotReimportUnchangedArchiveOrCopy() async throws {
        let s = try setup()
        _ = try prepareDialogue(s)
        installDocument(s, id: "source:project:repo:note", text: try String(contentsOf: s.text, encoding: .utf8))
        await s.vm.prepareSend()
        XCTAssertNil(s.vm.confirmation)
        XCTAssertEqual(state(s.vm)["state"] as? String, "current")
        _ = try prepareDialogue(s, copy: true)
        await s.vm.prepareSend()
        XCTAssertNil(s.vm.confirmation)
        XCTAssertEqual(state(s.vm)["locked"] as? Bool, true)
        XCTAssertTrue(s.transport.requests.allSatisfy { $0.method == "GET" })
    }

    private func corrected(_ s: Setup, conflict: Bool = false, retired: Bool = false) throws -> String {
        let id = UUID().uuidString, fact = UUID().uuidString
        let root = s.root.appendingPathComponent("collection/.corrections")
        try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
        try Data().write(to: root.appendingPathComponent(".lock"))
        let corrected = retired ? "initial" : "corrected", state = retired ? "invalidated" : "valid"
        let row: [String: Any] = ["id":id, "memory_id":fact, "document_id":"test", "server":"http://127.0.0.1:8888",
            "agent":"example", "bank":testBank, "status":"applied", "before":["text":"initial","state":"valid"],
            "after":["text":corrected,"state":state], "reason":"Test", "quote":"Source"]
        try JSONSerialization.data(withJSONObject: row).write(to: root.appendingPathComponent(id + ".json"))
        let path = "\(bankPath)/memories/\(fact)"
        s.transport.on("GET", "\(bankPath)/config", json: #"{"bank_id":"\#(testBank)","config":{"enable_auto_consolidation":false},"overrides":{}}"#)
        s.transport.on("GET", path) { _ in
            let done = !s.server.docs.isEmpty
            let text = conflict ? "newer" : done ? "initial" : corrected
            return .json(#"{"type":"world","id":"\#(fact)","document_id":"test","text":"\#(text)","state":"\#(done ? "valid" : state)"}"#)
        }
        s.transport.on("PATCH", path) { _ in
            s.server.docs = [DocumentListItem(id: "patched")]
            return .json("{}")
        }
        return id
    }

    func testUndoIsConfirmedVerifiedAndDoesNotOverwriteAnotherEdit() async throws {
        for conflict in [false, true] {
            for retired in [false, true] {
                let s = try setup()
                let id = try corrected(s, conflict: conflict, retired: retired)
                await s.vm.refresh()
                XCTAssertEqual(s.vm.corrections.count, 1)
                s.vm.requestUndoCorrection(id)
                let approval = try XCTUnwrap(s.vm.confirmation)
                XCTAssertTrue(s.transport.requests.allSatisfy { $0.method == "GET" })
                await approval.perform()
                await approval.perform()
                let edits = s.transport.requests.filter { $0.method == "PATCH" }
                XCTAssertEqual(edits.count, conflict ? 0 : 1)
                if !conflict {
                    XCTAssertEqual(edits.first?.bodyJSON?[retired ? "state" : "text"], .string(retired ? "valid" : "initial"))
                }
                XCTAssertEqual(s.vm.corrections.first?["status"] as? String, conflict ? "applied" : "undone")
                XCTAssertFalse(s.transport.requests.contains { ["DELETE", "POST"].contains($0.method) })
            }
        }
    }
}
