import type { Anchor, Box, FeedbackItem } from '../../../packages/schema/src'

export const HOST_ID = 'browser-feedback-root'

function selectorFor(el: Element): string | null {
  const parts: string[] = []
  let node: Element | null = el
  while (node && node !== document.documentElement) {
    if (node.id) {
      const byId = `#${CSS.escape(node.id)}`
      if (document.querySelectorAll(byId).length === 1) {
        parts.unshift(byId)
        break
      }
    }
    const tag = node.localName
    const same: Element[] = node.parentElement ? [...node.parentElement.children].filter((c) => c.localName === tag) : [node]
    parts.unshift(same.length > 1 ? `${CSS.escape(tag)}:nth-of-type(${same.indexOf(node) + 1})` : CSS.escape(tag))
    node = node.parentElement
  }
  const selector = parts.join(' > ')
  try {
    return document.querySelector(selector) === el ? selector : null
  } catch {
    return null
  }
}

const pageRect = (el: Element): Box => {
  const r = el.getBoundingClientRect()
  return { x: r.x + scrollX, y: r.y + scrollY, width: r.width, height: r.height }
}

/** 枠全体を含む最小の要素を探し、その要素に対する相対位置を求める */
export function createAnchor(box: Box): Anchor | undefined {
  const cx = box.x + box.width / 2 - scrollX
  const cy = box.y + box.height / 2 - scrollY
  let el: Element | null | undefined = document.elementsFromPoint(cx, cy).find((e) => e.id !== HOST_ID)
  while (el && el !== document.body && el !== document.documentElement) {
    const r = pageRect(el)
    const contains =
      r.width > 0 && r.height > 0 && r.x <= box.x + 1 && r.y <= box.y + 1 &&
      r.x + r.width >= box.x + box.width - 1 && r.y + r.height >= box.y + box.height - 1
    if (contains) {
      const selector = selectorFor(el)
      if (!selector) return undefined
      return {
        selector,
        rx: (box.x - r.x) / r.width,
        ry: (box.y - r.y) / r.height,
        rw: box.width / r.width,
        rh: box.height / r.height,
      }
    }
    el = el.parentElement
  }
  // body 全体を基準にすると、ページの高さが変わっただけでずれるため使わない
  return undefined
}

/** 現在の画面での位置。対象要素が見つからなければ、記録時の座標を使う */
export function resolveBox({ anchor, box }: Pick<FeedbackItem, 'anchor' | 'box'>): Box {
  if (!anchor) return box
  let el: Element | null = null
  try {
    el = document.querySelector(anchor.selector)
  } catch {
    return box
  }
  if (!el) return box
  const r = pageRect(el)
  if (!r.width || !r.height) return box
  return {
    x: r.x + anchor.rx * r.width,
    y: r.y + anchor.ry * r.height,
    width: anchor.rw * r.width,
    height: anchor.rh * r.height,
  }
}
