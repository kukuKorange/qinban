import Foundation
import Security
import SwiftUI

// The key never crosses the pairing connection or enters the web bundle.
enum CoachKey {
  private static var query: [String: Any] {
    [
      kSecClass as String: kSecClassGenericPassword,
      kSecAttrService as String: "local.qinban.studio.deepseek",
      kSecAttrAccount as String: "api-key",
    ]
  }
  static func read() -> String? {
    var q = query
    q[kSecReturnData as String] = true
    var item: CFTypeRef?
    guard SecItemCopyMatching(q as CFDictionary, &item) == errSecSuccess,
      let data = item as? Data
    else { return nil }
    return String(data: data, encoding: .utf8)
  }
  static func save(_ key: String) -> Bool {
    let values = [kSecValueData as String: Data(key.utf8)]
    let result = SecItemUpdate(query as CFDictionary, values as CFDictionary)
    if result == errSecItemNotFound {
      var q = query
      q[kSecValueData as String] = Data(key.utf8)
      q[kSecAttrAccessible as String] = kSecAttrAccessibleWhenUnlockedThisDeviceOnly
      return SecItemAdd(q as CFDictionary, nil) == errSecSuccess
    }
    return result == errSecSuccess
  }
  static func remove() -> Bool {
    let result = SecItemDelete(query as CFDictionary)
    return result == errSecSuccess || result == errSecItemNotFound
  }
}

struct CoachSettings: View {
  @State private var key = ""
  @State private var configured = false
  @State private var notice = ""
  @State private var confirm = false
  var body: some View {
    VStack(alignment: .leading, spacing: 14) {
      Text("AI 钢琴老师").font(.title2.bold())
      Text("DeepSeek Flash  ·  " + (configured ? "已保存密钥" : "未配置")).foregroundStyle(.secondary)
      SecureField(configured ? "输入新密钥以替换" : "DeepSeek API Key", text: $key)
        .textFieldStyle(.roundedBorder)
      Text("密钥保存在这台 Mac 的钥匙串中。已配对网页可请求点评或开启录制结束后自动点评，费用由你的 DeepSeek 账户承担。只发送练习统计，不发送曲名、曲谱和录音。")
        .font(.callout).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
      HStack {
        Link("获取 API Key", destination: URL(string: "https://platform.deepseek.com/api_keys")!)
        Spacer()
        if configured {
          Button("移除密钥", role: .destructive) { confirm = true }
            .alert("移除 DeepSeek 密钥？", isPresented: $confirm) {
              Button("取消", role: .cancel) {}
              Button("移除", role: .destructive) {
                if CoachKey.remove() {
                  configured = false
                  notice = "已移除密钥"
                  key = ""
                } else {
                  notice = "无法移除，请检查钥匙串权限。"
                }
              }
            }
        }
        Button("保存") {
          let value = key.trimmingCharacters(in: .whitespacesAndNewlines)
          guard !value.isEmpty, value.utf8.count <= 512,
            value.utf8.allSatisfy({ (33...126).contains($0) })
          else {
            notice = "请检查密钥，不能包含空格或换行。"
            return
          }
          if CoachKey.save(value) {
            key = ""
            configured = true
            notice = "密钥已保存。练习后在网页点「AI 点评」。"
          } else {
            notice = "保存失败，请检查钥匙串权限。"
          }
        }.disabled(key.isEmpty).buttonStyle(.borderedProminent)
      }
      if !notice.isEmpty { Text(notice).font(.callout) }
    }.padding(22).frame(width: 390).onAppear { configured = CoachKey.read() != nil }
  }
}

// Decode and re-encode a fixed numeric schema. Never forward client-supplied
// prompts, score metadata, API options or destination URLs.
struct PracticeMetrics: Codable {
  let bar, matched, wrong, missed, early, late, onBeat, pauses, midi: Int
  let meanAbsMs, softest, loudest, meanVelocity, leftVelocity, rightVelocity, velocitySD: Int?
  let releases, short, long, chords: Int
  let meanSpreadMs: Int?
}
struct PracticeSummary: Codable {
  let timed: Bool
  let demo: Bool?
  let bpm: Double
  let minBpm, maxBpm: Double?
  let part, intervals: Int
  let measuredBpm: Int?
  let overall: PracticeMetrics
  let bars: [PracticeMetrics]
}
struct CoachRequest: Decodable {
  let id: Int
  let summary: PracticeSummary?
}
struct CoachReply: Encodable {
  let id: Int
  var configured: Bool?
  var text: String?
  var error: String?
}

final class CoachService: NSObject, URLSessionTaskDelegate, @unchecked Sendable {
  private let key: () -> String?
  private let configuration: URLSessionConfiguration
  private let queue = DispatchQueue(label: "local.qinban.coach")
  private var running = false
  private var last = Date.distantPast
  init(
    key: @escaping () -> String? = CoachKey.read,
    configuration: URLSessionConfiguration = .ephemeral
  ) {
    self.key = key
    self.configuration = configuration
  }
  func urlSession(
    _ session: URLSession, task: URLSessionTask,
    willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest,
    completionHandler: @escaping (URLRequest?) -> Void
  ) { completionHandler(nil) }

