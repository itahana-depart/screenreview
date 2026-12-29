import { existsSync, readFileSync } from 'node:fs'
import { zipSync } from 'fflate'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { buildFeedback } from '../apps/figma-plugin/src/build'
import { readFeedbackFile } from '../apps/figma-plugin/src/read-file'
import type { Feedback, FeedbackItem } from '../packages/schema/src'

/** Figma の代わり。実機の描画は確かめられないため、構成・座標・呼び出し方だけを見る */
class FakeNode {
  name = ''; x = 0; y = 0; width = 100; height = 100; locked = false
  characters = ''; fontName: unknown; children: FakeNode[] = []; parent?: FakeNode
  ranges: [string, number, number, unknown][] = []
  removed = false
  _annotations: unknown[] = []
  constructor(public type: string) {}
  set annotations(v: unknown[]) {
    if (annotationsError) throw new Error(annotationsError)
    this._annotations = v
  }
  resize(w: number, h: number) {
    if (w < 0.01 || h < 0.01) throw new Error('resize')
    this.width = w; this.height = h
  }
  appendChild(n: FakeNode) { n.parent = this; this.children.push(n) }
  remove() { this.removed = true }
  private range(kind: string, s: number, e: number, v: unknown) {
    if (!(s >= 0 && s < e && e <= this.characters.length)) throw new Error(`range ${kind} ${s}-${e}`)
    this.ranges.push([kind, s, e, v])
  }
  setRangeFontName(s: number, e: number, v: { family: string; style: string }) {
    if (!loaded.has(`${v.family}/${v.style}`)) throw new Error('unloaded font')
    this.range('font', s, e, v)
  }
  setRangeFills(s: number, e: number, v: unknown) { this.range('fills', s, e, v) }
  setRangeHyperlink(s: number, e: number, v: unknown) { this.range('link', s, e, v) }
  setRangeTextDecoration(s: number, e: number, v: unknown) { this.range('deco', s, e, v) }
  setRangeFontSize(s: number, e: number, v: unknown) { this.range('size', s, e, v) }
  setRangeListOptions(s: number, e: number, v: unknown) { this.range('list', s, e, v) }
  setRangeIndentation(s: number, e: number, v: unknown) { this.range('indent', s, e, v) }
}
let annotationsError = ''
let missingFonts: string[] = []
const loaded = new Set<string>()
let created: FakeNode[] = []
const make = (type: string) => () => { const n = new FakeNode(type); created.push(n); return n }
const addCategory = vi.fn(async ({ label }: { label: string }) => ({ id: `new-${label}` }))
const existing = { x: 1000, y: 50, width: 500 }

beforeEach(() => {
  annotationsError = ''; missingFonts = []; loaded.clear(); created = []; addCategory.mockClear()
  vi.stubGlobal('figma', {
    loadFontAsync: async ({ family, style }: { family: string; style: string }) => {
      if (missingFonts.includes(family)) throw new Error(`no font ${family}`)
      loaded.add(`${family}/${style}`)
    },
    createFrame: make('FRAME'), createText: make('TEXT'), createRectangle: make('RECTANGLE'), createEllipse: make('ELLIPSE'),
    createImage: (b: Uint8Array) => ({ hash: `h${b[0]}` }),
    annotations: {
      getAnnotationCategoriesAsync: async () => [{ id: 'dev', label: 'Development' }],
      addAnnotationCategoryAsync: addCategory,
    },
    currentPage: { children: [existing], selection: [] },
    viewport: { scrollAndZoomIntoView: () => {} },
  })
})

const item = (no: number, patch: Partial<FeedbackItem>): FeedbackItem => ({
  id: String(no), no, shape: 'number', color: 'red', category: 'memo', markdown: 'x', box: { x: 100, y: 100, width: 0, height: 0 }, ...patch,
})
const feedback: Feedback = {
  version: 1, page: { url: 'https://example.com/', title: '題名', capturedAt: '2026-12-28T20:00:00' },
  viewport: { width: 1440, height: 900, dpr: 2 }, size: { width: 1440, height: 3000 },
  slices: [{ file: 'a.png', x: 0, y: 0, width: 1440, height: 2048 }, { file: 'b.png', x: 0, y: 2048, width: 1440, height: 952 }],
  items: [
    item(1, { markdown: '## 見出し\n**太字**と*斜体*\n\n- `a_b`\n  1. [L](https://x.jp)\n~~消~~' }),
    item(2, { shape: 'rect', category: 'development', box: { x: 10, y: 2000, width: 300, height: 100 } }),
    item(3, { shape: 'ellipse', markdown: '  ', box: { x: 5, y: 5, width: 40, height: 40 } }),
  ],
}
const pack = (fb: unknown, files: Record<string, Uint8Array> = { 'a.png': new Uint8Array([1]), 'b.png': new Uint8Array([2]) }) =>
  zipSync({ 'feedback.json': new TextEncoder().encode(JSON.stringify(fb)), ...files })
