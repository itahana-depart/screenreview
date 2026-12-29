import { zip, type AsyncZippable } from 'fflate'
import {
  CATEGORIES, COLORS, FEEDBACK_JSON, FEEDBACK_VERSION, FIGMA_MAX_PX, LAYOUT, stackComments, toPlainLines,
  type Feedback, type FeedbackItem,
} from '../../../packages/schema/src'
import { captureScreen, type Captured, type CaptureMode } from './capture'
import type { Request, SaveResponse } from './messages'
import { resolveBox } from './position'

type Capture = Captured<FeedbackItem[]>
type Ctx = OffscreenCanvasRenderingContext2D
export type ExportFormat = 'figma' | 'png'

const FONT = '"Hiragino Sans", "Noto Sans JP", "Yu Gothic UI", Meiryo, sans-serif'
const LINE = 22
/** Chrome で1辺に使える画素数の上限 */
const CANVAS_MAX_PX = 16384
const PAD = 16
const HEAD = LAYOUT.smallBadge + 10

const zipAsync = (files: AsyncZippable) =>
  new Promise<Uint8Array<ArrayBuffer>>((resolve, reject) =>
    // PNG は圧縮済みなので、まとめるだけにする
    zip(files, { level: 0 }, (err, data) => (err ? reject(err) : resolve(data as Uint8Array<ArrayBuffer>))),
  )
const toBytes = async (blob: Blob) => new Uint8Array(await blob.arrayBuffer())
const pad2 = (n: number) => String(n).padStart(2, '0')

