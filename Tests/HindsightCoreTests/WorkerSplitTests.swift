import Foundation
import HindsightAPI
import HindsightTestSupport
import XCTest

@testable import HindsightCore

/// Worker séparé : l'API annonce `worker: false` (`HINDSIGHT_API_WORKER_ENABLED=false`) pendant qu'un processus
/// `hindsight-worker` dédié traite la file. L'alerte « worker arrêté » ne doit paraître que si la file attend vraiment.
@MainActor
final class WorkerSplitTests: XCTestCase {
    func pause(worker: Bool?, queue: (pending: Int, processing: Int)?) -> PauseController {
        let c = PauseController(
            settings: InMemorySettingsStore(), client: { makeClient(MockTransport()) }, banks: { [testBank] },
            server: { "http://s1" }, automaticSweeping: false)
        c.workerEnabled = { worker }
        c.queueActivity = { queue }
        return c
    }

    func testWorkerFlagAloneDecidesUntilTheQueueIsRead() {
        XCTAssertTrue(pause(worker: false, queue: nil).serverWorkerOff, "file pas encore relevée : le drapeau fait foi")
        XCTAssertFalse(pause(worker: true, queue: nil).serverWorkerOff)
        XCTAssertFalse(pause(worker: nil, queue: nil).serverWorkerOff, "serveur injoignable : pas d'alerte")
    }

    func testOperationInProgressProvesASeparateWorker() {
        XCTAssertFalse(pause(worker: false, queue: (pending: 12, processing: 3)).serverWorkerOff)
    }

    func testEmptyQueueHasNothingWaiting() {
        XCTAssertFalse(pause(worker: false, queue: (pending: 0, processing: 0)).serverWorkerOff)
    }

    func testPendingWorkWithNothingRunningStillWarns() {
        XCTAssertTrue(pause(worker: false, queue: (pending: 4, processing: 0)).serverWorkerOff)
        XCTAssertFalse(pause(worker: true, queue: (pending: 4, processing: 0)).serverWorkerOff, "worker intégré actif")
    }

    func testQueueTotalsComeFromTheLastReadableQueuePoll() async {
        let t = MockTransport()
        t.on("GET", "\(bankPath)/operations") { req in
            let total = req.queryValue("status") == "processing" ? 2 : 7
            return .json(#"{"bank_id":"b","total":\#(total),"limit":1,"offset":0,"operations":[]}"#)
        }
        let monitor = ConsumptionMonitor(
            settings: InMemorySettingsStore(), client: { makeClient(t) }, banks: { [testBank] }, ledger: nil,
            prices: { .defaults })
        XCTAssertNil(monitor.queueTotals, "aucun relevé")
        await monitor.pollQueues(banks: [testBank], client: makeClient(t))
        XCTAssertEqual(monitor.queueTotals?.pending, 7)
        XCTAssertEqual(monitor.queueTotals?.processing, 2)

        let failing = MockTransport()
        failing.on("GET", "\(bankPath)/operations", json: #"{"detail":"indisponible"}"#, status: 503)
        await monitor.pollQueues(banks: [testBank], client: makeClient(failing))
        XCTAssertNil(monitor.queueTotals, "aucune banque lisible : file inconnue, pas une file vide")
    }
}
