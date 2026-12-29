// 実際の Chromium に拡張機能を読み込み、操作 → 出力までを確かめる
import assert from 'node:assert/strict'
import { copyFile, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { unzipSync } from 'fflate'
import { chromium } from 'playwright'

const OUT = resolve('test-output')
const BAND = 100
const BANDS = 90
const bandColor = (i) => [(i * 37) % 200, (i * 71) % 200, (i * 113) % 200]
const HTML = `<!doctype html><html lang="ja"><meta charset="utf-8"><title>E2Eテストページ</title>
<link rel="stylesheet" href="/style.css"><body>
<div id="fixed">固定ヘッダー</div><main>
${Array.from({ length: BANDS }, (_, i) => `<section class="b${i}">${i === 5 ? '<h2 id="target">見出しの対象</h2>' : ''}${i === 40 ? '<div id="sticky">追従</div>' : ''}${i === 80 ? '<img id="lazy" loading="lazy" src="/lazy.svg" width="60" height="60">' : ''}</section>`).join('')}
</main></body></html>`
const CSS = `*{margin:0}body{font-family:sans-serif}section{height:${BAND}px;position:relative}
#fixed{position:fixed;top:0;left:0;width:200px;height:50px;background:#f0f;z-index:9}
#sticky{position:sticky;top:0;width:200px;height:50px;background:#0ff}#target{position:absolute;left:300px;top:20px;width:400px;height:60px;color:#fff}
#lazy{position:absolute;left:300px;top:20px}
${Array.from({ length: BANDS }, (_, i) => `.b${i}{background:rgb(${bandColor(i)})}`).join('')}`

const server = createServer((req, res) => {
  // ページの CSP が厳しくても動くことを確かめる
  res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'self'; img-src 'self'")
  if (req.url === '/style.css') res.setHeader('Content-Type', 'text/css').end(CSS)
  else if (req.url === '/lazy.svg') res.setHeader('Content-Type', 'image/svg+xml').end('<svg xmlns="http://www.w3.org/2000/svg" width="60" height="60"><rect width="60" height="60" fill="#0f0"/></svg>')
  else res.setHeader('Content-Type', 'text/html').end(HTML)
})
await new Promise((r) => server.listen(0, '127.0.0.1', r))
const url = `http://127.0.0.1:${server.address().port}/`

const ext = resolve('apps/extension/dist-e2e')
const profile = await mkdtemp(join(tmpdir(), 'fb-e2e-'))
await mkdir(OUT, { recursive: true })
const downloads = join(profile, 'saved')
await mkdir(downloads)
await mkdir(join(profile, 'Default'))
await writeFile(join(profile, 'Default', 'Preferences'), JSON.stringify({ download: { default_directory: downloads, prompt_for_download: false } }))
const context = await chromium.launchPersistentContext(profile, {
  channel: 'chromium', headless: true, acceptDownloads: true,
  // viewport / deviceScaleFactor の指定は captureVisibleTab に反映されないため、起動オプションで2倍にする
  viewport: null,
  args: ['--force-device-scale-factor=2', '--window-size=1280,900', `--disable-extensions-except=${ext}`, `--load-extension=${ext}`],
})
const step = (name) => console.log(`✓ ${name}`)

try {
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'))
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(String(e)))
  await page.goto(url)
  // Playwright の保存処理はファイル名を変えるため、Chrome 標準の処理に戻す（保存先は一時フォルダ）
  const cdp = await context.newCDPSession(page)
  await cdp.send('Browser.setDownloadBehavior', { behavior: 'default' })
  const toggle = () => worker.evaluate(async () => {
    const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true })
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['content.js'] })
  })
  await toggle()
  const ui = page.locator('#browser-feedback-root')
  const btn = (name) => ui.getByRole('button', { name, exact: true })
  const saved = ui.getByRole('status').filter({ hasText: '保存先:' })
  /** 出力ボタンを押し、画面に表示された場所のファイルを out に写す */
  const exportTo = async (name, out, pattern) => {
    await btn(name).click()
    await saved.waitFor({ timeout: 25000 })
    const file = await saved.locator('strong').innerText()
    const folder = (await saved.locator('small').innerText()).replace('保存先: ', '')
    assert.match(file, pattern)
    assert.equal(await realpath(folder), await realpath(downloads))
    await copyFile(join(folder, file), join(OUT, out))
  }
  const comment = ui.getByRole('textbox', { name: 'コメント' })
  await btn('番号（クリック）').waitFor()
  const view = await page.evaluate(() => ({ width: document.documentElement.clientWidth, height: innerHeight, dpr: devicePixelRatio }))
  assert.equal(view.dpr, 2)

  // 番号
  await page.mouse.click(500, 550)
  await comment.fill('**見出し**を直す\n- `font_size` を大きく\n- [参考](https://example.com)\n~~不要~~ と *斜体*')
  await page.screenshot({ path: join(OUT, 'ui-editor.png') })
  await btn('プレビュー').click()
  assert.equal(await ui.locator('.md strong').textContent(), '見出し')
  await btn('完了').click()
  step('番号を置いてコメントとプレビュー')

  // 四角枠と丸
  await btn('四角枠（ドラッグ）').click()
  await ui.locator('.toolbar').getByRole('button', { name: '青' }).click()
  await page.mouse.move(100, 200); await page.mouse.down(); await page.mouse.move(420, 330, { steps: 4 }); await page.mouse.up()
  await ui.getByRole('combobox', { name: '属性' }).selectOption('interaction')
  await comment.fill('ホバー時の動きを付ける')
  await btn('完了').click()
  await btn('丸（ドラッグ）').click()
  await page.mouse.move(700, 100); await page.mouse.down(); await page.mouse.move(850, 220, { steps: 4 }); await page.mouse.up()
  await comment.fill('アイコンが小さい')
  await comment.press('Escape')
  step('四角枠・丸を描く')

  // 移動
  await btn('選択・ページ操作').click()
  const badge = (no) => ui.locator(`.marker[data-no="${no}"] .badge`)
  const before = await badge(2).boundingBox()
  await page.mouse.move(before.x + 11, before.y + 11); await page.mouse.down()
  await page.mouse.move(before.x + 41, before.y + 31, { steps: 4 }); await page.mouse.up()
  const after = await badge(2).boundingBox()
  assert.ok(Math.abs(after.x - before.x - 30) < 1 && Math.abs(after.y - before.y - 20) < 1)
  step('ドラッグで移動')

  // 分割位置（2048px）をまたぐ位置にも置く
  await page.evaluate(() => scrollTo(0, 1800))
  await btn('四角枠（ドラッグ）').click()
  await page.mouse.move(300, 150); await page.mouse.down(); await page.mouse.move(600, 400, { steps: 4 }); await page.mouse.up()
  await comment.fill('分割位置をまたぐ枠')
  await btn('完了').click()

  // 並べ替え・削除・元に戻す
  await ui.getByRole('button', { name: '4件' }).click()
  await page.screenshot({ path: join(OUT, 'ui-list.png') })
  await btn('#3 を上へ').click()
  assert.match(await ui.locator('.list li').nth(1).textContent(), /アイコンが小さい/)
  await btn('#2 を下へ').click()
  await btn('すべて削除').click()
  assert.equal(await ui.locator('.marker').count(), 0)
  await btn('元に戻す').click()
  assert.equal(await ui.locator('.marker').count(), 4)
  step('並べ替え・削除・元に戻す')

  // 再読み込みしても残る。レイアウトが変わっても対象に付いていく
  await page.reload()
  await toggle()
  await badge(4).waitFor()
  const y1 = (await badge(1).boundingBox()).y + (await page.evaluate(() => scrollY))
  await page.evaluate(() => { document.querySelector('.b0').style.height = '150px' })
  await page.waitForTimeout(700)
  const y2 = (await badge(1).boundingBox()).y + (await page.evaluate(() => scrollY))
  assert.ok(Math.abs(y2 - y1 - 50) < 1, `追従: ${y1} → ${y2}`)
  await page.evaluate(() => { document.querySelector('.b0').style.height = '' })
  await page.waitForTimeout(700)
  step('自動保存と、レイアウト変更への追従')

  // Figma 用ファイル
  await page.evaluate(() => scrollTo(0, 1234))
  await btn('出力').click()
  await page.screenshot({ path: join(OUT, 'ui-export.png') })
  const ask = ui.getByRole('checkbox', { name: '保存先を毎回選ぶ' })
  assert.ok(await ask.isChecked())
  // 保存ダイアログは自動操作できないため、呼び出し方とキャンセル時の動きだけを代用品で確かめる
  await worker.evaluate(() => {
    globalThis.realDownload = chrome.downloads.download
    chrome.downloads.download = async (o) => { globalThis.asked = o; throw new Error('Download canceled by the user') }
  })
  await btn('Figma用ファイル（.zip）').click()
  await ui.getByRole('status').filter({ hasText: 'キャンセル' }).waitFor({ timeout: 25000 })
  const asked = await worker.evaluate(() => { chrome.downloads.download = globalThis.realDownload; return globalThis.asked })
  assert.equal(asked.saveAs, true)
  assert.match(asked.filename, /^screenreview_127\.0\.0\.1_\d{8}-\d{6}\.zip$/)
  await btn('出力').click()
  await ask.uncheck()
  await exportTo('Figma用ファイル（.zip）', 'sample-figma.zip', /^screenreview_127\.0\.0\.1_\d{8}-\d{6}\.zip$/)
  assert.ok(await btn('フォルダを開く').isVisible())
  await page.screenshot({ path: join(OUT, 'ui-saved.png') })
  step('保存先の選択・キャンセル・保存結果の表示')
  const files = unzipSync(await readFile(join(OUT, 'sample-figma.zip')))
  const fb = JSON.parse(new TextDecoder().decode(files['feedback.json']))
  assert.deepEqual(fb.size, { width: view.width, height: BAND * BANDS })
  assert.equal(fb.slices.length, 5)
  assert.deepEqual(fb.items.map((i) => [i.no, i.shape, i.color, i.category]), [
    [1, 'number', 'red', 'memo'], [2, 'rect', 'blue', 'interaction'], [3, 'ellipse', 'blue', 'interaction'], [4, 'rect', 'blue', 'interaction'],
  ])
  const near = (a, b) => assert.ok(Object.keys(b).every((k) => Math.abs(a[k] - b[k]) < 1), `${JSON.stringify(a)} ≠ ${JSON.stringify(b)}`)
  near(fb.items[0].box, { x: 500, y: 550, width: 0, height: 0 })
  near(fb.items[1].box, { x: 130, y: 220, width: 320, height: 130 })
  near(fb.items[3].box, { x: 300, y: 1950, width: 300, height: 250 })
  assert.equal(await page.evaluate(() => scrollY), 1234)
  assert.deepEqual(await page.evaluate(() => [getComputedStyle(document.querySelector('#sticky')).position, document.querySelector('#fixed').getAttribute('style') || '', document.adoptedStyleSheets.length]), ['sticky', '', 0])
  step('Figma用ファイルの内容と、撮影後の復元')

  // 画像の中身。帯ごとの色で、抜け・重複・ずれを調べる
  const reader = await context.newPage()
  const pixels = async (bytes, points) => reader.evaluate(async ([b64, pts]) => {
    const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob())
    const ctx = new OffscreenCanvas(image.width, image.height).getContext('2d')
    ctx.drawImage(image, 0, 0)
    return { width: image.width, height: image.height, colors: pts.map(([x, y]) => [...ctx.getImageData(x, y, 1, 1).data].slice(0, 3)) }
  }, [Buffer.from(bytes).toString('base64'), points])
  const at = async (x, y) => {
    const slice = fb.slices.find((s) => y >= s.y && y < s.y + s.height)
    return (await pixels(files[slice.file], [[x * 2, Math.round((y - slice.y) * 2)]])).colors[0]
  }
  for (const slice of fb.slices) {
    const points = []
    const expected = []
    for (let i = 0; i < BANDS; i++) {
      // 各帯の上端・下端の1px内側
      for (const y of [i * BAND + 0.5, (i + 1) * BAND - 0.5]) {
        if (y < slice.y || y >= slice.y + slice.height) continue
        points.push([2000, Math.floor((y - slice.y) * 2)])
        expected.push(bandColor(i))
      }
    }
    const got = await pixels(files[slice.file], points)
    assert.ok(got.width <= 4096 && got.height <= 4096)
    assert.deepEqual(got.colors, expected, slice.file)
  }
  assert.deepEqual(await at(10, 10), [255, 0, 255], '固定ヘッダーは先頭に写る')
  assert.deepEqual(await at(190, 4040), [0, 255, 255], '追従要素は本来の位置に写る')
  assert.deepEqual(await at(330, 8050), [0, 255, 0], '遅延読み込みの画像が写る')
  step('画像に抜け・重複・ずれがない')

  // 別のタブが表示されている間は撮らない
  await btn('出力').click()
  await btn('コメント入りの画像（PNG）').click()
  await ui.getByRole('alert').filter({ hasText: '別のタブ' }).waitFor({ timeout: 25000 })
  await reader.close()
  await page.bringToFront()
  step('別のタブを誤って撮らない')

  // PNG
  await btn('出力').click()
  await exportTo('コメント入りの画像（PNG）', 'flat.zip', /_png\.zip$/)
  const flat = Object.entries(unzipSync(await readFile(join(OUT, 'flat.zip'))))
  assert.equal(flat.length, 5)
  await writeFile(join(OUT, 'flat-01.png'), flat[0][1])
  step('コメント入り画像（分割ZIP）')

  await page.evaluate(() => scrollTo(0, 0))
  await btn('出力').click()
  await ui.getByRole('radio', { name: '表示中の範囲' }).check()
  assert.equal(await ask.isChecked(), false)
  await exportTo('Figma用ファイル（.zip）', 'visible.zip', /\d\.zip$/)
  const visible = JSON.parse(new TextDecoder().decode(unzipSync(await readFile(join(OUT, 'visible.zip')))['feedback.json']))
  assert.deepEqual([visible.size, visible.items.map((i) => i.no)], [{ width: view.width, height: view.height }, [1, 2, 3]])
  step('表示中の範囲だけの出力')

  // 貼り付け用。利用者のクリップボードを書き換えないよう、書き込みだけを代用品にする
  const inContent = (func) => worker.evaluate(async (code) => {
    const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true })
    const run = { stub: () => {
      globalThis.copied = { denied: 1 }
      navigator.clipboard.writeText = async (t) => { globalThis.copied.text = t }
      navigator.clipboard.write = async ([item]) => {
        // 1回目は断られた場合の動きを確かめる
        if (globalThis.copied.denied-- > 0) throw new DOMException('denied', 'NotAllowedError')
        const image = await createImageBitmap(await item.getType('image/png'))
        const ctx = new OffscreenCanvas(image.width, image.height).getContext('2d')
        ctx.drawImage(image, 0, 0)
        const at = (x, y) => [...ctx.getImageData(x, y, 1, 1).data].slice(0, 3)
        globalThis.copied.image = { width: image.width, height: image.height, last: at(image.width - 300, image.height - 20), badge: at(Math.round(490 * image.width / innerWidth), Math.round(550 * image.width / innerWidth)) }
      }
    }, read: async () => ({ ...globalThis.copied, permission: (await navigator.permissions.query({ name: 'clipboard-write' })).state }) }
    return (await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: run[code] }))[0].result
  }, func)
  await inContent('stub')
  await btn('コピー').click()
  await btn('コメントをコピー').click()
  await ui.getByRole('status').filter({ hasText: 'コメントをコピーしました' }).waitFor()
  await ui.locator('.copy').getByRole('radio', { name: 'ページ全体' }).check()
  await page.screenshot({ path: join(OUT, 'ui-copy.png') })
  await btn('画像をコピー').click()
  await btn('コピーする').click({ timeout: 25000 })
  await ui.getByRole('status').filter({ hasText: '画像をコピーしました' }).waitFor()
  const copied = await inContent('read')
  assert.equal(copied.permission, 'granted')
  assert.match(copied.text, /^1：メモ：見出しを直す\n・font_size を大きく\n・参考（https:\/\/example\.com\/?）\n不要 と 斜体\n\n2：Interaction：ホバー時の動きを付ける\n\n3：/)
  assert.ok(copied.image.height <= 16384 && Math.abs(copied.image.height / copied.image.width - (BAND * BANDS) / view.width) < 0.01, JSON.stringify(copied.image))
  assert.deepEqual(copied.image.last, bandColor(BANDS - 1))
  assert.deepEqual(copied.image.badge, [229, 52, 43])
  step('貼り付け用のコメントと画像')

  await toggle()
  assert.equal(await ui.count(), 0)
  assert.deepEqual(errors, [])
  step('アイコンで閉じる・ページ側のエラーなし')
} catch (e) {
  await context.pages().at(-1)?.screenshot({ path: join(OUT, 'failure.png') }).catch(() => {})
  throw e
} finally {
  await context.close()
  server.close()
  await rm(profile, { recursive: true, force: true })
}
