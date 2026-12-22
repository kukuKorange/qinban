import Foundation

// Only linked into the integration fixture. Intercept every outgoing request.
final class MockCoach: URLProtocol {
  override class func canInit(with request: URLRequest) -> Bool { true }
  override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
  override func stopLoading() {}
  override func startLoading() {
    let url = request.url!
    precondition(url.absoluteString == "https://api.deepseek.com/chat/completions")
    precondition(request.value(forHTTPHeaderField: "Authorization") == "Bearer mock-key-only")
    precondition(request.httpMethod == "POST")
    var data = request.httpBody ?? Data()
    if data.isEmpty, let stream = request.httpBodyStream {
      stream.open()
      defer { stream.close() }
      var chunk = [UInt8](repeating: 0, count: 4096)
      while true {
        let n = stream.read(&chunk, maxLength: chunk.count)
        if n <= 0 { break }
        data.append(contentsOf: chunk.prefix(n))
      }
    }
    let body = try! JSONSerialization.jsonObject(with: data) as! [String: Any]
    precondition(body["model"] as? String == "deepseek-flash")
    let messages = body["messages"] as! [[String: String]]
    precondition(messages.count == 2 && messages.first?["role"] == "system")
    let content = messages[1]["content"]!
    let summary = try! JSONDecoder().decode(PracticeSummary.self, from: Data(content.utf8))
    precondition(!content.contains("title") && !content.contains("strokes"))
    precondition(summary.overall.matched >= 1)
    let status = Int(ProcessInfo.processInfo.environment["MOCK_COACH"] ?? "") ?? 200
    let response = HTTPURLResponse(
      url: url, statusCode: status, httpVersion: "HTTP/1.1", headerFields: nil)!
    let result = [
      "choices": [["message": ["content": "模拟接口已收到练习统计，匹配音共 \(summary.overall.matched) 个。"]]]
    ]
    client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
    client?.urlProtocol(self, didLoad: try! JSONSerialization.data(withJSONObject: result))
    client?.urlProtocolDidFinishLoading(self)
  }
  static func service() -> CoachService {
    let config = URLSessionConfiguration.ephemeral
    config.protocolClasses = [MockCoach.self]
    let withKey = ProcessInfo.processInfo.environment["MOCK_COACH"] != nil
    return CoachService(key: { withKey ? "mock-key-only" : nil }, configuration: config)
  }
}
