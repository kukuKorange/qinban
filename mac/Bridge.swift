import CoreImage.CIFilterBuiltins
import Network
import SwiftUI

// Listener setup and published UI state belong to the main thread.
// Connections, pairing, and ordered note delivery share a separate serial queue.
final class Bridge: ObservableObject {
  static let shared = Bridge()
  @Published var ready = false
  @Published var clients = 0
  @Published var error = ""
  @Published var address = ""
  private let secret = UUID().uuidString
  private var servers: [NWListener] = []
  private var active = Set<Int>()
  private let io = DispatchQueue(label: "local.qinban.transport", qos: .userInteractive)
  private var connections: [UUID: NWConnection] = [:]
  private var subscribers = Set<UUID>()
  private var online = false
  private var files = [String: URL]()
  private var library = [String: URL]()
  private var catalog = [[String: String]]()
  private func loadCatalog(_ root: URL) {
    let directory = root.deletingLastPathComponent().appendingPathComponent("Practice")
    guard
      let entries = try? FileManager.default.contentsOfDirectory(
        at: directory,
        includingPropertiesForKeys: [.isRegularFileKey, .isSymbolicLinkKey, .fileSizeKey],
        options: .skipsHiddenFiles)
    else { return }
    for file in entries.sorted(by: { $0.lastPathComponent < $1.lastPathComponent }) {
      guard ["mid", "midi", "musicxml", "mxl", "xml"].contains(file.pathExtension.lowercased()),
        let info = try? file.resourceValues(forKeys: [
          .isRegularFileKey, .isSymbolicLinkKey, .fileSizeKey,
        ]),
        info.isRegularFile == true, info.isSymbolicLink != true,
        (info.fileSize ?? 0) <= 8 * 1024 * 1024
      else { continue }
      let path = "/practice/" + String(catalog.count)
      library[path] = file
      catalog.append(["name": file.lastPathComponent, "path": path])
    }
  }
  var local: String { "http://127.0.0.1:8787/#" + secret }
  var link: String { "http://" + address + ":8787/#" + secret }

