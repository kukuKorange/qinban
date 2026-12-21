import Foundation

// Integration fixture only. It is never linked into the Mac app.
@main struct BridgeFixture {
  static func main() {
    let server = Bridge.shared
    server.start(
      root: URL(fileURLWithPath: FileManager.default.currentDirectoryPath).appendingPathComponent(
        ProcessInfo.processInfo.environment["TEST_WEB_ROOT"] ?? "dist"))
    DispatchQueue.global().async {
      DispatchQueue.main.async {
        print(server.local)
        fflush(stdout)
      }
      while let line = readLine() {
        let fields = line.split(separator: " ").compactMap { Int($0) }
        if fields.count == 3 {
          DispatchQueue.main.async { server.notify(fields[0], fields[1], fields[2]) }
        }
      }
      exit(0)
    }
    RunLoop.main.run()
  }
}
