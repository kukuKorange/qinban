import Foundation

// Integration fixture only. It is never linked into the Mac app.
@main struct BridgeFixture {
  static func main() {
    let storage = ProcessInfo.processInfo.environment["TEST_PAIRING_FILE"].map { URL(fileURLWithPath: $0) }
    let server = Bridge(pairingURL: storage, coach: MockCoach.service())
    server.start(
      root: URL(fileURLWithPath: FileManager.default.currentDirectoryPath).appendingPathComponent(
        ProcessInfo.processInfo.environment["TEST_WEB_ROOT"] ?? "dist"))
    DispatchQueue.global().async {
      DispatchQueue.main.async {
        print(server.local)
        fflush(stdout)
      }
      while let line = readLine() {
        if line == "reset" {
          DispatchQueue.main.async {
            server.resetPairing()
            print(server.local)
            fflush(stdout)
          }
          continue
        }
        if line == "busy" {
          DispatchQueue.main.async {
            print("busy")
            fflush(stdout)
            Thread.sleep(forTimeInterval: 0.5)
          }
          continue
        }
        let fields = line.split(separator: " ").compactMap { Int($0) }
        if fields.count == 3 {
          server.notify(fields[0], fields[1], fields[2])
        }
      }
      exit(0)
    }
    RunLoop.main.run()
  }
}
