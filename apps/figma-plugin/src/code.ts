import { buildFeedback } from './build'
import type { ImportMessage, ResultMessage } from './messages'

figma.showUI(__html__, { width: 360, height: 400, themeColors: true })

const reply = (message: ResultMessage) => figma.ui.postMessage(message)

figma.ui.onmessage = async (msg: ImportMessage) => {
  if (msg.type !== 'import') return
  try {
    reply({ type: 'done', ...(await buildFeedback(msg)) })
  } catch (e) {
    reply({ type: 'error', message: e instanceof Error ? e.message : String(e) })
  }
}
