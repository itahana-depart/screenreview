import { useRef, useState } from 'react'
import { COLORS, LAYOUT, SHAPES, type Box, type FeedbackItem } from '../../../packages/schema/src'

type Props = {
  item: FeedbackItem
  box: Box
  selected: boolean
  /** 描画ツールの使用中は、枠線をつかめないようにする */
  drawing: boolean
  onOpen(): void
  onMove(box: Box): void
}
type Corner = 'nw' | 'ne' | 'sw' | 'se'
type Drag = { x: number; y: number; box: Box; corner?: Corner; moved: boolean }
const MIN = 12
const ARROWS: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }

function apply({ box, corner }: Drag, dx: number, dy: number): Box {
  if (!corner) return { ...box, x: box.x + dx, y: box.y + dy }
  const west = corner.endsWith('w')
  const north = corner.startsWith('n')
  const width = Math.max(MIN, box.width + (west ? -dx : dx))
  const height = Math.max(MIN, box.height + (north ? -dy : dy))
  return {
    x: west ? box.x + box.width - width : box.x,
    y: north ? box.y + box.height - height : box.y,
    width,
    height,
  }
}

export function Marker({ item, box: savedBox, selected, drawing, onOpen, onMove }: Props) {
  const drag = useRef<Drag | null>(null)
  const [preview, setPreview] = useState<Box | null>(null)
  const box = preview ?? savedBox
  const { hex, ink } = COLORS[item.color]
  const isPoint = item.shape === 'number'
  const size = isPoint ? LAYOUT.badge : LAYOUT.smallBadge

  const handlers = (corner?: Corner) => ({
    onPointerDown(e: React.PointerEvent<Element>) {
      if (e.button !== 0) return
      e.preventDefault()
      e.currentTarget.setPointerCapture(e.pointerId)
      drag.current = { x: e.pageX, y: e.pageY, box: savedBox, corner, moved: false }
    },
    onPointerMove(e: React.PointerEvent<Element>) {
      const d = drag.current
      if (!d) return
      const dx = e.pageX - d.x
      const dy = e.pageY - d.y
      if (!d.moved && Math.hypot(dx, dy) < 4) return
      d.moved = true
      setPreview(apply(d, dx, dy))
    },
    onPointerUp(e: React.PointerEvent<Element>) {
      const d = drag.current
      drag.current = null
      setPreview(null)
      if (!d) return
      if (d.moved) onMove(apply(d, e.pageX - d.x, e.pageY - d.y))
      else if (!corner) onOpen()
    },
    onPointerCancel() {
      drag.current = null
      setPreview(null)
    },
  })

  return (
    <div className="marker" data-no={item.no} data-selected={selected} style={{ left: box.x, top: box.y, width: box.width, height: box.height }}>
      {!isPoint && (
        <svg width={box.width} height={box.height} style={{ pointerEvents: 'none' }}>
          {[{ stroke: hex, strokeWidth: LAYOUT.stroke }, { stroke: 'transparent', strokeWidth: 14 }].map((s, i) => {
            const props = { key: i, fill: 'none', ...s, ...(i === 1 ? { style: { pointerEvents: drawing ? 'none' : 'stroke', cursor: 'move' } as const, ...handlers() } : {}) }
            const { key, ...rest } = props
            const inset = LAYOUT.stroke / 2
            const w = Math.max(0, box.width - LAYOUT.stroke)
            const h = Math.max(0, box.height - LAYOUT.stroke)
            return item.shape === 'ellipse'
              ? <ellipse key={key} cx={box.width / 2} cy={box.height / 2} rx={w / 2} ry={h / 2} {...rest} />
              : <rect key={key} x={inset} y={inset} width={w} height={h} rx={4} {...rest} />
          })}
        </svg>
      )}
      <button
        type="button"
        className="badge"
        aria-label={`#${item.no} ${SHAPES[item.shape]} のコメントを開く`}
        style={{ width: size, height: size, marginLeft: -size / 2, marginTop: -size / 2, background: hex, color: ink, fontSize: item.no > 99 ? size * 0.38 : size * 0.5 }}
        {...handlers()}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault()
            onOpen()
          } else if (e.key in ARROWS) {
            e.preventDefault()
            const step = e.shiftKey ? 10 : 1
            onMove({ ...savedBox, x: savedBox.x + ARROWS[e.key][0] * step, y: savedBox.y + ARROWS[e.key][1] * step })
          }
        }}
      >
        {item.no}
      </button>
      {!isPoint && selected && !drawing && (['nw', 'ne', 'sw', 'se'] as const).map((c) => <span key={c} className={`handle ${c}`} {...handlers(c)} />)}
    </div>
  )
}