const run = async (withAnnotations = true) => ({
  result: await buildFeedback({ ...(await readFeedbackFile(pack(feedback))), withAnnotations }),
  root: created.find((n) => n.name.startsWith('FB｜'))!,
})
const child = (n: FakeNode, name: string) => n.children.find((c) => c.name === name)!

describe('プラグインでの配置', () => {
  it('ページ・マーカー・コメントを別レイヤーにする', async () => {
    const { root, result } = await run()
    expect(root.name).toBe('FB｜題名｜2026-12-28')
    expect(root.children.map((c) => c.name)).toEqual(['Page', 'Markers', 'Comments'])
    expect([root.x, root.y]).toEqual([1700, 50]) // 既存の要素の右側
    const page = child(root, 'Page')
    expect(page.locked).toBe(true)
    expect(page.children.map((c) => [c.name, c.y, c.height])).toEqual([['slice-01', 0, 2048], ['slice-02', 2048, 952]])
    expect(child(root, 'Markers').children.map((c) => [c.name, c.x, c.y])).toEqual([['#1 番号', 86, 86], ['#2 四角枠', 10, 2000], ['#3 丸', 5, 5]])
    expect(child(root, 'Comments').children.map((c) => c.name)).toEqual(['#1 メモ', '#2 Development', '#3 メモ'])
    expect(result).toEqual({ items: 3, annotated: 2, annotationError: undefined })
  })
  it('アノテーションは既存カテゴリを使い、ないものだけ追加する。空のコメントには付けない', async () => {
    const markers = child((await run()).root, 'Markers').children
    expect(markers[1]._annotations).toEqual([{ labelMarkdown: 'x', categoryId: 'dev' }])
    expect(markers[0]._annotations).toMatchObject([{ categoryId: 'new-メモ' }])
    expect(markers[2]._annotations).toEqual([])
    expect(addCategory).toHaveBeenCalledTimes(1)
  })
  it('コメントの書式を文字範囲に反映する', async () => {
    await run()
    const body = created.find((n) => n.name === '本文')!
    expect(body.characters).toBe('見出し\n太字と斜体\n\na_b\nL\n消')
    const at = (kind: string) => body.ranges.filter((r) => r[0] === kind).map((r) => body.characters.slice(r[1], r[2]))
    expect(at('size')).toEqual(['見出し'])
    expect(at('list')).toEqual(['a_b', 'L'])
    expect(at('link')).toEqual(['L'])
    expect(at('deco')).toEqual(['L', '消'])
  })
  it('アノテーションを付けられなくても、配置は残す', async () => {
    annotationsError = 'plan'
    const { root, result } = await run()
    expect(result).toMatchObject({ annotated: 0, annotationError: expect.stringContaining('plan') })
    expect(root.removed).toBe(false)
    annotationsError = ''
    expect((await run(false)).result).toEqual({ items: 3, annotated: 0 })
  })
  it('フォントがなければ Inter で代用し、途中で失敗したら配置を消す', async () => {
    missingFonts = ['Noto Sans JP', 'Roboto Mono']
    await run()
    created = []
    ;(globalThis as unknown as { figma: { createImage: unknown } }).figma.createImage = () => { throw new Error('Image is too large') }
    await expect(run()).rejects.toThrow('too large')
    expect(created[0].removed).toBe(true)
  })
})

describe('ファイルの読み込み', () => {
  it('違うファイルや壊れたファイルを、わかる文言で断る', async () => {
    await expect(readFeedbackFile(new Uint8Array([1, 2, 3]))).rejects.toThrow('ZIPファイルとして')
    await expect(readFeedbackFile(zipSync({ 'x.txt': new Uint8Array() }))).rejects.toThrow('Figma用ファイルではありません')
    await expect(readFeedbackFile(pack(feedback, {}))).rejects.toThrow('a.png')
  })
  it.runIf(existsSync('samples/sample-figma.zip'))('拡張機能が実際に書き出したファイルを取り込める', async () => {
    const data = await readFeedbackFile(new Uint8Array(readFileSync('samples/sample-figma.zip')))
    expect(await buildFeedback({ ...data, withAnnotations: true })).toMatchObject({ items: 4, annotated: 4 })
  })
})
