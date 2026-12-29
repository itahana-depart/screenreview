/**
 * Figma が対応するマークダウンだけを解釈する。
 * https://developers.figma.com/docs/plugins/working-with-rich-text/
 * 対応外の記法は変換せず、文字のまま残す。
 */
export type Run = {
  text: string
  bold?: boolean
  italic?: boolean
  strike?: boolean
  code?: boolean
  link?: string
}
export type LineType = 'p' | 'h' | 'ul' | 'ol' | 'code'
export type Line = { type: LineType; indent: number; no?: number; runs: Run[] }
type Style = Omit<Run, 'text'>

const INLINE: { re: RegExp; style: (m: RegExpExecArray) => Style; raw?: boolean }[] = [
  { re: /`([^`]+)`/, style: () => ({ code: true }), raw: true },
  { re: /\[([^\]]+)\]\(((?:https?:\/\/|mailto:)[^\s)]+)\)/, style: (m) => ({ link: m[2] }) },
  { re: /\*\*(?=\S)(.+?\S|\S)\*\*(?!\*)/, style: () => ({ bold: true }) },
  { re: /(?<![\p{L}\p{N}_])__(?=\S)(.+?\S|\S)__(?![\p{L}\p{N}_])/u, style: () => ({ bold: true }) },
  { re: /~~(?=\S)(.+?\S|\S)~~/, style: () => ({ strike: true }) },
  { re: /(?<!\*)\*(?=[^\s*])(.*?[^\s*])\*(?!\*)/, style: () => ({ italic: true }) },
  { re: /(?<![\p{L}\p{N}_])_(?=[^\s_])(.*?[^\s_])_(?![\p{L}\p{N}_])/u, style: () => ({ italic: true }) },
]

function parseInline(text: string, style: Style = {}): Run[] {
  let first: { m: RegExpExecArray; rule: (typeof INLINE)[number] } | undefined
  for (const rule of INLINE) {
    const m = rule.re.exec(text)
    if (m && (!first || m.index < first.m.index)) first = { m, rule }
  }
  if (!first) return text ? [{ text, ...style }] : []
  const { m, rule } = first
  const inner = { ...style, ...rule.style(m) }
  const before = text.slice(0, m.index)
  return [
    ...(before ? [{ text: before, ...style }] : []),
    ...(rule.raw ? [{ text: m[1], ...inner }] : parseInline(m[1], inner)),
    ...parseInline(text.slice(m.index + m[0].length), style),
  ]
}

export function parseMarkdown(markdown: string): Line[] {
  const lines: Line[] = []
  let inCode = false
  const counters: number[] = []
  for (const raw of markdown.replace(/\r\n?/g, '\n').split('\n')) {
    if (/^\s*```/.test(raw)) {
      inCode = !inCode
      continue
    }
    if (inCode) {
      lines.push({ type: 'code', indent: 0, runs: raw ? [{ text: raw, code: true }] : [] })
      continue
    }
    const list = /^(\s*)(?:([-*])|(\d+)\.)\s+(.*)$/.exec(raw)
    if (list) {
      const indent = Math.min(4, Math.floor(list[1].replace(/\t/g, '  ').length / 2))
      counters.length = indent + 1
      const runs = parseInline(list[4])
      if (list[2]) {
        counters[indent] = 0
        lines.push({ type: 'ul', indent, runs })
      } else {
        counters[indent] = (counters[indent] ?? 0) + 1
        lines.push({ type: 'ol', indent, no: counters[indent], runs })
      }
      continue
    }
    counters.length = 0
    const heading = /^#{1,2}\s+(.*)$/.exec(raw)
    lines.push(
      heading
        ? { type: 'h', indent: 0, runs: parseInline(heading[1]) }
        : { type: 'p', indent: 0, runs: parseInline(raw) },
    )
  }
  while (lines.length && !lines[lines.length - 1].runs.length) lines.pop()
  while (lines.length && !lines[0].runs.length) lines.shift()
  return lines
}

/** 書式なしの1行ずつの文字列。withUrl でリンク先も残す */
export function toPlainLines(markdown: string, withUrl = false): string[] {
  return parseMarkdown(markdown).map((line) => {
    const text = line.runs.map((r) => (withUrl && r.link && r.link !== r.text ? `${r.text}（${r.link}）` : r.text)).join('')
    const pad = '  '.repeat(line.indent)
    if (line.type === 'ul') return `${pad}・${text}`
    if (line.type === 'ol') return `${pad}${line.no}. ${text}`
    return text
  })
}

/** 課題管理ツールなどに貼り付けるための文章。例: 1：メモ：見出しを直す */
export function toShareText(items: { no: number; label: string; markdown: string }[]): string {
  return items.map(({ no, label, markdown }) => `${no}：${label}：${toPlainLines(markdown, true).join('\n').trim()}`).join('\n\n')
}
