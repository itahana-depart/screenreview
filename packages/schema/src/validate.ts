import { CATEGORIES, COLORS, FEEDBACK_VERSION, SHAPES, type Feedback } from './types'

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const isBox = (v: unknown) =>
  isObj(v) && isNum(v.x) && isNum(v.y) && isNum(v.width) && isNum(v.height) && v.width >= 0 && v.height >= 0
const has = (map: object, key: unknown) => typeof key === 'string' && Object.prototype.hasOwnProperty.call(map, key)

/** 読み込んだ JSON を確認する。不正なら、利用者に見せられる文言で例外を投げる */
export function parseFeedback(json: string): Feedback {
  let data: unknown
  try {
    data = JSON.parse(json)
  } catch {
    throw new Error('feedback.json を読み取れません。ファイルが壊れている可能性があります。')
  }
  if (!isObj(data)) throw new Error('feedback.json の形式が正しくありません。')
  if (data.version !== FEEDBACK_VERSION) {
    throw new Error(`対応していないバージョンのファイルです（version: ${String(data.version)}）。`)
  }
  const fail = (where: string): never => {
    throw new Error(`feedback.json の内容が正しくありません（${where}）。`)
  }
  const { page, viewport, size, slices, items } = data
  if (!isObj(page) || ![page.url, page.title, page.capturedAt].every((v) => typeof v === 'string')) fail('page')
  if (!isObj(viewport) || ![viewport.width, viewport.height, viewport.dpr].every(isNum)) fail('viewport')
  if (!isObj(size) || !isNum(size.width) || !isNum(size.height) || size.width <= 0 || size.height <= 0) fail('size')
  if (!Array.isArray(slices) || !slices.every((s) => isBox(s) && typeof s.file === 'string')) fail('slices')
  if (!Array.isArray(items)) return fail('items')
  items.forEach((item, i) => {
    const ok =
      isObj(item) &&
      typeof item.id === 'string' &&
      isNum(item.no) &&
      has(SHAPES, item.shape) &&
      has(COLORS, item.color) &&
      has(CATEGORIES, item.category) &&
      typeof item.markdown === 'string' &&
      isBox(item.box)
    if (!ok) fail(`items[${i}]`)
  })
  return data as Feedback
}
