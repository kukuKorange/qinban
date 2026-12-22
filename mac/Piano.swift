import AppKit
import SwiftUI

private let walnut = Color(red: 0.48, green: 0.23, blue: 0.10)
private let ink = Color(red: 0.2, green: 0.13, blue: 0.09)
private let paper = Color(red: 1, green: 0.981, blue: 0.934)
private let spruce = Color(red: 0.12, green: 0.36, blue: 0.26)
private let gold = Color(red: 1, green: 0.83, blue: 0.51)
private let jade = Color(red: 0.49, green: 0.88, blue: 0.71)

// Draw a fixed, lightly grained maple surface independently of incoming MIDI.
private struct Maple: View {
  var body: some View {
    LinearGradient(
      colors: [Color(red: 1, green: 0.95, blue: 0.86), Color(red: 0.94, green: 0.81, blue: 0.65)],
      startPoint: .topLeading, endPoint: .bottomTrailing
    ).overlay {
      Canvas { context, size in
        var fibres = Path()
        for i in 0..<Int(size.height) {
          let n = CGFloat(i)
          let y = n + sin(n * 23.3) * 2
          let bend = 10 * sin(n * 0.043) + 3 * cos(n * 0.15)
          fibres.move(to: CGPoint(x: 0, y: y))
          fibres.addCurve(to: CGPoint(x: size.width, y: y + sin(n * 0.1) * 6),
            control1: CGPoint(x: size.width * 0.33, y: y + bend),
            control2: CGPoint(x: size.width * 0.7, y: y - bend))
        }
        context.stroke(fibres, with: .color(walnut.opacity(0.064)), lineWidth: 0.5)
      }
    }
  }
}
let pitches = ["C", "C♯", "D", "D♯", "E", "F", "F♯", "G", "G♯", "A", "A♯", "B"]
let degrees = ["1", "♯1", "2", "♯2", "3", "4", "♯4", "5", "♯5", "6", "♯6", "7"]
func name(_ n: Int) -> String { pitches[n % 12] + String(n / 12 - 1) }
func label(_ notes: Set<Int>) -> String { notes.sorted().map(name).joined(separator: "  ") }
let melody = [60, 60, 67, 67, 69, 69, 67, 65, 65, 64, 64, 62, 62, 60].map { Set([$0]) }
let chords: [Set<Int>] = [[48, 52, 55], [48, 53, 57], [47, 50, 55], [48, 52, 55]]
let modes = ["自由弹奏", "小星星 · 旋律", "左手和弦"]
struct Game {
  var mode = 0, step = 0, velocity = 0, hits = 0
  var held = Set<Int>(), fresh = Set<Int>(), last: Int?
  var score: [Set<Int>] { mode == 1 ? melody : mode == 2 ? chords : [] }
  var target: Set<Int> { step < score.count ? score[step] : [] }
  var done: Bool { mode != 0 && step == score.count }
  mutating func clear() {
    held = []
    fresh = []
  }
  mutating func event(_ t: Int, _ n: Int, _ v: Int) {
    if t == 11 {
      if n == 120 || n == 123 { clear() }
      return
    }
    if t == 8 || v == 0 {
      held.remove(n)
      fresh.remove(n)
      return
    }
    guard t == 9, held.insert(n).inserted else { return }
    hits += 1
    velocity = v
    last = n
    fresh.insert(n)
    if !target.isEmpty && target.isSubset(of: fresh) {
      step += 1
      fresh = []
    }
  }
}
final class Model: ObservableObject {
  static let shared = Model()
  @Published var g = Game()
  @Published var status = 0
  @Published var range = 88
  var timer: Timer?
  func scan() {
    let result = Int(listenPiano { t, n, v in
      Bridge.shared.notify(Int(t), Int(n), Int(v))
      DispatchQueue.main.async { Model.shared.g.event(Int(t), Int(n), Int(v)) }
    })
    if result != status {
      status = result
      g.clear()
      Bridge.shared.notify(0, result == 1 ? 1 : 0, 0)
    }
  }
  func start() {
    guard timer == nil else { return }
    Bridge.shared.start()
    scan()
    timer = Timer.scheduledTimer(withTimeInterval: 1, repeats: true) { [weak self] _ in self?.scan()
    }
  }
  func choose(_ m: Int) {
    g.mode = m
    g.step = 0
    g.fresh = []
  }
}
struct Keys: View {
  let game: Game
  let range: Int
  var body: some View {
    GeometryReader { geo in
      let notes = range == 88 ? 21...108 : 36...96
      let whites = notes.filter { !pitches[$0 % 12].contains("♯") }
      let width = geo.size.width / CGFloat(whites.count)
      let height = geo.size.height
      ZStack(alignment: .topLeading) {
        ForEach(Array(whites.enumerated()), id: \.element) { i, n in
          key(n, false, width - 1.5, height).offset(x: CGFloat(i) * width)
        }
        ForEach(notes.filter { pitches[$0 % 12].contains("♯") }, id: \.self) { n in
          let pos = whites.filter { $0 < n }.count
          key(n, true, width * 0.64, height * 0.61).offset(x: (CGFloat(pos) - 0.32) * width)
        }
      }
    }
  }
  func key(_ n: Int, _ black: Bool, _ w: CGFloat, _ h: CGFloat) -> some View {
    let active = game.held.contains(n)
    let wanted = game.target.contains(n)
    let color = active ? jade : wanted ? gold : black ? Color(white: 0.1) : paper
    return RoundedRectangle(cornerRadius: 3).fill(color)
      .overlay(alignment: .bottom) {
        if active || wanted || n % 12 == 0 {
          Text(active || wanted ? degrees[n % 12] : name(n)).font(.system(size: 10, weight: .bold))
            .foregroundColor(ink).minimumScaleFactor(0.5).lineLimit(1).padding(.bottom, 9)
        }
      }.frame(width: w, height: h)
  }
}
struct Studio: View {
  @ObservedObject var model = Model.shared
  @ObservedObject var bridge = Bridge.shared
  @State private var pairing = false
  @State private var coach = false
  var g: Game { model.g }
  var hint: String {
    if model.status != 1 { return "请连接电子琴并打开电源" }
    if g.done { return "这一段完成了，点击「重练」再来一次" }
    if g.mode == 0 {
      return g.last == nil
        ? "弹几个音，看看对应的简谱与力度" : "已按键  \(g.hits)  次     ·     最近弹奏  \(name(g.last!))"
    }
    if !g.target.intersection(g.held.subtracting(g.fresh)).isEmpty { return "松开重复的琴键，再重新按下" }
    return "等待  " + label(g.target.subtracting(g.fresh)) + "     ·     弹齐后自动继续"
  }
  var body: some View {
    VStack(alignment: .leading, spacing: 22) {
      HStack {
        Image(systemName: "pianokeys").foregroundColor(walnut).font(.title)
        Text("琴伴").font(.system(.title2, design: .serif).bold())
        Text("  /  MIDI 练习室 · 0.8.1").foregroundStyle(.secondary)
        Spacer()
        Button("AI 老师") { coach = true }.popover(isPresented: $coach) { CoachSettings() }
        Button("网页版") { if let url = URL(string: bridge.local) { NSWorkspace.shared.open(url) } }
          .disabled(!bridge.ready)
        Button("连接 iPad · \(bridge.clients)") { pairing = true }.popover(isPresented: $pairing) {
          ConnectPanel()
        }
        Circle().fill(model.status == 1 ? spruce : walnut).frame(width: 8, height: 8)
        Text(
          model.status == 1
            ? "GENERAL Piano   已连接" : model.status < 0 ? "MIDI 连接异常" : "等待 GENERAL Piano"
        ).font(.callout)
      }
      HStack(spacing: 12) {
        ForEach(0..<3, id: \.self) { idx in
          Button {
            model.choose(idx)
          } label: {
            Text(modes[idx]).fontWeight(.medium).padding(.horizontal, 17).padding(.vertical, 9)
              .background(idx == g.mode ? walnut : paper.opacity(0.75), in: Capsule())
              .foregroundColor(idx == g.mode ? paper : ink)
          }.buttonStyle(.plain)
        }
        Spacer()
        if g.mode != 0 { Button("重练") { model.choose(g.mode) } }
        Text("1 = C").font(.system(.body, design: .monospaced)).foregroundStyle(.secondary)
      }
      VStack(alignment: .leading, spacing: 14) {
        if g.mode == 0 {
          Text("实时简谱    /    C 大调").foregroundStyle(.secondary)
          HStack(spacing: 20) {
            if g.held.isEmpty { Text("—").foregroundStyle(.secondary).font(.largeTitle) }
            ForEach(g.held.sorted(), id: \.self) { n in
              VStack(spacing: 3) {
                Text(degrees[n % 12]).font(.system(size: 38, weight: .semibold, design: .rounded))
                  .foregroundColor(spruce)
                Text(name(n)).font(.caption.monospaced())
              }
            }
          }.frame(height: 80)
        } else {
          Text(
            g.mode == 1
              ? "小星星    /    右手单音    ·    从中央 C 开始" : "左手和弦    /    竖排数字一起按    ·    每组松开后重弹"
          ).foregroundStyle(.secondary)
          HStack(spacing: 5) {
            ForEach(g.score.indices, id: \.self) { idx in
              let isNow = idx == g.step
              Text(g.score[idx].sorted(by: >).map { degrees[$0 % 12] }.joined(separator: "\n"))
                .font(.system(size: g.mode == 1 ? 29 : 19, weight: .semibold, design: .rounded))
                .foregroundColor(isNow ? ink : idx < g.step ? spruce : ink.opacity(0.75))
                .frame(maxWidth: .infinity).frame(height: 80)
                .background(
                  isNow ? gold : walnut.opacity(0.045), in: RoundedRectangle(cornerRadius: 9))
            }
          }
        }
        Text(hint).foregroundColor(g.done ? spruce : walnut).font(.body.weight(.medium))
      }.padding(22).frame(maxWidth: .infinity, alignment: .leading).background(
        paper, in: RoundedRectangle(cornerRadius: 14))
        .shadow(color: ink.opacity(0.09), radius: 5, y: 3)
      HStack {
        Text("按下  " + (g.held.isEmpty ? "—" : label(g.held))).lineLimit(1).minimumScaleFactor(0.6)
          .foregroundColor(spruce)
        Spacer()
        Text("力度  \(g.velocity)").monospacedDigit()
        ProgressView(value: Double(g.velocity), total: 127).frame(width: 90).tint(spruce)
        Picker("", selection: $model.range) {
          Text("88 键").tag(88)
          Text("61 键").tag(61)
        }.frame(width: 96)
      }
      Keys(game: g, range: model.range).frame(minHeight: 126, maxHeight: 248)
        .padding(12)
        .background(LinearGradient(colors: [walnut, ink, walnut], startPoint: .top, endPoint: .bottom),
          in: RoundedRectangle(cornerRadius: 12))
        .shadow(color: ink.opacity(0.2), radius: 4, y: 3)
      HStack {
        Circle().fill(gold).frame(width: 10, height: 10).overlay(Circle().stroke(walnut.opacity(0.5)))
        Text("目标键")
        Circle().fill(jade).frame(width: 10, height: 10).overlay(Circle().stroke(spruce.opacity(0.5)))
        Text("实际按键")
        Spacer()
        Text("关闭窗口继续转发 MIDI   ·   ⌘Q 退出琴伴").foregroundStyle(.secondary)
        Button("清除亮键") { model.g.clear() }
      }.font(.callout)
    }.padding(28).frame(minWidth: 870, maxWidth: .infinity, minHeight: 610, maxHeight: .infinity)
      .background(Maple())
      .foregroundStyle(ink)
      .tint(walnut)
      .preferredColorScheme(.light).onAppear { model.start() }
  }
}
final class Delegate: NSObject, NSApplicationDelegate {
  // Closing the window must not interrupt a paired iPad.
  func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { false }
}
@main struct Piano: App {
  @NSApplicationDelegateAdaptor(Delegate.self) var delegate
  init() {
    if CommandLine.arguments.contains("--test") {
      var g = Game(mode: 2)
      for chord in chords {
        for n in chord { g.event(9, n, 70) }
        for n in chord { g.event(8, n, 0) }
      }
      precondition(g.done)
      g = Game(mode: 1)
      g.event(9, 61, 23)
      precondition(g.step == 0)
      g.event(9, 60, 80)
      g.event(9, 60, 80)
      precondition(g.step == 1)
      g.event(9, 60, 0)
      g.event(9, 60, 21)
      precondition(g.step == 2)
      Model.shared.scan()
      print("Tests passed. MIDI:", Model.shared.status)
      exit(0)
    }
  }
  var body: some Scene {
    Window("琴伴 · MIDI 练习室", id: "studio") { Studio() }.defaultSize(width: 1100, height: 660)
  }
}
