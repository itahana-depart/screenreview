// プラグイン画面を単独で開き、ファイルの選択・ドロップと結果表示を確かめる
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { chromium } from 'playwright'

const html = await readFile('apps/figma-plugin/dist/ui.html', 'utf8')
const zip = await readFile('samples/sample-figma.zip')
const browser = await chromium.launch()
try {
  const page = await browser.newPage({ viewport: { width: 360, height: 400 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(String(e)))
  // Figma と同じく、オリジンのない iframe の中で動かす
  await page.setContent('<style>*{margin:0;border:0}iframe{width:360px;height:400px}</style><iframe sandbox="allow-scripts"></iframe>')
  await page.evaluate((src) => {
    window.received = []
    addEventListener('message', (e) => window.received.push(e.data.pluginMessage))
    document.querySelector('iframe').srcdoc = src
  }, html)
  const ui = page.frameLocator('iframe')
  const status = ui.locator('#status')
  const received = () => page.evaluate(() => window.received.map((m) => ({ type: m.type, items: m.feedback.items.length, images: m.images.map((i) => i instanceof Uint8Array && i.length > 0), lines: m.lines.length, ann: m.withAnnotations })))
  const reply = (msg) => page.evaluate((pluginMessage) => document.querySelector('iframe').contentWindow.postMessage({ pluginMessage }, '*'), msg)

  await ui.locator('#file').setInputFiles({ name: 'bad.zip', mimeType: 'application/zip', buffer: Buffer.from('x') })
  await status.filter({ hasText: 'ZIPファイルとして' }).waitFor({ timeout: 5000 })

  await ui.locator('#file').setInputFiles({ name: 'fb.zip', mimeType: 'application/zip', buffer: zip })
  await page.waitForFunction(() => window.received.length === 1, null, { timeout: 5000 })
  const expected = { type: 'import', items: 4, images: Array(5).fill(true), lines: 4, ann: true }
  assert.deepEqual(await received(), [expected])
  await reply({ type: 'done', items: 4, annotated: 4 })
  await status.filter({ hasText: '4件を配置しました' }).waitFor({ timeout: 5000 })

  await ui.locator('#annotations').uncheck()
  await ui.locator('body').evaluate((body, b64) => {
    const dt = new DataTransfer()
    dt.items.add(new File([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], 'fb.zip'))
    body.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }))
  }, zip.toString('base64'))
  await page.waitForFunction(() => window.received.length === 2, null, { timeout: 5000 })
  assert.deepEqual((await received())[1], { ...expected, ann: false })
  await reply({ type: 'done', items: 4, annotated: 0, annotationError: 'plan' })
  await status.filter({ hasText: 'Fullシート' }).waitFor({ timeout: 5000 })
  assert.deepEqual(errors, [])
  console.log('✓ プラグイン画面: 選択・ドロップ・結果表示')
} finally {
  await browser.close()
}
