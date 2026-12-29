import { LAYOUT, stackComments } from '../../../packages/schema/src/layout'
import type { Line, Run } from '../../../packages/schema/src/markdown'
import { CATEGORIES, COLORS, SHAPES, type CategoryId, type ColorId, type FeedbackItem } from '../../../packages/schema/src/types'
import type { ImportMessage } from './messages'

type Fonts = Record<'regular' | 'bold' | 'italic' | 'boldItalic' | 'code', FontName>

const TEXT = '#1E1E1E'
const LINK = '#1769E0'
const CODE = '#A3216A'

function paint(hex: string): SolidPaint {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
  return { type: 'SOLID', color: { r, g, b } }
}

/** 先頭から順に試し、最初に使えたフォントを返す */
async function loadFont(...candidates: [string, string][]): Promise<FontName> {
  let error: unknown
  for (const [family, style] of candidates) {
    try {
      await figma.loadFontAsync({ family, style })
      return { family, style }
    } catch (e) {
      error = e
    }
  }
  throw error
}

async function loadFonts(): Promise<Fonts> {
  const [regular, bold, italic, boldItalic, code] = await Promise.all([
    loadFont(['Noto Sans JP', 'Regular'], ['Inter', 'Regular']),
    loadFont(['Noto Sans JP', 'Bold'], ['Inter', 'Bold']),
    // Noto Sans JP には斜体がない
    loadFont(['Inter', 'Italic'], ['Inter', 'Regular']),
    loadFont(['Inter', 'Bold Italic'], ['Inter', 'Bold']),
    loadFont(['Roboto Mono', 'Regular'], ['Inter', 'Regular']),
  ])
  return { regular, bold, italic, boldItalic, code }
}

function transparentFrame(name: string, width: number, height: number): FrameNode {
  const frame = figma.createFrame()
  frame.name = name
  frame.fills = []
  frame.clipsContent = false
  frame.resize(Math.max(1, width), Math.max(1, height))
  return frame
}

function text(characters: string, font: FontName, size: number, color: string): TextNode {
  const node = figma.createText()
  node.fontName = font
  node.fontSize = size
  node.characters = characters
  node.fills = [paint(color)]
  return node
}

function badge(no: number, color: ColorId, size: number, fonts: Fonts): FrameNode {
  const frame = figma.createFrame()
  frame.name = `番号 ${no}`
  frame.layoutMode = 'HORIZONTAL'
  frame.primaryAxisSizingMode = 'FIXED'
  frame.counterAxisSizingMode = 'FIXED'
  frame.primaryAxisAlignItems = 'CENTER'
  frame.counterAxisAlignItems = 'CENTER'
  frame.resize(size, size)
  frame.cornerRadius = size / 2
  frame.fills = [paint(COLORS[color].hex)]
  frame.strokes = [paint('#FFFFFF')]
  frame.strokeWeight = 1.5
  frame.strokeAlign = 'OUTSIDE'
  frame.appendChild(text(String(no), fonts.bold, no > 99 ? size * 0.38 : size * 0.5, COLORS[color].ink))
  return frame
}

function marker(item: FeedbackItem, fonts: Fonts): FrameNode {
  const { box, color, no, shape } = item
  const name = `#${no} ${SHAPES[shape]}`
  if (shape === 'number') {
    const node = badge(no, color, LAYOUT.badge, fonts)
    node.name = name
    node.x = box.x - LAYOUT.badge / 2
    node.y = box.y - LAYOUT.badge / 2
    return node
  }
  // アノテーションは Group に付けられないため、Frame でまとめる
  const frame = transparentFrame(name, box.width, box.height)
  frame.x = box.x
  frame.y = box.y
  const outline = shape === 'ellipse' ? figma.createEllipse() : figma.createRectangle()
  outline.name = SHAPES[shape]
  outline.resize(frame.width, frame.height)
  outline.fills = []
  outline.strokes = [paint(COLORS[color].hex)]
  outline.strokeWeight = LAYOUT.stroke
  if (outline.type === 'RECTANGLE') outline.cornerRadius = 4
  const label = badge(no, color, LAYOUT.smallBadge, fonts)
  frame.appendChild(outline)
  frame.appendChild(label)
  label.x = -LAYOUT.smallBadge / 2
  label.y = -LAYOUT.smallBadge / 2
  return frame
}

function fontFor(run: Run, line: Line, fonts: Fonts): FontName {
  if (run.code) return fonts.code
  const bold = run.bold || line.type === 'h'
  if (run.italic) return bold ? fonts.boldItalic : fonts.italic
  return bold ? fonts.bold : fonts.regular
}

function richText(lines: Line[], fonts: Fonts): TextNode {
  const characters = lines.map((l) => l.runs.map((r) => r.text).join('')).join('\n')
  const node = text(characters, fonts.regular, 14, TEXT)
  node.name = '本文'
  node.lineHeight = { unit: 'PERCENT', value: 160 }
  let pos = 0
  for (const line of lines) {
    const lineStart = pos
    for (const run of line.runs) {
      const end = pos + run.text.length
      node.setRangeFontName(pos, end, fontFor(run, line, fonts))
      if (run.code) node.setRangeFills(pos, end, [paint(CODE)])
      if (run.link) {
        node.setRangeHyperlink(pos, end, { type: 'URL', value: run.link })
        node.setRangeFills(pos, end, [paint(LINK)])
        node.setRangeTextDecoration(pos, end, 'UNDERLINE')
      }
      if (run.strike) node.setRangeTextDecoration(pos, end, 'STRIKETHROUGH')
      pos = end
    }
    if (pos > lineStart) {
      if (line.type === 'h') node.setRangeFontSize(lineStart, pos, 16)
      if (line.type === 'ul' || line.type === 'ol') {
        node.setRangeListOptions(lineStart, pos, { type: line.type === 'ul' ? 'UNORDERED' : 'ORDERED' })
        node.setRangeIndentation(lineStart, pos, line.indent + 1)
      }
    }
    pos += 1 // 改行
  }
  return node
}

