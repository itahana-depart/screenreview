import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { CATEGORIES, COLORS, SHAPES, toPlainLines, toShareText, type Box, type FeedbackItem, type Shape } from '../../../packages/schema/src'
import type { CaptureMode } from './capture'
import { ColorPicker } from './ColorPicker'
import { CopyPanel } from './CopyPanel'
import { Editor } from './Editor'
import { captureForClipboard, exportFeedback, type ExportFormat, type ExportResult } from './export'
import { Icon } from './icons'
import { Marker } from './Marker'
import type { Request } from './messages'
import { createAnchor, resolveBox } from './position'
import { currentPageKey, DEFAULT_SETTINGS, loadPage, loadSettings, savePage, saveSettings, type PageData, type Settings, type StoredItem } from './storage'

type Tool = 'select' | Shape
type Toast = { text: string; file?: ExportResult['file']; error?: boolean; undo?: () => void; image?: Blob }
const TOOLS: { id: Tool; label: string }[] = [
  { id: 'select', label: '選択・ページ操作' },
  { id: 'number', label: '番号（クリック）' },
  { id: 'ellipse', label: '丸（ドラッグ）' },
  { id: 'rect', label: '四角枠（ドラッグ）' },
]
const MIN_DRAG = 8
const message = (e: unknown) =>
  /Extension context invalidated/i.test(String(e))
    ? '拡張機能が更新されました。ページを再読み込みしてください。'
    : e instanceof Error ? e.message : String(e)

