// ストア登録用の画像を作る。使い方: pnpm store:assets
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { chromium } from 'playwright'

const OUT = resolve('store-assets')
const ext = resolve('apps/extension/dist-e2e')
// 画像に写すための架空のページ
const DEMO = `<!doctype html><html lang="ja"><meta charset="utf-8"><title>サンプルサイト</title><style>
*{box-sizing:border-box;margin:0}body{font-family:"Hiragino Sans",sans-serif;color:#26302b;background:#faf9f5;height:1600px}
header{display:flex;justify-content:space-between;align-items:center;padding:22px 64px;background:#fff}header b{font-size:20px}nav{display:flex;gap:32px;font-size:14px}
.hero{display:grid;grid-template-columns:1fr 480px;gap:48px;align-items:center;padding:56px 64px}h1{font-size:42px;line-height:1.4}.hero p{margin:20px 0 28px;line-height:1.9;font-size:15px}
.cta{display:inline-block;padding:15px 34px;border-radius:6px;background:#2f6b4f;color:#fff;font-weight:700}
.art{height:300px;border-radius:12px;background:radial-gradient(circle at 70% 30%,#f4d58d 0 60px,transparent 61px),linear-gradient(160deg,#bcd8c8 55%,#5f9a7c 56%)}
.cards{display:grid;grid-template-columns:repeat(3,1fr);gap:24px;padding:0 64px}.cards div{padding:24px;background:#fff;border-radius:10px;font-size:14px;line-height:1.8}.cards b{display:block;font-size:17px;margin-bottom:6px}
</style><header><b>サンプル園芸店</b><nav><span>商品</span><span>育て方</span><span>店舗</span><span>お問い合わせ</span></nav></header>
<section class="hero"><div><h1>はじめての植物を、<br>暮らしのそばに。</h1><p>育てやすい植物を、季節に合わせて選びました。</p><span class="cta">商品を見る</span></div><div class="art"></div></section>
<section class="cards"><div><b>室内で育てる</b>日当たりの少ない部屋にも。</div><div><b>贈りものに</b>鉢と一緒に包みます。</div><div><b>育て方の相談</b>店頭でお答えします。</div></section></html>`

const server = createServer((_, res) => res.setHeader('Content-Type', 'text/html').end(DEMO))
await new Promise((r) => server.listen(0, '127.0.0.1', r))
const profile = await mkdtemp(join(tmpdir(), 'sr-assets-'))
await mkdir(OUT, { recursive: true })
const context = await chromium.launchPersistentContext(profile, {
  channel: 'chromium', headless: true, viewport: { width: 1280, height: 800 },
  args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`],
})
try {
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'))
  const page = await context.newPage()
  await page.goto(`http://127.0.0.1:${server.address().port}/`)
  await worker.evaluate(async () => {
    const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true })
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['content.js'] })
  })
  const ui = page.locator('#browser-feedback-root')
  const btn = (name) => ui.getByRole('button', { name, exact: true })
  const comment = ui.getByRole('textbox', { name: 'コメント' })
  const shot = (name) => page.screenshot({ path: join(OUT, name) })
  const write = async (text) => { await comment.fill(text); await comment.press('Escape') }
  const drag = async (tool, x1, y1, x2, y2) => {
    await btn(tool).click()
    await page.mouse.move(x1, y1)
    await page.mouse.down()
    await page.mouse.move(x2, y2, { steps: 5 })
    await page.mouse.up()
  }
  await btn('番号（クリック）').click()
  await page.mouse.click(38, 186)
  await write('見出しの**改行位置**を、スマートフォンでも確認')
  await drag('丸（ドラッグ）', 1112, 12, 1238, 62)
  await write('「お問い合わせ」を目立たせる')
  await drag('四角枠（ドラッグ）', 54, 340, 222, 414)
  await comment.fill('**ボタンの文言**を変更\n\n- 「商品を見る」→「植物を探す」\n- 色は `#2f6b4f` のまま')
  await page.waitForTimeout(300)
  await shot('chrome-screenshot-1.png')
  await comment.press('Escape')
  await btn('選択・ページ操作').click()
  await btn('3件').click()
  await shot('chrome-screenshot-2.png')
  await btn('出力').click()
  await shot('chrome-screenshot-3.png')

  const data = async (path, type) => `data:${type};base64,${(await readFile(path)).toString('base64')}`
  const icon = await data('apps/extension/public/icons/icon-128.png', 'image/png')
  const screen = await data(join(OUT, 'chrome-screenshot-2.png'), 'image/png')
  const cover = async (name, width, height, title, lead) => {
    const u = width / 100
    const p = await context.newPage()
    await p.setViewportSize({ width, height })
    await p.setContent(`<style>*{margin:0;box-sizing:border-box}body{width:${width}px;height:${height}px;overflow:hidden;background:#eaf1fb;font-family:"Hiragino Sans",sans-serif;color:#14243d}
      div{position:absolute;left:${6 * u}px;top:0;height:100%;width:${42 * u}px;display:flex;flex-direction:column;justify-content:center;align-items:flex-start}
      .i{width:${9 * u}px}h1{font-size:${5.2 * u}px;margin:${2 * u}px 0 ${1.2 * u}px;white-space:nowrap}p{font-size:${2.7 * u}px;line-height:1.6;font-weight:600}
      .s{position:absolute;left:${52 * u}px;top:${8 * u}px;width:${70 * u}px;border-radius:${u}px;box-shadow:0 ${u}px ${4 * u}px #14243d33}</style>
      <img class="s" src="${screen}"><div><img class="i" src="${icon}"><h1>${title}</h1><p>${lead}</p></div>`)
    await p.evaluate(() => Promise.all([...document.images].map((i) => i.decode())))
    await p.screenshot({ path: join(OUT, name) })
    await p.close()
  }
  await cover('chrome-promo-440x280.png', 440, 280, 'ScreenReview', 'ページに印とコメント。<br>そのままデザインへ。')
  await cover('figma-thumbnail-1920x1080.png', 1920, 1080, 'ScreenReview', 'Webページのレビューを、<br>レイヤーのまま取り込む')
} finally {
  await context.close()
  server.close()
  await rm(profile, { recursive: true, force: true })
}
