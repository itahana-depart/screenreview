import type { ResultMessage } from './messages'
import { readFeedbackFile } from './read-file'

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T
const drop = $<HTMLLabelElement>('drop')
const input = $<HTMLInputElement>('file')
const status = $<HTMLParagraphElement>('status')
const annotations = $<HTMLInputElement>('annotations')
let busy = false

function show(message: string, state: 'idle' | 'busy' | 'ok' | 'error') {
  status.textContent = message
  status.dataset.state = state
  busy = state === 'busy'
  input.disabled = busy
}

async function load(file: File | undefined) {
  if (!file || busy) return
  show(`${file.name} を取り込んでいます…`, 'busy')
  try {
    const data = await readFeedbackFile(new Uint8Array(await file.arrayBuffer()))
    parent.postMessage({ pluginMessage: { ...data, withAnnotations: annotations.checked } }, '*')
  } catch (e) {
    show(e instanceof Error ? e.message : String(e), 'error')
  }
}

input.addEventListener('change', () => {
  void load(input.files?.[0])
  input.value = ''
})
// 枠の外に落としても、画面がファイルに切り替わらないようにする
window.addEventListener('dragover', (e) => {
  e.preventDefault()
  drop.classList.add('over')
})
window.addEventListener('dragleave', (e) => {
  if (!e.relatedTarget) drop.classList.remove('over')
})
window.addEventListener('drop', (e) => {
  e.preventDefault()
  drop.classList.remove('over')
  void load(e.dataTransfer?.files[0])
})

window.addEventListener('message', (e: MessageEvent<{ pluginMessage?: ResultMessage }>) => {
  const msg = e.data?.pluginMessage
  if (!msg) return
  if (msg.type === 'error') return show(`取り込めませんでした: ${msg.message}`, 'error')
  if (msg.annotationError) {
    return show(
      `${msg.items}件を配置しました。アノテーションは${msg.annotated}件のみ付きました。有料プランとFullシートが必要です。（${msg.annotationError}）`,
      'error',
    )
  }
  show(`${msg.items}件を配置しました。${msg.annotated ? `アノテーション: ${msg.annotated}件。見えないときは、メインメニューの View → Annotations をオンにしてください。` : ''}`, 'ok')
})
