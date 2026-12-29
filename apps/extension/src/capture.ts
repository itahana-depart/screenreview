import { splitIntoSlices, type Box } from '../../../packages/schema/src'
import type { CaptureResponse, Request } from './messages'
import { HOST_ID } from './position'

export type CaptureMode = 'page' | 'visible'
export type CapturedSlice = { blob: Blob; px: Box }
export type Captured<T> = {
  /** 撮影範囲の左上（ページ上の CSS px） */
  origin: { x: number; y: number }
  size: { width: number; height: number }
  /** CSS px に対する実ピクセルの倍率 */
  scale: number
  slices: CapturedSlice[]
  truncated: boolean
  measured: T
}

/** 無限スクロールなどで終わらなくなるのを防ぐ */
export const MAX_PAGE_HEIGHT = 30000
/** captureVisibleTab は1秒に2回まで */
const CAPTURE_INTERVAL = 520
/** 倍率が整数でないときに継ぎ目が出ないよう、少し重ねて撮る */
const OVERLAP = 4

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))
const painted = () => Promise.race([new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))), sleep(200)])
const send = <T>(message: Request) => chrome.runtime.sendMessage(message) as Promise<T>
export const reportProgress = (percent: number | null) => void send({ type: 'progress', percent }).catch(() => {})

let lastCapture = 0
async function captureViewport(): Promise<ImageBitmap> {
  for (let attempt = 0; ; attempt++) {
    await sleep(Math.max(0, lastCapture + CAPTURE_INTERVAL - Date.now()))
    lastCapture = Date.now()
    const res = await send<CaptureResponse>({ type: 'capture' })
    if ('dataUrl' in res) {
      // fetch(data:) はページの CSP に止められることがあるため、自分で変換する
      const bin = atob(res.dataUrl.slice(res.dataUrl.indexOf(',') + 1))
      return createImageBitmap(new Blob([Uint8Array.from(bin, (c) => c.charCodeAt(0))], { type: 'image/png' }))
    }
    if (/MAX_CAPTURE/.test(res.error) && attempt < 5) continue
    if (/activeTab|all_urls|permission/i.test(res.error)) {
      throw new Error('撮影の権限が切れています。拡張機能のアイコンを2回押して開き直してください。')
    }
    throw new Error(res.error)
  }
}

const pageHeight = () => Math.max(document.documentElement.scrollHeight, innerHeight)
async function scrollToY(y: number) {
  window.scrollTo({ left: 0, top: y, behavior: 'instant' })
  await painted()
}

/** 遅延読み込みの画像を出すため、最下部まで一度スクロールする */
async function preloadLazyContent() {
  for (let y = 0; y < Math.min(pageHeight(), MAX_PAGE_HEIGHT); y += innerHeight * 0.9) {
    await scrollToY(y)
    await sleep(60)
  }
  const pending = [...document.images].filter((img) => !img.complete)
  await Promise.race([Promise.all(pending.map((img) => img.decode().catch(() => {}))), sleep(3000)])
}

/** 撮影の間だけページの見た目を整える。restore で元に戻す */
function preparePage() {
  const undo: (() => void)[] = []
  const style = (el: HTMLElement | SVGElement, props: Record<string, string>) => {
    for (const [name, value] of Object.entries(props)) {
      const old = el.style.getPropertyValue(name)
      const priority = el.style.getPropertyPriority(name)
      el.style.setProperty(name, value, 'important')
      undo.push(() => (old ? el.style.setProperty(name, old, priority) : el.style.removeProperty(name)))
    }
  }
  const sheet = new CSSStyleSheet()
  sheet.replaceSync(
    '*,*::before,*::after{animation-play-state:paused!important;transition:none!important;caret-color:transparent!important}' +
      'html,body{scroll-behavior:auto!important;scroll-snap-type:none!important}',
  )
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet]
  undo.push(() => {
    document.adoptedStyleSheets = document.adoptedStyleSheets.filter((s) => s !== sheet)
  })
  const hidden = new Set<Element>()

  return {
    /** 追従要素は本来の位置に戻す。固定要素は最初の1枚にだけ写す */
    settle(first: boolean) {
      for (const el of document.querySelectorAll<HTMLElement>('body *')) {
        if (hidden.has(el)) continue
        const { position } = getComputedStyle(el)
        if (position === 'sticky') {
          style(el, { position: 'relative', top: 'auto', right: 'auto', bottom: 'auto', left: 'auto' })
        } else if (position === 'fixed' && !first) {
          hidden.add(el)
          style(el, { opacity: '0' })
        }
      }
    },
    restore() {
      for (const fn of undo.reverse()) fn()
    },
  }
}

