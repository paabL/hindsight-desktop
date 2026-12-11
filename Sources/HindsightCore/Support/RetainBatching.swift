import HindsightAPI

/// Hindsight accepts only one extraction strategy per client-supplied operation ID.
public enum RetainBatching {
    /// Keep one open batch per strategy, in order of first appearance. An oversized item travels alone.
    public static func batches(_ items: [(item: MemoryItem, bytes: Int)], byteLimit: Int, itemLimit: Int) -> [[MemoryItem]] {
        var result: [[MemoryItem]] = []
        var open: [String?: (index: Int, bytes: Int)] = [:]
        for (item, bytes) in items {
            if let batch = open[item.strategy], result[batch.index].count < itemLimit, batch.bytes + bytes <= byteLimit {
                result[batch.index].append(item)
                open[item.strategy] = (batch.index, batch.bytes + bytes)
            } else {
                open[item.strategy] = (result.count, bytes)
                result.append([item])
            }
        }
        return result
    }
}
