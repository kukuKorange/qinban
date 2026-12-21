import { chromium, webkit } from 'playwright-core'
import assert from 'node:assert/strict'
const isSafari = process.env.SAFARI
const b = isSafari
  ? await webkit.launch({ executablePath: process.env.WEBKIT_PATH })
  : await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] })
try {
  const p = await b.newPage({ viewport: { width: 1024, height: 768 }, hasTouch: true })
  const errors = []
  p.on('pageerror', (e) => {
    console.error(e.message)
    errors.push(e)
  })
  p.on('console', (msg) => {
    if (msg.type() === 'error') console.log(msg.text().slice(0, 120))
  })
  await p.goto('http://127.0.0.1:8787/')
  await p.waitForSelector('.key', { timeout: 5000 })
  await p.waitForTimeout(600)
  await p.screenshot({ path: isSafari ? '.test/webkit.png' : '.test/ipad.png' })
  const click = async (t) => p.getByText(t, { exact: true }).first().tap({ timeout: 2500 })
  const key = async (n) => p.getByRole('button', { name: n, exact: true }).tap({ timeout: 2500 })
  const step = async () =>
    p.locator('.beat').evaluateAll((es) => es.findIndex((e) => e.classList.contains('now')))
  await click('右手')
  await key('D4')
  assert.equal(await step(), 0)
  await key('C4')
  assert.equal(await step(), 1)
  await key('C4')
  assert.equal(await step(), 2)
  await click('示范')
  await p.waitForTimeout(880)
  assert.ok((await step()) >= 3)
  await click('暂停')
  await click('左手')
  await click('曲库')
  await p.locator('input').setInputFiles({
    name: '验证.musicxml',
    mimeType: 'text/xml',
    buffer: Buffer.from(
      '<score-partwise><part><measure><note><pitch><step>G</step><octave>4</octave></pitch><duration>1</duration></note></measure></part></score-partwise>',
    ),
  })
  await p.waitForSelector('.song:has-text("验证")', { timeout: 3000 })
  await key('G4')
  await p.getByText('练习完成').waitFor({ timeout: 2000 })
  await click('曲库')
  await p.locator('input').setInputFiles({
    name: 'MIDI.mid',
    mimeType: 'audio/midi',
    buffer: Buffer.from('4d546864000000060000000100604d54726b0000000c00903c4060803c0000ff2f00', 'hex'),
  })
  await p.waitForSelector('.song:has-text("MIDI")', { timeout: 3000 })
  await key('C4')
  await p.getByText('练习完成').waitFor({ timeout: 2000 })
  assert.equal(errors.length, 0)
  console.log('Browser tests passed')
} finally {
  await b.close()
}
