import type { Line } from '../../../packages/schema/src/markdown'
import type { Feedback } from '../../../packages/schema/src/types'

/** 画面（ui）で読み込み・検証したデータ。lines は items と同じ順 */
export type ImportMessage = {
  type: 'import'
  feedback: Feedback
  images: Uint8Array[]
  lines: Line[][]
  withAnnotations: boolean
}
export type ResultMessage =
  | { type: 'done'; items: number; annotated: number; annotationError?: string }
  | { type: 'error'; message: string }
