import type { ReactNode } from 'react'
import { parseMarkdown, type Run } from '../../../packages/schema/src'

function Inline({ run }: { run: Run }) {
  let node: ReactNode = run.text
  if (run.code) node = <code>{node}</code>
  if (run.bold) node = <strong>{node}</strong>
  if (run.italic) node = <em>{node}</em>
  if (run.strike) node = <s>{node}</s>
  if (run.link) node = <a href={run.link} target="_blank" rel="noreferrer">{node}</a>
  return node
}

export function MarkdownPreview({ markdown }: { markdown: string }) {
  const lines = parseMarkdown(markdown)
  if (!lines.length) return <p className="empty">コメントはまだありません</p>
  return (
    <div className="md">
      {lines.map((line, i) => (
        <div key={i} className={`md-${line.type}`} style={{ paddingLeft: line.indent * 18 }}>
          {line.type === 'ul' && <span className="md-mark">•</span>}
          {line.type === 'ol' && <span className="md-mark">{line.no}.</span>}
          <span>{line.runs.length ? line.runs.map((run, j) => <Inline key={j} run={run} />) : '\u00a0'}</span>
        </div>
      ))}
    </div>
  )
}
