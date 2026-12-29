import { createRoot } from 'react-dom/client'
import { App } from './App'
import { HOST_ID } from './position'
import css from './styles.css'

declare global {
  var __browserFeedbackQuit: (() => void) | undefined
}

/** ページ側のショートカットや「外側クリックで閉じる」処理に、操作を伝えない */
const ISOLATED = [
  'keydown', 'keyup', 'keypress', 'beforeinput', 'input', 'change', 'paste', 'copy', 'cut',
  'click', 'dblclick', 'contextmenu', 'mousedown', 'mouseup', 'pointerdown', 'pointerup',
  'touchstart', 'touchend', 'focusin', 'focusout',
]

function start() {
  document.getElementById(HOST_ID)?.remove() // 拡張機能の更新前に残ったもの
  const host = document.createElement('div')
  host.id = HOST_ID
  const shadow = host.attachShadow({ mode: 'open' })
  // <style> はページの CSP に止められることがある
  const sheet = new CSSStyleSheet()
  sheet.replaceSync(css)
  shadow.adoptedStyleSheets = [sheet]
  const container = document.createElement('div')
  container.id = 'app'
  shadow.append(container)
  for (const type of ISOLATED) {
    host.addEventListener(type, (e) => {
      // Escape だけは、ツールの解除のため window まで届ける
      if (!(e instanceof KeyboardEvent && e.key === 'Escape')) e.stopPropagation()
    })
  }
  document.documentElement.append(host)

  const root = createRoot(container)
  const quit = () => {
    root.unmount()
    host.remove()
    globalThis.__browserFeedbackQuit = undefined
  }
  globalThis.__browserFeedbackQuit = quit
  root.render(<App onQuit={quit} />)
}

// アイコンを押すたびに実行される。表示中なら閉じる
if (globalThis.__browserFeedbackQuit) globalThis.__browserFeedbackQuit()
else start()
