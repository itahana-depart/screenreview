// 拡張機能のアイコンを作り直すときに使う
import { chromium } from 'playwright'
const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" width="100%" height="100%">
<rect x="3" y="7" width="22" height="22" rx="4" fill="#fff" stroke="#1769E0" stroke-width="3.5"/>
<circle cx="22" cy="10" r="9" fill="#E5342B" stroke="#fff" stroke-width="1.5"/>
<path d="M19.8 8.2l2.8-2v8.2" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>`
const browser = await chromium.launch()
await Promise.all([16, 32, 48, 128].map(async (size) => {
  const page = await browser.newPage({ viewport: { width: size, height: size } })
  await page.setContent(`<style>*{margin:0}body{width:${size}px;height:${size}px}svg{display:block}</style>${svg}`)
  await page.screenshot({ path: new URL(`../apps/extension/public/icons/icon-${size}.png`, import.meta.url).pathname, omitBackground: true })
}))
await browser.close()