export function App({ onQuit }: { onQuit(): void }) {
  const [key, setKey] = useState(currentPageKey)
  const [page, setPage] = useState<PageData | null>(null)
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS)
  const [tool, setTool] = useState<Tool>('number')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [panel, setPanel] = useState<'list' | 'copy' | 'export' | null>(null)
  const [draft, setDraft] = useState<{ x: number; y: number; box: Box } | null>(null)
  const [mode, setMode] = useState<CaptureMode>('page')
  const [busy, setBusy] = useState(false)
  const [toast, setToast] = useState<Toast | null>(null)
  const [, setTick] = useState('')
  const pageRef = useRef(page)
  pageRef.current = page

  const fail = useCallback((e: unknown) => setToast({ text: message(e), error: true }), [])

  useEffect(() => {
    loadSettings().then(setSettings, fail)
  }, [fail])

  useEffect(() => {
    let ignore = false
    setPage(null)
    setSelectedId(null)
    loadPage(key).then((data) => {
      if (!ignore) setPage(data ?? { url: location.href, title: document.title, viewportWidth: innerWidth, items: [] })
    }, fail)
    return () => { ignore = true }
  }, [key, fail])

  // 画面幅・スクロール・ページの変化に合わせて位置を直す。位置が変わったときだけ再描画する
  useEffect(() => {
    let frame = 0
    const update = () => {
      frame = 0
      setKey(currentPageKey())
      setTick(JSON.stringify(pageRef.current?.items.map(resolveBox)))
    }
    const schedule = () => { frame ||= requestAnimationFrame(update) }
    addEventListener('resize', schedule)
    addEventListener('scroll', schedule, { capture: true, passive: true })
    const timer = setInterval(schedule, 500)
    return () => {
      removeEventListener('resize', schedule)
      removeEventListener('scroll', schedule, { capture: true })
      clearInterval(timer)
      cancelAnimationFrame(frame)
    }
  }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.isComposing) setTool('select')
    }
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  }, [])

  useEffect(() => {
    // 保存先は、読み終わるまで消さない
    if (!toast || toast.file || toast.image) return
    const timer = setTimeout(() => setToast(null), toast.error ? 10000 : 6000)
    return () => clearTimeout(timer)
  }, [toast])

  const update = useCallback((change: (items: StoredItem[]) => StoredItem[]) => {
    const current = pageRef.current
    if (!current) return
    const items = change(current.items)
    const next: PageData = {
      ...current,
      title: document.title,
      viewportWidth: current.items.length ? current.viewportWidth : innerWidth,
      items,
    }
    pageRef.current = next
    setPage(next)
    savePage(key, next).catch(fail)
  }, [key, fail])

  const items = useMemo<FeedbackItem[]>(() => (page?.items ?? []).map((item, i) => ({ ...item, no: i + 1 })), [page])
  const selected = items.find((i) => i.id === selectedId)
  const patch = (id: string, value: Partial<StoredItem>) => update((list) => list.map((i) => (i.id === id ? { ...i, ...value } : i)))
  const changeSettings = (value: Partial<Settings>) => {
    const next = { ...settings, ...value }
    setSettings(next)
    saveSettings(next).catch(fail)
  }

  function add(shape: Shape, box: Box) {
    // crypto.randomUUID は http のページでは使えない
    const id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
    update((list) => [...list, { id, shape, color: settings.color, category: settings.category, markdown: '', box, anchor: createAnchor(box) }])
    setSelectedId(id)
    setPanel(null)
  }

  function remove(ids: string[]) {
    const before = pageRef.current?.items ?? []
    const removedKey = key
    update((list) => list.filter((i) => !ids.includes(i.id)))
    setSelectedId(null)
    setToast({
      text: `${ids.length}件を削除しました`,
      undo: () => {
        if (currentPageKey() === removedKey) update(() => before)
        setToast(null)
      },
    })
  }

  function move(index: number, by: number) {
    update((list) => {
      const next = [...list]
      const [item] = next.splice(index, 1)
      next.splice(index + by, 0, item)
      return next
    })
  }

  function reveal(item: FeedbackItem) {
    const box = resolveBox(item)
    window.scrollTo({ top: Math.max(0, box.y - innerHeight / 3), behavior: 'instant' })
    setSelectedId(null)
    // スクロール後の位置に入力欄を出す
    requestAnimationFrame(() => setSelectedId(item.id))
  }

  async function runExport(format: ExportFormat) {
    setSelectedId(null)
    setPanel(null)
    setToast(null)
    setBusy(true)
    try {
      setToast(await exportFeedback(items, mode, format, settings.saveAs))
    } catch (e) {
      fail(e)
    } finally {
      setBusy(false)
    }
  }

  async function writeImage(image: Blob, note = '') {
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': image })])
      setToast({ text: `画像をコピーしました。${note}` })
    } catch {
      // 撮影に時間がかかると、クリックした直後とみなされずに断られることがある
      setToast({ text: `画像の準備ができました。もう一度ボタンを押してください。${note}`, image })
    }
  }

  async function runCopyImage() {
    setSelectedId(null)
    setPanel(null)
    setToast(null)
    setBusy(true)
    try {
      const { blob, note } = await captureForClipboard(items, mode)
      await writeImage(blob, note)
    } catch (e) {
      fail(e)
    } finally {
      setBusy(false)
      setPanel('copy')
    }
  }

  function showFile(id: number) {
    const request: Request = { type: 'show-download', id }
    chrome.runtime.sendMessage(request).catch(fail)
  }

  const drawing = tool !== 'select'
  const draw = {
    onPointerDown(e: React.PointerEvent) {
      if (e.button !== 0 || !page) return
      e.preventDefault()
      if (tool === 'number') return add('number', { x: e.pageX, y: e.pageY, width: 0, height: 0 })
      e.currentTarget.setPointerCapture(e.pointerId)
      setSelectedId(null)
      setDraft({ x: e.pageX, y: e.pageY, box: { x: e.pageX, y: e.pageY, width: 0, height: 0 } })
    },
    onPointerMove(e: React.PointerEvent) {
      if (!draft) return
      const box = { x: Math.min(draft.x, e.pageX), y: Math.min(draft.y, e.pageY), width: Math.abs(e.pageX - draft.x), height: Math.abs(e.pageY - draft.y) }
      setDraft({ ...draft, box })
    },
    onPointerUp() {
      if (!draft) return
      setDraft(null)
      if (tool !== 'select' && draft.box.width >= MIN_DRAG && draft.box.height >= MIN_DRAG) add(tool, draft.box)
      else setToast({ text: 'ドラッグして範囲を囲んでください' })
    },
    onPointerCancel: () => setDraft(null),
  }

  if (busy) return null
  return (
    <>
      {drawing && <div className="canvas" {...draw} />}
      {draft && (
        <div className="draft" style={{ left: draft.box.x, top: draft.box.y, width: draft.box.width, height: draft.box.height, borderColor: COLORS[settings.color].hex, borderRadius: tool === 'ellipse' ? '50%' : 4 }} />
      )}
      {items.map((item) => (
        <Marker
          key={item.id} item={item} box={resolveBox(item)} selected={item.id === selectedId} drawing={drawing}
          onOpen={() => setSelectedId(item.id)}
          onMove={(box) => patch(item.id, { box, anchor: createAnchor(box) })}
        />
      ))}
      {selected && (
        <Editor
          key={selected.id} item={selected} box={resolveBox(selected)}
          onChange={(value) => {
            patch(selected.id, value)
            const { color, category } = value
            if (color || category) changeSettings({ ...(color && { color }), ...(category && { category }) })
          }}
          onDelete={() => remove([selected.id])}
          onClose={() => setSelectedId(null)}
        />
      )}

      <div className="dock">
        {toast && (
          <div className="panel toast" role={toast.error ? 'alert' : 'status'} data-error={!!toast.error}>
            <span>
              {toast.text}
              {toast.file && <span className="saved"><strong>{toast.file.name}</strong><small>保存先: {toast.file.folder}</small></span>}
            </span>
            {toast.file && <button type="button" onClick={() => showFile(toast.file!.id)}>フォルダを開く</button>}
            {toast.image && <button type="button" onClick={() => void writeImage(toast.image!)}>コピーする</button>}
            {toast.undo && <button type="button" onClick={toast.undo}>元に戻す</button>}
            <button type="button" className="icon small" aria-label="通知を閉じる" onClick={() => setToast(null)}><Icon name="close" /></button>
          </div>
        )}
        {panel === 'list' && (
          <section className="panel list" aria-label="コメント一覧">
            <header>
              <strong>コメント {items.length}件</strong>
              {items.length > 0 && <button type="button" className="danger" onClick={() => remove(items.map((i) => i.id))}>すべて削除</button>}
            </header>
            {items.length === 0 && <p className="empty">ツールを選び、ページ上に置いてください</p>}
            <ol>
              {items.map((item, i) => (
                <li key={item.id}>
                  <button type="button" className="row" onClick={() => reveal(item)}>
                    <span className="badge" style={{ background: COLORS[item.color].hex, color: COLORS[item.color].ink }}>{item.no}</span>
                    <span className="summary">
                      <small>{CATEGORIES[item.category].label}・{SHAPES[item.shape]}</small>
                      <span>{toPlainLines(item.markdown).find((l) => l.trim()) || '（コメントなし）'}</span>
                    </span>
                  </button>
                  <button type="button" className="icon small" aria-label={`#${item.no} を上へ`} disabled={i === 0} onClick={() => move(i, -1)}><Icon name="up" /></button>
                  <button type="button" className="icon small" aria-label={`#${item.no} を下へ`} disabled={i === items.length - 1} onClick={() => move(i, 1)}><Icon name="down" /></button>
                </li>
              ))}
            </ol>
          </section>
        )}
        {panel === 'copy' && (
          <CopyPanel
            text={toShareText(items.map(({ no, category, markdown }) => ({ no, label: CATEGORIES[category].label, markdown })))}
            mode={mode} onMode={setMode} onError={fail}
            onCopied={() => setToast({ text: 'コメントをコピーしました。' })}
            onCopyImage={() => void runCopyImage()}
          />
        )}
        {panel === 'export' && (
          <section className="panel export" aria-label="出力">
            <fieldset>
              <legend>撮影範囲</legend>
              <label><input type="radio" name="mode" checked={mode === 'page'} onChange={() => setMode('page')} />ページ全体</label>
              <label><input type="radio" name="mode" checked={mode === 'visible'} onChange={() => setMode('visible')} />表示中の範囲</label>
            </fieldset>
            {items.length > 0 && page && page.viewportWidth !== innerWidth && (
              <p className="warn">コメントを付けた時と画面幅が違います（{page.viewportWidth}px → {innerWidth}px）。位置がずれることがあります。</p>
            )}
            <label><input type="checkbox" checked={settings.saveAs} onChange={(e) => changeSettings({ saveAs: e.target.checked })} />保存先を毎回選ぶ</label>
            <button type="button" className="primary" onClick={() => void runExport('figma')}>Figma用ファイル（.zip）</button>
            <button type="button" onClick={() => void runExport('png')}>コメント入りの画像（PNG）</button>
            <p className="hint">撮影中は、このタブを開いたままにしてください。</p>
          </section>
        )}
        <div className="panel toolbar" role="toolbar" aria-label="ScreenReview">
          {TOOLS.map(({ id, label }) => (
            <button key={id} type="button" className="icon" title={label} aria-label={label} aria-pressed={tool === id} onClick={() => setTool(id)}><Icon name={id} /></button>
          ))}
          <i className="sep" />
          <ColorPicker value={settings.color} onChange={(color) => changeSettings({ color })} />
          <i className="sep" />
          <button type="button" className="text" aria-expanded={panel === 'list'} onClick={() => setPanel(panel === 'list' ? null : 'list')}><Icon name="list" />{items.length}件</button>
          <button type="button" className="text" aria-expanded={panel === 'copy'} onClick={() => setPanel(panel === 'copy' ? null : 'copy')}><Icon name="copy" />コピー</button>
          <button type="button" className="text" aria-expanded={panel === 'export'} onClick={() => setPanel(panel === 'export' ? null : 'export')}><Icon name="export" />出力</button>
          <button type="button" className="icon" title="閉じる" aria-label="閉じる" onClick={onQuit}><Icon name="close" /></button>
        </div>
      </div>
    </>
  )
}