  private static let prompt = """
    你是教中文初学者的钢琴老师，只根据本次统计写简短的课后指导。用第二人称、短段落和纯文本，约220至350字。
    先说一个有数据依据的观察，再按优先级讲节奏、触键力度或连贯性中最值得练的两点，最后给一项可马上做的分手练习，写明小节、起始 BPM、重复次数和达标标准。证据不足时说明需要怎样补录。不要臆造音符、曲名、力度表情、听感、踏板、指法或手型。避免空泛表扬和绝对化结论。
    overall 是总体，bar=0 表示全段。bars 是最多四个选出的小节，并非完整曲谱。part 为 0 双手、1 左手、2 右手，左右是谱面声部。matched 是匹配音，wrong 是额外错键。timed=true 是按时间练习，demo=true 表示学生随示范弹琴，统计仅来自学生按键，未跟奏的段落也可能出现漏音，请先询问是否只在听示范。bpm 为结束时实际速度，minBpm 和 maxBpm 表示本次实际速度范围，主动变速不算节奏不稳。early 抢拍、late 拖拍、onBeat 准拍、missed 漏音、meanAbsMs 为起音绝对偏差均值，设备和网络可能引入延迟。
    timed=false 是弹对才继续的跟弹，不能据此判断抢拍、拖拍或漏音，bpm 仅是设定值。measuredBpm 是根据相邻起音间隔和谱面拍距估算的中位速度，intervals 是样本数。pauses 表示按拍距折算后超过中位间隔 1.5 倍的次数，可能在找键。没有估计速度时不要评判跟弹时值。
    midi 为有效力度样本数。velocitySD 是至少四个力度样本的总体标准差，起伏也可能是有意的乐句设计。softest、loudest、meanVelocity、leftVelocity、rightVelocity 是 MIDI 力度 1 至 127，不代表分贝，零样本或固定值时不能评价力度控制。声部平均值不等同于旋律平衡。releases 是有目标时长的松键数，short 和 long 是低于 88% 或高于 112% 的次数，需考虑断奏和乐句。chords 为多键起音样本数，meanSpreadMs 为同组首末键落下间隔均值，可能包含琶音。缺失值代表无数据。
    """
  func handle(_ input: CoachRequest, reply: @escaping (CoachReply) -> Void) {
    queue.async {
      let id = input.id
      guard let summary = input.summary else {
        reply(CoachReply(id: id, configured: self.key() != nil))
        return
      }
      guard (3.75...330).contains(summary.bpm), (0...2).contains(summary.part),
        (1...4).contains(summary.bars.count), summary.overall.matched >= 0,
        summary.overall.matched > 0 || summary.overall.wrong > 0,
        let data = try? JSONEncoder().encode(summary)
      else {
        reply(CoachReply(id: id, error: "练习数据不足，请先弹几个音。"))
        return
      }
      guard !self.running, Date().timeIntervalSince(self.last) >= 4 else {
        reply(CoachReply(id: id, error: "正在处理点评，请稍后再试。"))
        return
      }
      guard let key = self.key(), !key.isEmpty else {
        reply(CoachReply(id: id, configured: false, error: "请在 Mac 琴伴的「AI 老师」中配置密钥。"))
        return
      }
      let body: [String: Any] = [
        "model": "deepseek-flash", "stream": false, "thinking": ["type": "disabled"],
        "max_tokens": 1000,
        "messages": [
          ["role": "system", "content": Self.prompt],
          ["role": "user", "content": String(decoding: data, as: UTF8.self)],
        ],
      ]
      var request = URLRequest(url: URL(string: "https://api.deepseek.com/chat/completions")!)
      request.httpMethod = "POST"
      request.timeoutInterval = 35
      request.setValue("application/json", forHTTPHeaderField: "Content-Type")
      request.setValue("Bearer " + key, forHTTPHeaderField: "Authorization")
      request.httpBody = try? JSONSerialization.data(withJSONObject: body)
      self.running = true
      self.last = Date()
      let session = URLSession(
        configuration: self.configuration, delegate: self, delegateQueue: nil)
      session.dataTask(with: request) { data, response, error in
        session.finishTasksAndInvalidate()
        self.queue.async { self.running = false }
        let status = (response as? HTTPURLResponse)?.statusCode
        var result = CoachReply(id: id)
        switch status {
        case 200:
          if let data, let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
            let choices = json["choices"] as? [[String: Any]],
            let message = choices.first?["message"] as? [String: Any],
            let text = (message["content"] as? String)?.trimmingCharacters(
              in: .whitespacesAndNewlines),
            !text.isEmpty, !text.contains(key)
          {
            result.text = String(text.prefix(2500))
          } else {
            result.error = "点评内容为空，请稍后重试。"
          }
        case 401, 403: result.error = "密钥无效或权限不足，请在 Mac 检查 DeepSeek 配置。"
        case 402: result.error = "DeepSeek 账户余额不足。"
        case 429: result.error = "请求过于频繁，请稍后再试。"
        default:
          result.error = error == nil ? "DeepSeek 暂时无法提供点评，请稍后重试。" : "Mac 无法连接 DeepSeek，请检查网络后重试。"
        }
        reply(result)
      }.resume()
    }
  }
}
