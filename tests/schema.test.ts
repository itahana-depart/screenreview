import { describe, expect, it } from 'vitest'
import { COLORS, parseFeedback, parseMarkdown, splitIntoSlices, stackComments, toPlainLines, toShareText } from '../packages/schema/src'

const inline = (s: string) => parseMarkdown(s)[0].runs

describe('parseMarkdown', () => {
  it('対応する文字書式を読み取る', () => {
    expect(inline('a **b** *c* ~~d~~ `e` [f](https://x.jp/)')).toEqual([
      { text: 'a ' }, { text: 'b', bold: true }, { text: ' ' }, { text: 'c', italic: true }, { text: ' ' },
      { text: 'd', strike: true }, { text: ' ' }, { text: 'e', code: true }, { text: ' ' },
      { text: 'f', link: 'https://x.jp/' },
    ])
  })
  it('入れ子の書式と日本語の隣接を扱う', () => {
    expect(inline('この**太字*斜体*です**を')).toEqual([
      { text: 'この' }, { text: '太字', bold: true }, { text: '斜体', bold: true, italic: true },
      { text: 'です', bold: true }, { text: 'を' },
    ])
  })
  it('snake_case・掛け算・コード内を書式にしない', () => {
    for (const s of ['my_var_name', '__init__x', '2 * 3 * 4']) expect(inline(s)).toEqual([{ text: s }])
    expect(inline('`**a**`')).toEqual([{ text: '**a**', code: true }])
  })
  it('危険なリンクと対応外の記法は文字のまま残す', () => {
    for (const s of ['[x](javascript:alert(1))', '> 引用', '| a | b |', '### 見出し3'])
      expect(inline(s).map((r) => r.text).join('')).toBe(s)
    expect(inline('[x](javascript:alert(1))')[0].link).toBeUndefined()
  })
  it('見出し・リスト・コードブロック・前後の空行を扱う', () => {
    const md = '\n# 見出し\n1. a\n5. b\n  - c\n2. d\n\n1. e\n```\n**x**\n```\n\n'
    expect(parseMarkdown(md).map((l) => [l.type, l.indent, l.no])).toEqual([
      ['h', 0, undefined], ['ol', 0, 1], ['ol', 0, 2], ['ul', 1, undefined], ['ol', 0, 3],
      ['p', 0, undefined], ['ol', 0, 1], ['code', 0, undefined],
    ])
    expect(toPlainLines('- **a**\n  1. b')).toEqual(['・a', '  1. b'])
    expect(parseMarkdown('')).toEqual([])
  })
  it('貼り付け用の文章にする', () => {
    expect(toShareText([
      { no: 1, label: 'メモ', markdown: '**あ**\n- [い](https://x.jp/)' }, { no: 2, label: 'Interaction', markdown: '' },
    ])).toBe('1：メモ：あ\n・い（https://x.jp/）\n\n2：Interaction：')
  })
})

describe('splitIntoSlices', () => {
  it('上限以下で、すき間なく全体を覆う', () => {
    const s = splitIntoSlices(5000, 10000)
    expect(s).toHaveLength(6)
    expect(s.every((b) => b.width <= 4096 && b.height <= 4096)).toBe(true)
    expect(s.reduce((a, b) => a + b.width * b.height, 0)).toBe(5000 * 10000)
    expect(splitIntoSlices(2880, 4096)).toHaveLength(1)
  })
})

it('stackComments は重ならないように下へずらす', () => {
  expect(stackComments([{ y: 500, height: 50 }, { y: 0, height: 100 }, { y: 10, height: 100 }], 10)).toEqual([500, 0, 110])
})

it('番号の文字は背景に対して 4:1 以上のコントラストがある', () => {
  const lum = (hex: string) => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
      .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
    return 0.2126 * r + 0.7152 * g + 0.0722 * b
  }
  for (const { hex, ink } of Object.values(COLORS)) {
    const [a, b] = [lum(hex), lum(ink)].sort((x, y) => y - x)
    expect((a + 0.05) / (b + 0.05)).toBeGreaterThan(4)
  }
})

describe('parseFeedback', () => {
  const ok = {
    version: 1, page: { url: 'u', title: 't', capturedAt: 'd' }, viewport: { width: 1, height: 1, dpr: 1 },
    size: { width: 1, height: 1 }, slices: [],
    items: [{ id: 'a', no: 1, shape: 'rect', color: 'red', category: 'memo', markdown: '', box: { x: 0, y: 0, width: 1, height: 1 } }],
  }
  it('正しいデータを受け入れ、不正なデータを拒む', () => {
    expect(parseFeedback(JSON.stringify(ok)).items).toHaveLength(1)
    expect(() => parseFeedback('{')).toThrow('壊れている')
    expect(() => parseFeedback(JSON.stringify({ ...ok, version: 9 }))).toThrow('バージョン')
    expect(() => parseFeedback(JSON.stringify({ ...ok, items: [{ ...ok.items[0], color: 'toString' }] }))).toThrow('items[0]')
    expect(() => parseFeedback(JSON.stringify({ ...ok, size: { width: 0, height: 1 } }))).toThrow('size')
  })
})