function localTimestamp(d = new Date()): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`
}

/** 案内文と、保存したファイル。キャンセルしたときは file がない */
export type ExportResult = { text: string; file?: { id: number; name: string; folder: string } }

async function save(blob: Blob, filename: string, saveAs: boolean, text: string): Promise<ExportResult> {
  const url = URL.createObjectURL(blob)
  const request: Request = { type: 'save', url, filename, saveAs }
  let result: SaveResponse | undefined
  try {
    result = await chrome.runtime.sendMessage(request)
  } catch {
    // 保存ダイアログを長時間開くと応答が切れる。保存は続いている可能性があるため、URL は残す
  }
  if (!result) throw new Error('保存の結果を確認できませんでした。Chromeのダウンロード一覧を確認してください。')
  URL.revokeObjectURL(url)
  if ('error' in result) throw new Error(result.error)
  if ('canceled' in result) return { text: '保存をキャンセルしました。' }
  const cut = Math.max(result.path.lastIndexOf('/'), result.path.lastIndexOf('\\'))
  return { text, file: { id: result.id, name: result.path.slice(cut + 1), folder: result.path.slice(0, cut) } }
}

async function figmaFile(capture: Capture, capturedAt: string): Promise<Blob> {
  const { size, scale, slices, measured } = capture
  const files: AsyncZippable = {}
  const feedback: Feedback = {
    version: FEEDBACK_VERSION,
    page: { url: location.href, title: document.title, capturedAt },
    viewport: { width: innerWidth, height: innerHeight, dpr: scale },
    size,
    slices: slices.map(({ px }, i) => ({
      file: `slice-${pad2(i + 1)}.png`,
      x: px.x / scale,
      y: px.y / scale,
      width: px.width / scale,
      height: px.height / scale,
    })),
    items: measured,
  }
  files[FEEDBACK_JSON] = new TextEncoder().encode(JSON.stringify(feedback, null, 2))
  for (const [i, { blob }] of slices.entries()) files[feedback.slices[i].file] = await toBytes(blob)
  return new Blob([await zipAsync(files)], { type: 'application/zip' })
}

/** 英数字は単語単位、日本語は1文字単位で折り返す */
function wrap(ctx: Ctx, text: string, width: number): string[] {
  const lines: string[] = []
  let line = ''
  for (const token of text.match(/[\x21-\x7e]+|[^\x21-\x7e]/gu) ?? []) {
    const parts = ctx.measureText(token).width > width ? [...token] : [token]
    for (const part of parts) {
      if (line && ctx.measureText(line + part).width > width) {
        lines.push(line)
        line = part.trimStart()
      } else line += part
    }
  }
  return [...lines, line]
}

function drawBadge(ctx: Ctx, no: number, color: FeedbackItem['color'], cx: number, cy: number, size: number) {
  ctx.beginPath()
  ctx.arc(cx, cy, size / 2 + 1.5, 0, Math.PI * 2)
  ctx.fillStyle = '#FFFFFF'
  ctx.fill()
  ctx.beginPath()
  ctx.arc(cx, cy, size / 2, 0, Math.PI * 2)
  ctx.fillStyle = COLORS[color].hex
  ctx.fill()
  ctx.fillStyle = COLORS[color].ink
  ctx.font = `700 ${no > 99 ? size * 0.38 : size * 0.5}px ${FONT}`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(String(no), cx, cy + 0.5)
}

function drawMarker(ctx: Ctx, { box, shape, color, no }: FeedbackItem) {
  if (shape === 'number') return drawBadge(ctx, no, color, box.x, box.y, LAYOUT.badge)
  const inset = LAYOUT.stroke / 2
  const w = Math.max(0, box.width - LAYOUT.stroke)
  const h = Math.max(0, box.height - LAYOUT.stroke)
  ctx.beginPath()
  if (shape === 'ellipse') ctx.ellipse(box.x + box.width / 2, box.y + box.height / 2, w / 2, h / 2, 0, 0, Math.PI * 2)
  else ctx.roundRect(box.x + inset, box.y + inset, w, h, 4)
  ctx.strokeStyle = COLORS[color].hex
  ctx.lineWidth = LAYOUT.stroke
  ctx.stroke()
  drawBadge(ctx, no, color, box.x, box.y, LAYOUT.smallBadge)
}

/** ポイントとコメントを焼き込んだ画像。長いページは縦に分ける */
export async function flattenToPngs(capture: Capture): Promise<Blob[]> {
  const { size, scale, slices, measured: items } = capture
  const measure = new OffscreenCanvas(1, 1).getContext('2d')!
  measure.font = `400 14px ${FONT}`
  const cards = items.map((item) => {
    const lines = toPlainLines(item.markdown).flatMap((l) => wrap(measure, l, LAYOUT.commentWidth - PAD * 2))
    return { lines, height: PAD * 2 + LAYOUT.smallBadge + (lines.length ? 10 + lines.length * LINE : 0) }
  })
  const ys = stackComments(cards.map((c, i) => ({ y: Math.max(0, items[i].box.y), height: c.height })))
  const cardX = size.width + LAYOUT.commentGap
  const width = items.length ? cardX + LAYOUT.commentWidth + LAYOUT.commentGap : size.width
  const height = Math.max(size.height, ...cards.map((c, i) => ys[i] + c.height + LAYOUT.commentGap))

  const bitmaps = await Promise.all(slices.map(async ({ px, blob }) => ({ px, image: await createImageBitmap(blob) })))
  const totalPx = Math.round(height * scale)
  const blobs: Blob[] = []
  for (let top = 0; top < totalPx; top += FIGMA_MAX_PX) {
    const canvas = new OffscreenCanvas(Math.round(width * scale), Math.min(FIGMA_MAX_PX, totalPx - top))
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = '#F2F2F2'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    for (const { px, image } of bitmaps) ctx.drawImage(image, px.x, px.y - top)
    ctx.setTransform(scale, 0, 0, scale, 0, -top)
    items.forEach((item) => drawMarker(ctx, item))
    cards.forEach((card, i) => {
      ctx.beginPath()
      ctx.roundRect(cardX, ys[i], LAYOUT.commentWidth, card.height, 8)
      ctx.fillStyle = '#FFFFFF'
      ctx.fill()
      ctx.strokeStyle = '#D9D9D9'
      ctx.lineWidth = 1
      ctx.stroke()
      const headY = ys[i] + PAD + LAYOUT.smallBadge / 2
      drawBadge(ctx, items[i].no, items[i].color, cardX + PAD + LAYOUT.smallBadge / 2, headY, LAYOUT.smallBadge)
      ctx.textAlign = 'left'
      ctx.fillStyle = '#5C5C5C'
      ctx.font = `700 12px ${FONT}`
      ctx.fillText(CATEGORIES[items[i].category].label, cardX + PAD + LAYOUT.smallBadge + 8, headY)
      ctx.fillStyle = '#1E1E1E'
      ctx.font = measure.font
      card.lines.forEach((line, n) => ctx.fillText(line, cardX + PAD, ys[i] + PAD + HEAD + LINE * (n + 0.5)))
    })
    blobs.push(await canvas.convertToBlob({ type: 'image/png' }))
  }
  bitmaps.forEach(({ image }) => image.close())
  return blobs
}

const TRUNCATED = '（ページが長いため、途中までを撮影しました）'

function captureItems(items: FeedbackItem[], mode: CaptureMode): Promise<Capture> {
  return captureScreen(mode, () => {
    const visible = mode === 'visible'
    const [ox, oy] = visible ? [scrollX, scrollY] : [0, 0]
    return items
      .map((item) => {
        const box = resolveBox(item)
        return { ...item, box: { ...box, x: box.x - ox, y: box.y - oy } }
      })
      .filter(
        ({ box }) =>
          !visible || (box.x + box.width >= 0 && box.y + box.height >= 0 && box.x <= innerWidth && box.y <= innerHeight),
      )
  })
}

/** 印だけを重ねた1枚の画像。貼り付け用のため、大きすぎるときは縮小する */
export async function captureForClipboard(items: FeedbackItem[], mode: CaptureMode): Promise<{ blob: Blob; note: string }> {
  const { size, scale, slices, measured, truncated } = await captureItems(items, mode)
  const ratio = Math.min(1, CANVAS_MAX_PX / (Math.max(size.width, size.height) * scale))
  const canvas = new OffscreenCanvas(Math.round(size.width * scale * ratio), Math.round(size.height * scale * ratio))
  const ctx = canvas.getContext('2d')!
  ctx.scale(ratio, ratio)
  for (const { px, blob } of slices) {
    const image = await createImageBitmap(blob)
    ctx.drawImage(image, px.x, px.y)
    image.close()
  }
  ctx.scale(scale, scale)
  measured.forEach((item) => drawMarker(ctx, item))
  return { blob: await canvas.convertToBlob({ type: 'image/png' }), note: truncated ? TRUNCATED : '' }
}

/** 撮影して保存する */
export async function exportFeedback(items: FeedbackItem[], mode: CaptureMode, format: ExportFormat, saveAs: boolean): Promise<ExportResult> {
  const capturedAt = localTimestamp()
  const capture = await captureItems(items, mode)
  const name = `screenreview_${(location.hostname || 'page').replace(/[^\w.-]/g, '_')}_${capturedAt.replace(/[-:]/g, '').replace('T', '-')}`
  const note = capture.truncated ? TRUNCATED : ''
  if (format === 'figma') {
    return save(await figmaFile(capture, capturedAt), `${name}.zip`, saveAs, `Figma用ファイルを保存しました。Figmaのプラグインで読み込んでください。${note}`)
  }
  const pngs = await flattenToPngs(capture)
  if (pngs.length === 1) return save(pngs[0], `${name}.png`, saveAs, `画像を保存しました。${note}`)
  const files: AsyncZippable = {}
  for (const [i, png] of pngs.entries()) files[`${name}_${pad2(i + 1)}.png`] = await toBytes(png)
  const archive = new Blob([await zipAsync(files)], { type: 'application/zip' })
  return save(archive, `${name}_png.zip`, saveAs, `画像を${pngs.length}枚に分け、ZIPで保存しました。${note}`)
}
