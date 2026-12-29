import { unzip, type Unzipped } from 'fflate'
import { FEEDBACK_JSON, parseFeedback, parseMarkdown } from '../../../packages/schema/src'
import type { ImportMessage } from './messages'

const unzipAsync = (bytes: Uint8Array) =>
  new Promise<Unzipped>((resolve, reject) => unzip(bytes, (err, data) => (err ? reject(err) : resolve(data))))

/** 拡張機能が書き出した ZIP を読み、検証してからプラグイン本体へ渡す形にする */
export async function readFeedbackFile(bytes: Uint8Array): Promise<Omit<ImportMessage, 'withAnnotations'>> {
  let files: Unzipped
  try {
    files = await unzipAsync(bytes)
  } catch {
    throw new Error('ZIPファイルとして読み取れません。拡張機能の「Figma用ファイル」を選んでください。')
  }
  const json = files[FEEDBACK_JSON]
  if (!json) throw new Error('Figma用ファイルではありません。拡張機能の「Figma用ファイル」を選んでください。')
  const feedback = parseFeedback(new TextDecoder().decode(json))
  const images = feedback.slices.map((s) => {
    const image = files[s.file]
    if (!image) throw new Error(`画像 ${s.file} がファイルに含まれていません。`)
    return image
  })
  return { type: 'import', feedback, images, lines: feedback.items.map((i) => parseMarkdown(i.markdown)) }
}
