import Foundation

// Monotonic uptime excludes sleep. An acknowledged meter never clears a pending catalog read.
struct PanelWait {
    static let libraryLimit:TimeInterval = 45
    var meter: TimeInterval?
    var library: TimeInterval?

    func expired(at now: TimeInterval, cold: Bool, failures: Int) -> Bool {
        let timeout = min(120, (cold || library != nil ? Self.libraryLimit : 20.0) * Double(1 << min(3, failures)))
        return now - (meter ?? now) >= timeout || now - (library ?? now) >= timeout
    }
}

// One decoder per panel-activity process. Only inspect new bytes for line ends.
struct PanelStream<Snapshot: Decodable> {
    enum Event {
        case library(Data)
        case sessionsChanged
        case meter(Snapshot?) // A duplicate or invalid frame still acknowledges the poll.
    }

    private var partial = Data()
    private var previous: Data?
    private let decoder = JSONDecoder()

    mutating func consume(_ bytes: Data, receive: (Event) -> Void) {
        var start = bytes.startIndex
        while let end = bytes[start...].firstIndex(of: 10) {
            let frame: Data
            if partial.isEmpty {
                frame = bytes[start..<end]
            } else {
                partial.append(bytes[start..<end])
                frame = partial
                partial = Data()
            }
            start = end + 1
            if frame.elementsEqual("sessions-changed".utf8) {
                receive(.sessionsChanged)
            } else if frame.starts(with: "library\t".utf8) {
                receive(.library(Data(frame.dropFirst(8))))
            } else if previous != frame, let snapshot = try? decoder.decode(Snapshot.self, from: frame) {
                // Copy a short slice so it cannot retain a coalesced library reply.
                previous = Data(frame)
                receive(.meter(snapshot))
            } else {
                receive(.meter(nil))
            }
        }
        if start < bytes.endIndex { partial.append(bytes[start...]) }
    }
}
