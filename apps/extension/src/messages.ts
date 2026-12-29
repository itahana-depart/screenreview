export type Request =
  | { type: 'capture' }
  | { type: 'progress'; percent: number | null }
  | { type: 'save'; url: string; filename: string; saveAs: boolean }
  | { type: 'show-download'; id: number }
export type CaptureResponse = { dataUrl: string } | { error: string }
/** path は保存されたファイルの絶対パス */
export type SaveResponse = { id: number; path: string } | { canceled: true } | { error: string }
