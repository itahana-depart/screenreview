import type { Box } from './types'

/** Figma の画像上限（幅・高さとも） */
export const FIGMA_MAX_PX = 4096

export const LAYOUT = {
  badge: 28,
  /** 枠の左上に付ける番号の直径 */
  smallBadge: 22,
  stroke: 3,
  commentWidth: 320,
  /** ページ画像とコメント列の間 */
  commentGap: 40,
  /** コメント同士の間 */
  cardGap: 12,
} as const

/** 実ピクセルの範囲を、上限以下のタイルに分ける。すき間も重なりもない */
export function splitIntoSlices(widthPx: number, heightPx: number, maxPx = FIGMA_MAX_PX): Box[] {
  const slices: Box[] = []
  for (let y = 0; y < heightPx; y += maxPx) {
    for (let x = 0; x < widthPx; x += maxPx) {
      slices.push({ x, y, width: Math.min(maxPx, widthPx - x), height: Math.min(maxPx, heightPx - y) })
    }
  }
  return slices
}

/** コメントを対象の高さに寄せて縦に並べる。重なる場合は下へずらす。戻り値は入力と同じ順のY座標 */
export function stackComments(cards: { y: number; height: number }[], gap: number = LAYOUT.cardGap): number[] {
  const result = new Array<number>(cards.length)
  let bottom = 0
  cards
    .map((card, index) => ({ ...card, index }))
    .sort((a, b) => a.y - b.y || a.index - b.index)
    .forEach((card) => {
      const y = Math.max(card.y, bottom)
      result[card.index] = y
      bottom = y + card.height + gap
    })
  return result
}
