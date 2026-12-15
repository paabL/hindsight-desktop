import Foundation

/// A read-only, local view. Never resolve paths supplied by an event or send a transcript to the UI.
public struct AgentImpact: Encodable, Sendable {
    public let bank: String
    public var events: [Event] = []
    public var limited = false
    public var unsupported = false

    public struct Event: Codable, Sendable {
        public var id, kind, ts, harness: String
        public var reason, bankState, localState, page, title, detail, evidence, outcome, thread: String?
        public var ms, bankMs, localMs: Int?
        public var credited, proposal, contextual, hint: Bool?
        public var origin, precedent: String?
        public var line: Int?
        public var cited: [String]?
        public var sources, local, calls, matched: [String]?
    }

    public static func read(bank: String, server: URL, collections: [URL], home: URL = FileManager.default.homeDirectoryForCurrentUser) -> Self {
        var report = Self(bank: bank)
        guard ["http://127.0.0.1:8888", "http://localhost:8888", "http://localhost:8888/", "http://127.0.0.1:8888/"].contains(server.absoluteString) else {
            report.unsupported = true
            return report
        }
        let dir = home.appendingPathComponent(".hindsight/coding-agents-logs")
        let decoder = JSONDecoder()
        var first: String?
        let cutoff = ISO8601DateFormatter().string(from: Date().addingTimeInterval(-32 * 86400))
        for name in ["impact.jsonl.1", "impact.jsonl", "diag.jsonl", "usage.jsonl"] {
            let url = dir.appendingPathComponent(name)
            guard Self.regular(url), let input = try? FileHandle(forReadingFrom: url) else { continue }
            defer { try? input.close() }
            let limit: UInt64 = 4 * 1024 * 1024
            guard let size = try? input.seekToEnd() else { continue }
            let start = size > limit ? size - limit : 0
            if start > 0 { report.limited = true }
            guard (try? input.seek(toOffset: start)) != nil, let data = try? input.read(upToCount: Int(limit)) else { continue }
            let lines = data.split(separator: 10).dropFirst(start > 0 ? 1 : 0)
            for line in lines where line.count < 16384 {
                guard let row = try? JSONSerialization.jsonObject(with: line) as? [String: Any],
                      row["bank"] as? String == bank, let ts = row["ts"] as? String, ts >= cutoff,
                      let agent = row["harness"] as? String else { continue }
                if name.hasPrefix("impact.") {
                    guard let event = try? decoder.decode(Event.self, from: line),
                          ["recall","usage","review"].contains(event.kind), !event.id.isEmpty else { continue }
                    if event.kind == "recall", first == nil || ts < first! { first = ts }
                    report.events.append(event)
                } else if name == "diag.jsonl" {
                    guard row["event"] as? String == "turn_recall", let reason = row["reason"] as? String,
                          first.map({ ts < $0 }) ?? true, ["quiet","unavailable","delivered"].contains(reason) else { continue }
                    report.events.append(Event(id: "legacy-\(agent)-\(ts)", kind: "recall", ts: ts, harness: agent, reason: reason, ms: row["ms"] as? Int))
                } else if first.map({ ts < $0 }) ?? true, let session = row["session"] as? String, let turn = row["turn"] as? Int {
                    let key = SHA256.hex(Data(session.utf8)).prefix(24)
                    let calls = row["calls"] as? [String] ?? []
                    let credited = row["credited"] as? Bool == true
                    guard credited || !calls.isEmpty else { continue }
                    report.events.append(Event(id: "usage-\(agent)-\(key)-\(turn)", kind: "usage", ts: ts, harness: agent, credited: credited, calls: calls))
                }
            }
        }
        for root in collections {
            let dir = root.resolvingSymlinksInPath().appendingPathComponent(".corrections")
            guard dir.resolvingSymlinksInPath().path == dir.path, let files = try? FileManager.default.contentsOfDirectory(at: dir, includingPropertiesForKeys: nil) else { continue }
            for url in files where url.pathExtension == "json" && Self.regular(url, max: 1024 * 1024) {
                guard let data = try? Data(contentsOf: url), let r = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
                      let id = r["id"] as? String, UUID(uuidString: id) != nil, url.lastPathComponent == id + ".json",
                      r["bank"] as? String == bank, r["server"] as? String == "http://127.0.0.1:8888",
                      let fact = r["memory_id"] as? String, UUID(uuidString: fact) != nil,
                      let status = r["status"] as? String, ["applied","undone"].contains(status),
                      let ts = r["created_at"] as? String else { continue }
                report.events.append(Event(id: id, kind: "correction", ts: r["undone_at"] as? String ?? ts,
                    harness: r["agent"] as? String ?? "agent", reason: r["action"] as? String,
                    detail: r["reason"] as? String, outcome: status, sources: [fact]))
            }
        }
        report.events.sort { $0.ts > $1.ts }
        if report.events.count > 5000 { report.events.removeLast(report.events.count - 5000); report.limited = true }
        return report
    }

    private static func regular(_ file: URL, max: Int = .max) -> Bool {
        guard let attrs = try? file.resourceValues(forKeys: [.isRegularFileKey,.isSymbolicLinkKey,.fileSizeKey]) else { return false }
        return attrs.isRegularFile == true && attrs.isSymbolicLink != true && (attrs.fileSize ?? 0) <= max
    }
}
