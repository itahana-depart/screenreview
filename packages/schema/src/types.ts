/** 拡張機能とFigmaプラグインで共有するデータ形式 */

export const FEEDBACK_VERSION = 1
export const FEEDBACK_JSON = 'feedback.json'

/** ink はその色の上に載せる文字色 */
export const COLORS = {
  red: { label: '赤', hex: '#E5342B', ink: '#FFFFFF' },
  orange: { label: 'オレンジ', hex: '#F28A1C', ink: '#1E1E1E' },
  yellow: { label: '黄', hex: '#FFD21F', ink: '#1E1E1E' },
  green: { label: '緑', hex: '#14873E', ink: '#FFFFFF' },
  blue: { label: '青', hex: '#1769E0', ink: '#FFFFFF' },
  violet: { label: '紫', hex: '#7A3FE0', ink: '#FFFFFF' },
  pink: { label: 'ピンク', hex: '#D62F86', ink: '#FFFFFF' },
} as const
export type ColorId = keyof typeof COLORS
export const COLOR_IDS = Object.keys(COLORS) as ColorId[]

/** label は Figma のアノテーションカテゴリ名と対応させる */
export const CATEGORIES = {
  memo: { label: 'メモ', figmaColor: 'yellow' },
  development: { label: 'Development', figmaColor: 'blue' },
  interaction: { label: 'Interaction', figmaColor: 'violet' },
  accessibility: { label: 'Accessibility', figmaColor: 'green' },
  content: { label: 'Content', figmaColor: 'orange' },
} as const
export type CategoryId = keyof typeof CATEGORIES
export const CATEGORY_IDS = Object.keys(CATEGORIES) as CategoryId[]

export const SHAPES = { number: '番号', ellipse: '丸', rect: '四角枠' } as const
export type Shape = keyof typeof SHAPES

export type Box = { x: number; y: number; width: number; height: number }

/** 対象要素と、その要素の大きさに対する相対位置（0〜1） */
export type Anchor = { selector: string; rx: number; ry: number; rw: number; rh: number }

export type FeedbackItem = {
  id: string
  no: number
  shape: Shape
  color: ColorId
  category: CategoryId
  markdown: string
  /** ページ左上からの表示サイズ（CSS px）。番号は width / height が 0 */
  box: Box
  anchor?: Anchor
}

export type Slice = Box & { file: string }

export type Feedback = {
  version: typeof FEEDBACK_VERSION
  page: { url: string; title: string; capturedAt: string }
  viewport: { width: number; height: number; dpr: number }
  /** 撮影範囲の表示サイズ（CSS px） */
  size: { width: number; height: number }
  slices: Slice[]
  items: FeedbackItem[]
}
