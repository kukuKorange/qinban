import CoreImage.CIFilterBuiltins
import Network
import SwiftUI
import SystemConfiguration

// Listener setup and published UI state belong to the main thread.
// Connections, pairing, and ordered note delivery share a separate serial queue.
final class Bridge: ObservableObject {
  static let shared = Bridge(pairingURL: FileManager.default.urls(
    for: .applicationSupportDirectory, in: .userDomainMask
  ).first?.appendingPathComponent("local.qinban.studio/pairing"))
  @Published var ready = false
  @Published var clients = 0
  @Published var error = ""
  @Published var address = ""
  @Published private(set) var pairingWarning = ""
  @Published private(set) var host = ""
  @Published var useIP = false
  private let coach: CoachService
  private let pairingURL: URL?
  private var secret: String

  // Only the installed app passes its own storage URL. Test bridges use
  // either a temporary directory or an in-memory pairing.
  init(pairingURL: URL? = nil, coach: CoachService = CoachService()) {
    self.coach = coach
    self.pairingURL = pairingURL
    if let url = pairingURL, let data = try? Data(contentsOf: url),
      let value = UUID(uuidString: String(decoding: data, as: UTF8.self)) {
      secret = value.uuidString
    } else {
      secret = UUID().uuidString
      do { try save(secret) }
      catch { pairingWarning = "配对未能保存，下次启动需重新配对。" }
    }
  }

  private func save(_ value: String) throws {
    guard let url = pairingURL else { return }
    let fm = FileManager.default
    try fm.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true,
      attributes: [.posixPermissions: 0o700])
    try Data(value.utf8).write(to: url, options: .atomic)
    try fm.setAttributes([.posixPermissions: 0o600], ofItemAtPath: url.path)
  }

  func resetPairing() {
    let next = UUID().uuidString
    do { try save(next) }
    catch {
      pairingWarning = "无法保存新配对码，请检查 Mac 的存储权限。"
      return
    }
    io.sync {
      secret = next
      for id in subscribers {
        if let c = connections.removeValue(forKey: id) { reject(c) }
      }
      subscribers.removeAll()
    }
    pairingWarning = ""
    clients = 0
  }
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
  var local: String { "http://127.0.0.1:8787/#" + io.sync { secret } }
  var webAddress: String { "http://" + (useIP || host.isEmpty ? address : host) + ":8787/" }
  var link: String { webAddress + "#" + io.sync { secret } }

  func refreshAddress() {
    host = (SCDynamicStoreCopyLocalHostName(nil) as String?).map { $0 + ".local" } ?? ""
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
      where ["js", "html", "css", "svg", "webp"].contains(file.pathExtension) {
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
      ws.maximumMessageSize = 8192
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
            "svg": "image/svg+xml", "webp": "image/webp",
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
  private func reject(_ c: NWConnection) {
    let meta = NWProtocolWebSocket.Metadata(opcode: .close)
    meta.closeCode = .protocolCode(.policyViolation)
    let ctx = NWConnection.ContentContext(identifier: "rejected", metadata: [meta])
    c.send(content: Data(), contentContext: ctx, isComplete: true,
      completion: .contentProcessed { _ in c.cancel() })
  }
  private func readMessage(_ id: UUID, _ c: NWConnection) {
    c.receiveMessage { data, ctx, _, err in
      guard self.connections[id] === c else { return }
      let meta =
        ctx?.protocolMetadata(definition: NWProtocolWebSocket.definition)
        as? NWProtocolWebSocket.Metadata
      guard err == nil, meta?.opcode != .close, let data = data else {
        c.cancel()
        return
      }
      if !self.subscribers.contains(id) {
        guard data == Data(self.secret.utf8) else {
          self.reject(c)
          return
        }
        self.subscribers.insert(id)
        self.updateClients()
        self.send(c, Data((self.online ? "[0,1,0]" : "[0,0,0]").utf8))
      } else if data == Data("ping".utf8) {
        self.send(c, Data("[1,0,0]".utf8))
      } else if let input = try? JSONDecoder().decode(CoachRequest.self, from:data) {
        self.coach.handle(input) { [weak self] result in
          guard let self, let payload = try? JSONEncoder().encode(result) else { return }
          self.io.async {
            guard self.subscribers.contains(id), self.connections[id] === c else { return }
            self.send(c, payload)
          }
        }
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
  @State private var confirmingReset = false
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
        Text("首次扫码后收藏网页，以后直接打开。\n保持 Mac 唤醒并连接同一 Wi-Fi。").multilineTextAlignment(.center)
        Text(bridge.webAddress).font(.caption.monospaced()).textSelection(.enabled)
        if !bridge.host.isEmpty {
          Toggle("本地名称打不开时改用 IP 地址", isOn: $bridge.useIP).font(.caption)
        }
        Button("复制配对链接") {
          NSPasteboard.general.clearContents()
          NSPasteboard.general.setString(bridge.link, forType: .string)
        }
        Text("已连接 \(bridge.clients) 个网页  ·  支持自动重连").foregroundStyle(.secondary)
        if !bridge.pairingWarning.isEmpty { Text(bridge.pairingWarning).foregroundStyle(.orange) }
        Button("重置所有配对", role: .destructive) { confirmingReset = true }
          .alert("重置所有配对？", isPresented: $confirmingReset) {
            Button("取消", role: .cancel) {}
            Button("重置", role: .destructive) { bridge.resetPairing() }
          } message: {
            Text("所有网页都会断开，旧链接失效。之后需要用新二维码或配对链接重新连接。")
          }
      } else {
        Text(bridge.error.isEmpty ? "请检查 Mac 的网络连接" : bridge.error)
        Button("刷新地址") { bridge.refreshAddress() }
      }
    }.padding(22).frame(width: 320).onAppear { bridge.refreshAddress() }
  }
}
