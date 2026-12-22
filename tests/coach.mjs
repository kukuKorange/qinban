import { spawn } from 'node:child_process'
import { once } from 'node:events'
import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'
import { chromium, webkit } from 'playwright-core'
const browser = process.env.SAFARI
  ? await webkit.launch({ executablePath: process.env.WEBKIT_PATH })
  : await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] })
try {
  for (const status of ['200', '401', 'none']) {
    const env = { ...process.env }
    if (status !== 'none') env.MOCK_COACH = status
    else delete env.MOCK_COACH
    const server = spawn('./.test/bridge', [], { env, stdio: ['pipe', 'pipe', 'inherit'] })
    try {
      const link = (await once(server.stdout, 'data'))[0].toString().trim()
      await delay(320)
      const p = await browser.newPage({ viewport: { width: 1024, height: 768 }, hasTouch: true })
      const errors = []
      p.on('pageerror', (e) => errors.push(e.message))
      const packets = []
      p.on('websocket', (ws) =>
        ws.on('framesent', (e) => {
          if (String(e.payload).startsWith('{')) packets.push(JSON.parse(e.payload))
        }),
      )
      p.setDefaultTimeout(4500)
      await p.goto(link)
      const tap = async (name) => p.getByRole('button', { name, exact: true }).first().tap()
      await p.locator('.connection:has-text("已连接")').waitFor()
      server.stdin.write('0 1 0\n')
      await p.locator('.connection.connected').waitFor()
      await tap('右手')
      server.stdin.write('9 61 127\n8 61 0\n')
      await tap('AI 点评')
      await p.locator('.coach-empty').waitFor()
      await p.getByTitle('关闭').tap()
      await tap('开始录制')
      for (const [i, n] of [62, 60, 60, 67, 67, 69].entries()) {
        server.stdin.write('9 ' + n + ' ' + (40 + i * 9) + '\n')
        await delay(i === 3 ? 110 : 555)
        server.stdin.write('8 ' + n + ' 0\n')
        await delay(i === 3 ? 490 : 45)
      }
      await tap('停止录制')
      await p.locator('.coach-grid').waitFor()
      assert.match(await p.locator('.key-history').innerText(), /6 键/)
      await p.locator('.key-history summary').tap()
      assert.match(await p.locator('.key-table').innerText(), /D4/)
      await p.locator('.key-history summary').tap()
      const txt = await p.locator('.coach').innerText()
      assert.ok(txt.includes('5 / 1') && txt.includes('49 – 85'), txt)
      assert.ok(!packets.some((f) => f.summary))
      if (status === 'none') {
        await p
          .getByText(/配置|保存 DeepSeek/)
          .first()
          .waitFor()
        assert.equal(await p.getByRole('button', { name: '生成 AI 点评' }).count(), 0)
        await p.screenshot({ path: '.test/coach-local.png' })
      } else {
        await tap('生成 AI 点评')
        if (status === '401') await p.getByText(/密钥无效/).waitFor()
        else {
          await p.getByText(/模拟接口已收到/).waitFor()
          const data = packets.find((f) => f.summary).summary
          assert.equal(data.overall.matched, 5)
          assert.equal(data.overall.midi, 5)
          assert.equal(data.overall.wrong, 1)
          assert.equal(data.timed, false)
          assert.ok(!JSON.stringify(data).includes('小星星'))
          assert.ok(!JSON.stringify(data).includes('mock-key'))
          await p.getByTitle('关闭').tap()
          await tap('AI 点评')
          await p.getByText(/模拟接口已收到/).waitFor()
          assert.equal(packets.filter((f) => f.summary).length, 1)
          await p.locator('.coach-bar').first().tap()
          assert.equal(await p.locator('aside').count(), 0)
          assert.ok(await p.locator('.loop.on').count())
          await tap('开始录制')
          await tap('节奏')
          await p.waitForFunction(() => document.querySelector('.hold')?.dataset.state === '按下')
          server.stdin.write('9 60 82\n')
          await delay(245)
          server.stdin.write('8 60 0\n')
          await p.waitForFunction(
            () => Number(document.querySelectorAll('.stats b')[3]?.textContent) > 0,
          )
          await tap('结束')
          await tap('生成 AI 点评')
          await p.getByText(/模拟接口已收到/).waitFor()
          const rhythm = packets.filter((f) => f.summary).at(-1).summary
          assert.ok(rhythm.timed && rhythm.overall.matched === 1 && rhythm.overall.missed >= 1)
          assert.equal(rhythm.overall.midi, 1)
          assert.equal(rhythm.overall.short, 1)
          await p.locator('.auto-review input').check()
          await p.getByTitle('关闭').tap()
          await p.getByTitle('重练').tap()
          await p.locator('.speed').selectOption('0.125')
          await p.getByTitle('示范节拍器').tap()
          await tap('开始录制')
          await tap('示范')
          await p.locator('.demo-clock:has-text("10.5 BPM")').waitFor()
          server.stdin.write('9 60 81\n')
          await delay(450)
          server.stdin.write('8 60 0\n')
          await p.screenshot({ path: '.test/record-demo.png' })
          await delay(3700)
          await p.locator('.speed').selectOption('0.5')
          await p.locator('.demo-clock:has-text("42 BPM")').waitFor()
          await tap('暂停')
          await p.getByText(/模拟接口已收到/).waitFor()
          const demo = packets.filter((f) => f.summary).at(-1).summary
          assert.ok(demo.timed && demo.demo && demo.minBpm === 10.5 && demo.maxBpm === 42)
          assert.equal(demo.overall.matched, 1)
          assert.equal(demo.overall.meanVelocity, 81)
          assert.equal(demo.overall.missed, 0)
          assert.equal(packets.filter((f) => f.summary).length, 3)
          assert.ok(!JSON.stringify(demo).includes('keys'))
          await p.locator('.key-history summary').tap()
          await p.screenshot({ path: '.test/record-result.png' })
          await p.reload()
          await p.locator('.connection').waitFor()
          await tap('AI 点评')
          await p.getByText(/模拟接口已收到/).waitFor()
          assert.match(await p.locator('.key-history').innerText(), /1 键/)
          assert.equal(packets.filter((f) => f.summary).length, 3)
          p.once('dialog', (d) => d.accept())
          await tap('删除记录')
          await p.locator('.coach-empty').waitFor()
          await p.getByTitle('关闭').tap()
          await tap('示范')
          await tap('开始录制')
          await delay(800)
          await tap('停止录制')
          await p.locator('.coach-empty').waitFor()
          assert.equal(packets.filter((f) => f.summary).length, 3)
          console.log(
            'PASS: demo player only, automatic review, changing speed, reload, delete, no empty upload',
          )
        }
      }
      assert.deepEqual(errors, [])
      console.log('PASS: coach', status, 'with paired MIDI, local metrics and explicit requests')
      await p.close()
    } finally {
      if (server.exitCode === null && !server.signalCode) {
        const stopped = once(server, 'exit')
        server.kill()
        await stopped
      }
    }
  }
} finally {
  await browser.close()
}
