import { useRef } from 'react'
import type { CaptureMode } from './capture'

type Props = {
  text: string
  mode: CaptureMode
  onMode(mode: CaptureMode): void
  onCopied(): void
  onError(error: unknown): void
  onCopyImage(): void
}

/** Backlog などに貼り付けるための文章と画像 */
export function CopyPanel({ text, mode, onMode, onCopied, onError, onCopyImage }: Props) {
  const field = useRef<HTMLTextAreaElement>(null)

  async function copyText() {
    try {
      // http のページでは navigator.clipboard が使えない
      if (isSecureContext) await navigator.clipboard.writeText(text)
      else {
        field.current?.select()
        if (!document.execCommand('copy')) throw new Error('コピーできませんでした。文章を選んでコピーしてください。')
      }
      onCopied()
    } catch (e) {
      onError(e)
    }
  }

  return (
    <section className="panel export copy" aria-label="貼り付け用">
      <strong>1. コメント</strong>
      <textarea ref={field} readOnly aria-label="貼り付け用の文章" rows={6} value={text} placeholder="コメントがありません" onFocus={(e) => e.target.select()} />
      <button type="button" className="primary" disabled={!text} onClick={() => void copyText()}>コメントをコピー</button>
      <strong>2. 画像（番号と枠つき）</strong>
      <div className="modes">
        <label><input type="radio" name="copy-mode" checked={mode === 'page'} onChange={() => onMode('page')} />ページ全体</label>
        <label><input type="radio" name="copy-mode" checked={mode === 'visible'} onChange={() => onMode('visible')} />表示中の範囲</label>
      </div>
      <button type="button" className="primary" disabled={!isSecureContext} onClick={onCopyImage}>画像をコピー</button>
      <p className="hint">
        {isSecureContext ? '1つずつコピーして貼り付けてください。撮影中は、このタブを開いたままにしてください。' : 'http のページでは画像をコピーできません。「出力」から画像を保存してください。'}
      </p>
    </section>
  )
}
