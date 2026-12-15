import XCTest
@testable import HindsightCore

final class AgentImpactTests: XCTestCase {
    func testSeparateBanksAndLegacyWithoutDoubleCounting() throws {
        let home = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: home) }
        let dir = home.appendingPathComponent(".hindsight/coding-agents-logs")
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        let ts = ISO8601DateFormatter().string(from: Date())
        let old = ISO8601DateFormatter().string(from: Date().addingTimeInterval(-600))
        let server = URL(string: "http://localhost:8888")!
        let body = """
        {"bank":"other","ts":"\(ts)","harness":"test","id":"hidden","kind":"usage"}
        {"bank":"test","ts":"\(ts)","harness":"test","id":"same","kind":"recall","reason":"delivered","sources":["id1"],"origin":"earlier","hint":true,"contextual":true,"precedent":"report.md","line":7,"prompt":"excluded"}
        {"bank":"test","ts":"\(ts)","harness":"test","id":"same","kind":"usage","calls":["reflect"],"credited":true}
        {broken
        """
        try Data(body.utf8).write(to: dir.appendingPathComponent("impact.jsonl"))
        let diag = [ts,old].map { #"{"bank":"test","ts":"\#($0)","harness":"test","event":"turn_recall","reason":"quiet"}"# }.joined(separator:"\n")
        try Data(diag.utf8).write(to:dir.appendingPathComponent("diag.jsonl"))
        let usage = #"{"bank":"test","ts":"\#(old)","harness":"test","session":"excluded","turn":4,"calls":["reflect"]}"#
        try Data(usage.utf8).write(to: dir.appendingPathComponent("usage.jsonl"))
        let c = home.resolvingSymlinksInPath().appendingPathComponent(".corrections")
        try FileManager.default.createDirectory(at: c, withIntermediateDirectories: true)
        let key = UUID().uuidString
        let receipt = #"{"id":"\#(key)","bank":"test","memory_id":"\#(UUID().uuidString)","status":"undone","created_at":"\#(ts)","server":"http://127.0.0.1:8888"}"#
        try Data(receipt.utf8).write(to:c.appendingPathComponent(key+".json"))
        let r = AgentImpact.read(bank:"test",server:server,collections:[home],home:home)
        let linked = try XCTUnwrap(r.events.first { $0.origin == "earlier" })
        XCTAssertEqual(linked.hint, true)
        XCTAssertEqual(linked.contextual, true)
        XCTAssertEqual(linked.precedent, "report.md")
        XCTAssertEqual(linked.line, 7)
        XCTAssertEqual(r.events.count,5)
        XCTAssertEqual(r.events.filter{$0.kind=="recall"}.count,2)
        XCTAssertEqual(r.events.first{$0.kind=="correction"}?.outcome,"undone")
        XCTAssertFalse(String(decoding: try JSONEncoder().encode(r),as:UTF8.self).contains("excluded"))
        XCTAssertTrue(AgentImpact.read(bank:"test",server:URL(string:"https://example.org")!,collections:[home],home:home).events.isEmpty)
    }
}
