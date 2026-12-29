import { useEffect, useRef, useState } from 'react'
import { CATEGORIES, CATEGORY_IDS, SHAPES, type Box, type CategoryId, type ColorId, type FeedbackItem } from '../../../packages/schema/src'
import { ColorPicker } from './ColorPicker'
import { Icon } from './icons'
import { MarkdownPreview } from './MarkdownPreview'

type Props = {
  item: FeedbackItem
  box: Box
  onChange(patch: { markdown?: string; color?: ColorId; category?: CategoryId }): void
  onDelete(): void
  onClose(): void
}

const WIDTH = 320
const HEIGHT = 330
const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(v, Math.max(min, max)))

/** 対象の右、入らなければ左に、画面内に収まるように置く */
function place(box: Box) {
  const left = box.x - scrollX
  const right = left + box.width + 24
  const x = right + WIDTH <= innerWidth - 8 ? right : left - WIDTH - 24
  return { left: clamp(x, 8, innerWidth - WIDTH - 8), top: clamp(box.y - scrollY - 14, 8, innerHeight - HEIGHT - 80) }
}

/** 入力欄の「元に戻す」が効くよう、可能なら通常の入力として挿入する */
function insert(el: HTMLTextAreaElement, text: string, selectFrom: number, selectTo: number) {
  el.focus()
  const start = el.selectionStart
  if (!document.execCommand('insertText', false, text)) {
    el.setRangeText(text, start, el.selectionEnd, 'end')
    el.dispatchEvent(new Event('input', { bubbles: true }))
  }
  el.setSelectionRange(start + selectFrom, start + selectTo)
}

function surround(el: HTMLTextAreaElement, before: string, after: string, placeholder: string) {
  const text = el.value.slice(el.selectionStart, el.selectionEnd) || placeholder
  insert(el, before + text + after, before.length, before.length + text.length)
}

function prefixLines(el: HTMLTextAreaElement, prefix: (i: number) => string) {
  const start = el.value.lastIndexOf('\n', el.selectionStart - 1) + 1
  const next = el.value.indexOf('\n', el.selectionEnd)
  const end = next < 0 ? el.value.length : next
  const text = el.value.slice(start, end).split('\n').map((l, i) => prefix(i) + l).join('\n')
  el.setSelectionRange(start, end)
  insert(el, text, text.length, text.length)
}

export function Editor({ item, box, onChange, onDelete, onClose }: Props) {
  const ref = useRef<HTMLTextAreaElement>(null)
  const [preview, setPreview] = useState(false)
  const [position] = useState(() => place(box))
  useEffect(() => {
    if (!preview) ref.current?.focus({ preventScroll: true })
  }, [preview])

  const tool = (label: string, content: React.ReactNode, run: (el: HTMLTextAreaElement) => void) => (
    <button type="button" className="icon small" title={label} aria-label={label} disabled={preview} onClick={() => ref.current && run(ref.current)}>
      {content}
    </button>
  )

  return (
    <section
      className="panel editor"
      style={position}
      aria-label={`#${item.no} のコメント`}
      onKeyDown={(e) => {
        // 日本語入力の確定・取り消しでは閉じない
        if (e.nativeEvent.isComposing) return
        if (e.key === 'Escape' || (e.key === 'Enter' && (e.metaKey || e.ctrlKey))) {
          e.preventDefault()
          e.stopPropagation() // ツールの選択は解除しない
          onClose()
        }
      }}
    >
      <header>
        <strong>#{item.no} {SHAPES[item.shape]}</strong>
        <select aria-label="属性" value={item.category} onChange={(e) => onChange({ category: e.target.value as CategoryId })}>
          {CATEGORY_IDS.map((id) => <option key={id} value={id}>{CATEGORIES[id].label}</option>)}
        </select>
      </header>
      <ColorPicker value={item.color} onChange={(color) => onChange({ color })} />
      <div className="format" role="toolbar" aria-label="書式">
        {tool('太字', <b>B</b>, (el) => surround(el, '**', '**', '太字'))}
        {tool('斜体', <i>I</i>, (el) => surround(el, '*', '*', '斜体'))}
        {tool('取り消し線', <s>S</s>, (el) => surround(el, '~~', '~~', '取り消し'))}
        {tool('見出し', 'H', (el) => prefixLines(el, () => '## '))}
        {tool('箇条書き', <Icon name="ul" />, (el) => prefixLines(el, () => '- '))}
        {tool('番号リスト', '1.', (el) => prefixLines(el, (i) => `${i + 1}. `))}
        {tool('リンク', <Icon name="link" />, (el) => surround(el, '[', '](https://)', 'リンク'))}
        {tool('コード', '<>', (el) => surround(el, '`', '`', 'code'))}
        <button type="button" className="small toggle" aria-pressed={preview} onClick={() => setPreview(!preview)}>プレビュー</button>
      </div>
      {preview ? (
        <div className="preview"><MarkdownPreview markdown={item.markdown} /></div>
      ) : (
        <textarea ref={ref} value={item.markdown} placeholder="コメント（マークダウン可）" aria-label="コメント" onChange={(e) => onChange({ markdown: e.target.value })} />
      )}
      <footer>
        <button type="button" className="danger" onClick={onDelete}><Icon name="trash" />削除</button>
        <button type="button" className="primary" onClick={onClose}>完了</button>
      </footer>
    </section>
  )
}