/**
 * 画面を撮影し、Figma の上限以下に分けた画像を返す。
 * measure は、撮影と同じ状態のページで1度だけ呼ばれる（ポイントの位置の計測に使う）
 */
export async function captureScreen<T>(mode: CaptureMode, measure: () => T): Promise<Captured<T>> {
  const host = document.getElementById(HOST_ID)
  const start = { x: scrollX, y: scrollY }
  let page: ReturnType<typeof preparePage> | undefined
  if (host) host.style.setProperty('display', 'none', 'important')
  try {
    let origin = start
    let height = innerHeight
    let truncated = false
    if (mode === 'page') {
      reportProgress(0)
      await preloadLazyContent()
      await scrollToY(0)
      page = preparePage()
      page.settle(true)
      await sleep(150)
      origin = { x: 0, y: 0 }
      truncated = pageHeight() > MAX_PAGE_HEIGHT
      height = Math.min(pageHeight(), MAX_PAGE_HEIGHT)
    } else {
      height = document.documentElement.clientHeight || innerHeight
    }
    await painted()
    const measured = measure()
    // スクロールバーを除いた幅
    const width = document.documentElement.clientWidth

    const first = await captureViewport()
    const scale = first.width / innerWidth
    const areas = splitIntoSlices(Math.round(width * scale), Math.round(height * scale))
    const open = areas.map((px) => ({ px, canvas: null as OffscreenCanvas | null }))
    const slices: CapturedSlice[] = []

    const draw = (shot: ImageBitmap, y: number) => {
      const top = Math.round(y * scale)
      for (const slice of open) {
        const { px } = slice
        if (top >= px.y + px.height || top + shot.height <= px.y) continue
        slice.canvas ??= new OffscreenCanvas(px.width, px.height)
        slice.canvas.getContext('2d')!.drawImage(shot, -px.x, top - px.y)
      }
      shot.close()
    }
    /** 撮り終えた範囲から順に画像へ変換し、メモリを空ける */
    const flush = async (bottomPx: number) => {
      while (open.length && open[0].px.y + open[0].px.height <= bottomPx) {
        const { px, canvas } = open.shift()!
        if (!canvas) throw new Error('撮影できない範囲がありました。もう一度お試しください。')
        slices.push({ px, blob: await canvas.convertToBlob({ type: 'image/png' }) })
      }
    }

    draw(first, 0)
    let bottom = innerHeight
    while (bottom < height) {
      const target = bottom - OVERLAP
      let shot: ImageBitmap | undefined
      let y = 0
      for (let attempt = 0; attempt < 3 && !shot; attempt++) {
        await scrollToY(target)
        page?.settle(false)
        await painted()
        y = scrollY
        const taken = await captureViewport()
        // 撮影中にスクロールされたら撮り直す
        if (Math.abs(scrollY - y) < 1 && y <= target + 1) shot = taken
        else taken.close()
      }
      if (!shot) throw new Error('撮影中にスクロールされたため、中止しました。')
      if (y + innerHeight <= bottom) break // これ以上スクロールできない
      draw(shot, y)
      bottom = y + innerHeight
      await flush(Math.round((bottom - OVERLAP) * scale))
      reportProgress(Math.min(99, Math.round((bottom / height) * 100)))
    }
    await flush(Infinity)
    return { origin, size: { width, height }, scale, slices, truncated, measured }
  } finally {
    page?.restore()
    window.scrollTo({ left: start.x, top: start.y, behavior: 'instant' })
    host?.style.removeProperty('display')
    reportProgress(null)
  }
}
