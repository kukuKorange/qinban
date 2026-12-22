import { chromium, webkit } from 'playwright-core'
import assert from 'node:assert/strict'
const safari = !!process.env.SAFARI
const browser = safari
  ? await webkit.launch({ executablePath: process.env.WEBKIT_PATH })
  : await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] })
try {
  const p = await browser.newPage({ viewport: { width: 1024, height: 768 }, hasTouch: true })
  const errors = []
  p.on('pageerror', (e) => errors.push(e.message))
  p.setDefaultTimeout(7000)
  await p.addInitScript(() => {
    window.frequencies = []
    window.clickTimes = []
    const start = OscillatorNode.prototype.start
    OscillatorNode.prototype.start = function (...args) {
      window.frequencies.push(this.frequency.value)
      if ([1480, 960].includes(this.frequency.value)) window.clickTimes.push(args[0])
      return start.apply(this, args)
    }
  })
  await p.goto(process.env.TEST_URL || 'http://127.0.0.1:8787/')
  const tap = async (t) => p.getByRole('button', { name: t, exact: true }).first().tap()
  const checkSound = async (expected) => {
    const hz = await p.evaluate(() => window.frequencies)
    const frequencies = expected.flatMap((n) => [1, 2, 3].map((h) => 440 * 2 ** ((n - 69) / 12) * h))
    const sorted = (xs) => xs.map((x) => Math.round(x * 100)).sort((a, b) => a - b)
    assert.deepEqual(sorted(hz), sorted(frequencies))
  }
  const clearSound = () =>
    p.evaluate(() => {
      window.frequencies = []
    })
  const checkPart = async (side, notes) => {
    const pose = await p.locator('.hands').evaluate((el) => JSON.parse(el.dataset.pose))
    assert.deepEqual(
      pose.map((a) => a.side),
      [side],
    )
    assert.deepEqual(pose[0].notes.slice().sort(), notes.slice().sort())
    assert.equal(await p.locator('.hold').count(), notes.length)
    assert.equal(await p.locator('.key.active').count(), notes.length)
    assert.equal(await p.locator(side < 0 ? '.key.r' : '.key.l').count(), 0)
    assert.equal(await p.locator('.staff.dim:visible').count(), 0)
    await checkSound(notes)
  }
  await p.waitForSelector('.hands b')
  const alignment = async () =>
    p.evaluate(() => {
      const data = JSON.parse(document.querySelector('.hands').dataset.pose)
      const keys = [...document.querySelectorAll('.keyboard .key')]
      const rect = document.querySelector('.instrument').getBoundingClientRect()
      const width = rect.width / keys.filter((k) => !k.classList.contains('black')).length
      return data.flatMap((a) =>
        a.notes.map((n, j) => {
          const key = keys[n - (keys[0].ariaLabel.startsWith('F2') ? 41 : keys.length === 61 ? 36 : 21)]
          const box = key.getBoundingClientRect()
          return Math.abs(box.x + box.width / 2 - (rect.x + width * a.positions[a.fingers[j]]))
        }),
      )
    })
  assert.ok((await alignment()).every((v) => v < 1))
  const speed = p.getByLabel('示范倍速')
  await speed.selectOption('0.125')
  await tap('示范')
  await p.locator('.holds').waitFor()
  assert.equal(await p.locator('.hold').count(), 4)
  await p.getByText('示范 · 5.71 秒').first().waitFor()
  await checkSound([48, 52, 55, 60])
  const own = p.locator('button[aria-label="D♯4"]')
  const ownBox = await own.boundingBox()
  await p.mouse.move(ownBox.x + ownBox.width / 2, ownBox.y + ownBox.height / 3)
  await p.mouse.down()
  await p.locator('.player-layer [data-note="D♯4"]').waitFor()
  assert.equal(await own.getAttribute('aria-pressed'), 'true')
  assert.equal(await p.locator('.key.active').count(), 4)
  await checkSound([48, 52, 55, 60])
  await p.mouse.up()
  await p.locator('.player-layer').waitFor({ state: 'detached' })
  console.log('PASS: demo touch overlay, silent player input and independent release')
  const pct = async () => Number(await p.locator('.rail').first().getAttribute('aria-valuenow'))
  await p.waitForTimeout(580)
  const before = await pct()
  assert.ok(before > 5 && before < 40, String(before))
  await speed.selectOption('0.5')
  await p.getByText('示范 · 1.43 秒').first().waitFor()
  assert.ok((await pct()) >= before - 1)
  await p.waitForTimeout(370)
  assert.ok((await pct()) > before + 15)
  await p.screenshot({ path: safari ? '.test/slow-webkit.png' : '.test/slow-chrome.png' })
  await tap('暂停')
  assert.equal(await p.locator('.hold').count(), 0)
  await clearSound()
  await tap('左手')
  await tap('示范')
  await p.locator('.cue:has-text("左手示范")').waitFor()
  await checkPart(-1, [48, 52, 55])
  await p.waitForTimeout(320)
  await p.screenshot({ path: safari ? '.test/solo-webkit.png' : '.test/solo-chrome.png' })
  await speed.selectOption('1.5')
  await p.waitForFunction(() => document.querySelector('.key.active') === null)
  await p.waitForTimeout(580)
  await checkSound([48, 52, 55])
  await p.waitForFunction(() => document.querySelectorAll('.key.active').length === 3)
  await checkSound([48, 52, 55, 48, 53, 57])
  await tap('暂停')
  await speed.selectOption('1')
  await clearSound()
  await tap('右手')
  await p.evaluate(() => {
    window.strokes = []
    const update = () =>
      window.strokes.push(
        JSON.parse(document.querySelector('.hands').dataset.pose).some((a) => a.pressed.some(Boolean)),
      )
    new MutationObserver(update).observe(document.querySelector('.hands'), {
      attributes: true,
      attributeFilter: ['data-pose'],
    })
  })
  await tap('示范')
  await checkPart(1, [60])
  await p.waitForFunction(() => window.strokes.join(',').includes('true,false,true'))
  await checkSound([60, 60])
  console.log(
    'PASS: isolated left and right hands, keyboard, score, timed rests and Web Audio frequencies',
  )
  await tap('暂停')
  await p.getByTitle('重练').tap()
  await p.getByTitle('示范节拍器').tap()
  await speed.selectOption('0.5')
  await tap('示范')
  await p.waitForFunction(() => window.clickTimes.length >= 2)
  const [a, b] = await p.evaluate(() => window.clickTimes)
  assert.ok(Math.abs(b - a - 60 / 42) < 0.13, 'half-speed demo click interval ' + (b - a))
  await tap('暂停')
  await p.getByTitle('重练').tap()
  await tap('节奏')
  await p.getByText('准备 · 1.43 秒').first().waitFor()
  await speed.selectOption('1.5')
  await p.getByText('准备 · 0.48 秒').first().waitFor()
  await p.waitForFunction(() => document.querySelector('.cue')?.innerText.includes('节奏练习'))
  await speed.selectOption('0.5')
  await p.locator('.hold:has-text("1.43 秒")').first().waitFor()
  await tap('跟弹')
  await speed.selectOption('1')
  console.log('PASS: half-speed demo clicks and live speed changes in count-in and rhythm')
  await p.getByTitle('重练').tap()
  await tap('节奏')
  await p.waitForSelector('.beatlights .lit')
  const box = await p.getByRole('button', { name: 'C4', exact: true }).boundingBox()
  await p.mouse.move(box.x + box.width / 2, box.y + box.height * 0.84)
  await p.waitForFunction(() => document.querySelector('.cue')?.innerText.includes('节奏练习'))
  await p.mouse.down()
  await p.waitForTimeout(220)
  console.log('Hold sample', await pct(), await p.locator('.beatstrip').innerText())
  assert.ok((await pct()) > 12)
  assert.equal(await p.locator('.hold').getAttribute('data-state'), '按住')
  await p.screenshot({ path: safari ? '.test/rhythm-webkit.png' : '.test/rhythm-chrome.png' })
  await p.mouse.up()
  await p.locator('.hold[data-state="早松"]').waitFor()
  await p.waitForFunction(() => Number(document.querySelectorAll('.stats b')[3]?.textContent) > 0)
  await tap('结束')
  await p.getByText(/准拍率/).waitFor()
  console.log('Count-in, non-blocking cursor, scoring:', await p.locator('.beatstrip').innerText())
  await tap('再练一次')
  await p.locator('.beatlights').waitFor()
  await tap('跟弹')
  await p.waitForTimeout(350)
  assert.equal(await p.locator('.beatstrip').count(), 0)
  await tap('曲库')
  const xml =
    '<score-partwise><part><measure><attributes><divisions>1</divisions><time><beats>3</beats><beat-type>4</beat-type></time></attributes><note><pitch><step>C</step><alter>1</alter><octave>4</octave></pitch><duration>1</duration><staff>1</staff><notations><technical><fingering>4</fingering></technical></notations></note></measure></part></score-partwise>'
  await p
    .locator('input[type=file]')
    .setInputFiles({ name: 'touch.musicxml', mimeType: 'text/xml', buffer: Buffer.from(xml) })
  await p.locator('.song:has-text("touch")').waitFor()
  await p.waitForFunction(() => document.querySelector('.hands b')?.textContent === '4')
  assert.ok((await alignment()).every((v) => v < 1))
  await tap('节奏')
  assert.equal(await p.locator('.beatlights i').count(), 3)
  await p.getByText(/准拍率/).waitFor({ timeout: 9500 })
  assert.equal(await p.locator('.stats b').nth(3).innerText(), '1')
  await tap('曲库')
  const sustained =
    '<score-partwise><part><measure><attributes><divisions>1</divisions></attributes><note><pitch><step>C</step><octave>3</octave></pitch><duration>2</duration><tie type="start"/></note><backup><duration>2</duration></backup><note><pitch><step>E</step><octave>4</octave></pitch><duration>1</duration></note><note><pitch><step>D</step><octave>4</octave></pitch><duration>1</duration></note></measure><measure><note><pitch><step>C</step><octave>3</octave></pitch><duration>1</duration><tie type="stop"/></note></measure></part></score-partwise>'
  await p
    .locator('input[type=file]')
    .setInputFiles({ name: 'lengths.musicxml', mimeType: 'text/xml', buffer: Buffer.from(sustained) })
  await p.locator('.song:has-text("lengths")').waitFor()
  await tap('示范')
  await p.getByText('示范 · 2.00 秒').waitFor()
  await p.getByText('示范 · 0.67 秒').waitFor()
  await p.locator('.hold b:has-text("D4")').waitFor()
  assert.equal(await p.locator('button[aria-label="C3"].active').count(), 1)
  await p.getByText('练习完成').waitFor()
  assert.deepEqual(errors, [])
  console.log(
    'PASS: 1/8 speed, live half-speed, real hold and early release, mixed lengths and tied notes',
  )
  console.log(
    'PASS: white and black contacts, repeated lift, authored finger 4, 3/4 count-in, end and retry',
  )
} finally {
  await browser.close()
}