function commentCard(item: FeedbackItem, lines: Line[], fonts: Fonts): FrameNode {
  const label = CATEGORIES[item.category].label
  const card = figma.createFrame()
  card.name = `#${item.no} ${label}`
  card.layoutMode = 'VERTICAL'
  card.primaryAxisSizingMode = 'AUTO'
  card.counterAxisSizingMode = 'FIXED'
  card.resize(LAYOUT.commentWidth, card.height)
  card.itemSpacing = 10
  card.paddingTop = card.paddingBottom = card.paddingLeft = card.paddingRight = 16
  card.cornerRadius = 8
  card.fills = [paint('#FFFFFF')]
  card.strokes = [paint('#D9D9D9')]

  const head = figma.createFrame()
  head.name = '見出し'
  head.layoutMode = 'HORIZONTAL'
  head.primaryAxisSizingMode = 'AUTO'
  head.counterAxisSizingMode = 'AUTO'
  head.counterAxisAlignItems = 'CENTER'
  head.itemSpacing = 8
  head.fills = []
  head.appendChild(badge(item.no, item.color, LAYOUT.smallBadge, fonts))
  head.appendChild(text(label, fonts.bold, 12, '#5C5C5C'))
  card.appendChild(head)

  if (lines.length) {
    const body = richText(lines, fonts)
    card.appendChild(body)
    body.layoutSizingHorizontal = 'FILL'
    body.textAutoResize = 'HEIGHT'
  }
  return card
}

/** 同名のカテゴリがあれば使い、なければ追加する */
async function categoryResolver(): Promise<(id: CategoryId) => Promise<string>> {
  const existing = await figma.annotations.getAnnotationCategoriesAsync()
  const ids = new Map(existing.map((c) => [c.label.trim().toLowerCase(), c.id] as const))
  return async (id) => {
    const { label, figmaColor } = CATEGORIES[id]
    const key = label.toLowerCase()
    let found = ids.get(key)
    if (!found) {
      found = (await figma.annotations.addAnnotationCategoryAsync({ label, color: figmaColor })).id
      ids.set(key, found)
    }
    return found
  }
}

async function annotate(items: FeedbackItem[], markers: FrameNode[]): Promise<{ annotated: number; annotationError?: string }> {
  let annotated = 0
  let annotationError: string | undefined
  try {
    const resolve = await categoryResolver()
    for (let i = 0; i < items.length; i++) {
      const labelMarkdown = items[i].markdown.trim()
      if (!labelMarkdown) continue
      try {
        markers[i].annotations = [{ labelMarkdown, categoryId: await resolve(items[i].category) }]
        annotated++
      } catch (e) {
        annotationError = annotationError || String(e)
      }
    }
  } catch (e) {
    annotationError = String(e)
  }
  return { annotated, annotationError }
}

/** 既存の要素と重ならない位置（いちばん右の外側） */
function freePosition(): { x: number; y: number } {
  const nodes = figma.currentPage.children
  if (!nodes.length) return { x: 0, y: 0 }
  return { x: Math.max(...nodes.map((n) => n.x + n.width)) + 200, y: Math.min(...nodes.map((n) => n.y)) }
}

export async function buildFeedback(msg: ImportMessage) {
  const { feedback, images, lines, withAnnotations } = msg
  const { size, slices, items, page } = feedback
  const fonts = await loadFonts()
  const position = freePosition()
  const date = page.capturedAt.slice(0, 10)
  const root = transparentFrame(`FB｜${page.title || page.url}｜${date}`, size.width, size.height)
  try {
    const pageFrame = transparentFrame('Page', size.width, size.height)
    root.appendChild(pageFrame)
    slices.forEach((slice, i) => {
      const rect = figma.createRectangle()
      rect.name = `slice-${String(i + 1).padStart(2, '0')}`
      rect.resize(slice.width, slice.height)
      rect.x = slice.x
      rect.y = slice.y
      rect.fills = [{ type: 'IMAGE', imageHash: figma.createImage(images[i]).hash, scaleMode: 'FILL' }]
      pageFrame.appendChild(rect)
    })
    pageFrame.locked = true

    const markersFrame = transparentFrame('Markers', size.width, size.height)
    root.appendChild(markersFrame)
    const markers = items.map((item) => {
      const node = marker(item, fonts)
      const { x, y } = node
      markersFrame.appendChild(node)
      node.x = x
      node.y = y
      return node
    })

    if (items.length) {
      const cards = items.map((item, i) => commentCard(item, lines[i], fonts))
      const ys = stackComments(cards.map((card, i) => ({ y: Math.max(0, items[i].box.y), height: card.height })))
      const height = Math.max(...cards.map((card, i) => ys[i] + card.height))
      const comments = transparentFrame('Comments', LAYOUT.commentWidth, height)
      root.appendChild(comments)
      comments.x = size.width + LAYOUT.commentGap
      cards.forEach((card, i) => {
        comments.appendChild(card)
        card.x = 0
        card.y = ys[i]
      })
      root.resize(size.width + LAYOUT.commentGap + LAYOUT.commentWidth, Math.max(size.height, height))
    }

    root.x = position.x
    root.y = position.y
    const result = withAnnotations ? await annotate(items, markers) : { annotated: 0 }
    figma.currentPage.selection = [root]
    figma.viewport.scrollAndZoomIntoView([root])
    return { items: items.length, ...result }
  } catch (e) {
    root.remove()
    throw e
  }
}