  func refreshAddress() {
    var list: UnsafeMutablePointer<ifaddrs>?
    guard getifaddrs(&list) == 0 else { return }
    defer { freeifaddrs(list) }
    var ips: [String: String] = [:]
    var it = list
    while let item = it?.pointee {
      it = item.ifa_next
      let name = String(cString: item.ifa_name)
      guard name.hasPrefix("en"), let sa = item.ifa_addr, sa.pointee.sa_family == AF_INET else {
        continue
      }
      var buf = [CChar](repeating: 0, count: Int(NI_MAXHOST))
      if getnameinfo(
        sa, socklen_t(sa.pointee.sa_len), &buf, socklen_t(buf.count), nil, 0, NI_NUMERICHOST) == 0
      {
        let ip = String(cString: buf)
        if !ip.hasPrefix("169.254.") { ips[name] = ip }
      }
    }
    address = ips.sorted { $0.key < $1.key }.first?.value ?? ""
  }
  func start(root: URL? = Bundle.main.resourceURL?.appendingPathComponent("web")) {
    guard servers.isEmpty, let root = root else { return }
    refreshAddress()
    loadCatalog(root)
    if let items = FileManager.default.enumerator(at: root, includingPropertiesForKeys: nil) {
      for case let file as URL in items
      where ["js", "html", "css", "svg"].contains(file.pathExtension) {
        files[String(file.path.dropFirst(root.path.count))] = file
      }
    }
    do {
      let tcp = NWProtocolTCP.Options()
      tcp.noDelay = true
      let params = NWParameters(tls: nil, tcp: tcp)
      params.serviceClass = .responsiveData
      let ws = NWProtocolWebSocket.Options()
      ws.autoReplyPing = true
      ws.maximumMessageSize = 512
      params.defaultProtocolStack.applicationProtocols.insert(ws, at: 0)
      servers = [try NWListener(using: .tcp, on: 8787), try NWListener(using: params, on: 8788)]
      for (index, server) in servers.enumerated() {
        server.stateUpdateHandler = { state in
          switch state {
          case .ready: self.active.insert(index)
          case .failed(let e):
            self.error = e.localizedDescription
            self.active.remove(index)
          default: self.active.remove(index)
          }
          self.ready = self.active.count == 2
        }
        server.newConnectionHandler = { connection in
          self.io.async { self.accept(connection, websocket: index == 1) }
        }
        server.start(queue: .main)
      }
    } catch { self.error = error.localizedDescription }
  }
  private func accept(_ c: NWConnection, websocket: Bool) {
    guard connections.count < 32 else {
      c.cancel()
      return
    }
    let id = UUID()
    connections[id] = c
    c.stateUpdateHandler = { [weak self] state in
      switch state {
      case .cancelled, .failed:
        guard let self else { return }
        self.connections[id] = nil
        if self.subscribers.remove(id) != nil { self.updateClients() }
      default: break
      }
    }
    c.start(queue: io)
    io.asyncAfter(deadline: .now() + 8) { [weak c] in
      if !self.subscribers.contains(id) { c?.cancel() }
    }
    if websocket { readMessage(id, c) } else { readHTTP(c, Data()) }
  }
  private func updateClients() {
    let count = subscribers.count
    DispatchQueue.main.async { self.clients = count }
  }
  private func readHTTP(_ c: NWConnection, _ prefix: Data) {
    c.receive(minimumIncompleteLength: 1, maximumLength: 8192) { data, _, end, error in
      guard let data = data, error == nil, prefix.count + data.count <= 16384 else {
        c.cancel()
        return
      }
      let bytes = prefix + data
      let req = String(decoding: bytes, as: UTF8.self)
      guard req.contains("\r\n\r\n") else {
        if end { c.cancel() } else { self.readHTTP(c, bytes) }
        return
      }
      let line = req.prefix(while: { $0 != "\r\n" }).split(separator: " ")
      guard line.count >= 2, line[0] == "GET" else {
        c.cancel()
        return
      }
      let path = String(line[1].prefix(while: { $0 != "?" }))
      // Private files have no public URL and are never part of the Vite build.
      let paired = req.components(separatedBy: "\r\n").contains { field in
        let pair = field.split(separator: ":", maxSplits: 1)
        return pair.count == 2 && pair[0].lowercased() == "authorization"
          && pair[1].trimmingCharacters(in: .whitespaces) == "Bearer " + self.secret
      }
      let file =
        self.files[path == "/" ? "/index.html" : path] ?? (paired ? self.library[path] : nil)
      // Loading a score or the web bundle must not hold up MIDI sends.
      DispatchQueue.global(qos: .userInitiated).async {
        let body: Data?
        if paired && path == "/practice" {
          body = try? JSONEncoder().encode(self.catalog)
        } else {
          body = file.flatMap { try? Data(contentsOf: $0, options: .mappedIfSafe) }
        }
        let mime =
          path == "/practice"
          ? "application/json"
          : [
            "html": "text/html; charset=utf-8", "css": "text/css", "js": "application/javascript",
            "svg": "image/svg+xml",
          ][file?.pathExtension ?? ""] ?? "application/octet-stream"
        let status = body == nil ? "404 Not Found" : "200 OK"
        let header =
          "HTTP/1.1 \(status)\r\nContent-Type: \(mime)\r\nContent-Length: \(body?.count ?? 0)\r\nConnection: close\r\nReferrer-Policy: no-referrer\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\n\r\n"
        c.send(
          content: Data(header.utf8) + (body ?? Data()),
          completion: .contentProcessed { _ in c.cancel() })
      }
    }
  }
  private func readMessage(_ id: UUID, _ c: NWConnection) {
    c.receiveMessage { data, ctx, _, err in
      let meta =
        ctx?.protocolMetadata(definition: NWProtocolWebSocket.definition)
        as? NWProtocolWebSocket.Metadata
      guard err == nil, meta?.opcode != .close, let data = data else {
        c.cancel()
        return
      }
      if !self.subscribers.contains(id) {
        guard data == Data(self.secret.utf8) else {
          c.cancel()
          return
        }
        self.subscribers.insert(id)
        self.updateClients()
        self.send(c, Data((self.online ? "[0,1,0]" : "[0,0,0]").utf8))
      } else if data == Data("ping".utf8) {
        self.send(c, Data("[1,0,0]".utf8))
      }
      self.readMessage(id, c)
    }
  }
  private func send(_ c: NWConnection, _ payload: Data) {
    let meta = NWProtocolWebSocket.Metadata(opcode: .text)
    let ctx = NWConnection.ContentContext(identifier: "midi", metadata: [meta])
    c.send(
      content: payload, contentContext: ctx, isComplete: true,
      completion: .contentProcessed { err in if err != nil { c.cancel() } })
  }
  func notify(_ t: Int, _ n: Int, _ v: Int) {
    io.async {
      if t == 0 { self.online = n == 1 }
      guard !self.subscribers.isEmpty else { return }
      let payload = Data("[\(t),\(n),\(v)]".utf8)
      for id in self.subscribers {
        if let c = self.connections[id] { self.send(c, payload) }
      }
    }
  }
}

struct ConnectPanel: View {
  @ObservedObject var bridge = Bridge.shared
  var code: NSImage? {
    let filter = CIFilter.qrCodeGenerator()
    filter.message = Data(bridge.link.utf8)
    guard let img = filter.outputImage?.transformed(by: CGAffineTransform(scaleX: 6, y: 6)),
      let cg = CIContext().createCGImage(img, from: img.extent)
    else { return nil }
    return NSImage(cgImage: cg, size: NSSize(width: 192, height: 192))
  }
  var body: some View {
    VStack(spacing: 14) {
      Text("在 iPad 上练习").font(.title2.bold())
      if bridge.ready && !bridge.address.isEmpty, let image = code {
        Image(nsImage: image).interpolation(.none).padding(16).background(.white).cornerRadius(12)
        Text("同一 Wi-Fi 下，用 iPad 相机扫码打开。\n保持 Mac 唤醒并运行琴伴。").multilineTextAlignment(.center)
        Button("复制配对链接") {
          NSPasteboard.general.clearContents()
          NSPasteboard.general.setString(bridge.link, forType: .string)
        }
        Text("已连接 \(bridge.clients) 个网页  ·  重启后需重新扫码").foregroundStyle(.secondary)
      } else {
        Text(bridge.error.isEmpty ? "请检查 Mac 的网络连接" : bridge.error)
        Button("刷新地址") { bridge.refreshAddress() }
      }
    }.padding(22).frame(width: 320).onAppear { bridge.refreshAddress() }
  }
}
