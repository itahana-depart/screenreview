import type { CaptureResponse, Request, SaveResponse } from './messages'

async function setBadge(tabId: number, text: string, color = '#1769E0') {
  await chrome.action.setBadgeBackgroundColor({ tabId, color })
  await chrome.action.setBadgeText({ tabId, text })
}

chrome.action.onClicked.addListener(async (tab) => {
  if (tab.id === undefined) return
  try {
    // 2回目以降の実行では、content.js 側が表示 / 非表示を切り替える
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['content.js'] })
    await setBadge(tab.id, '')
    await chrome.action.setTitle({ tabId: tab.id, title: '' })
  } catch {
    // chrome:// や Chrome ウェブストアなど、拡張機能が動けないページ
    await setBadge(tab.id, '×', '#C4261D')
    await chrome.action.setTitle({ tabId: tab.id, title: 'このページでは使えません' })
  }
})

async function capture(tab: chrome.tabs.Tab | undefined): Promise<CaptureResponse> {
  if (tab?.id === undefined) return { error: 'タブが見つかりません。' }
  // captureVisibleTab は「表示中のタブ」を撮るため、別のタブを撮らないよう確認する
  const current = await chrome.tabs.get(tab.id)
  if (!current.active) return { error: '撮影中に別のタブへ切り替わったため、中止しました。' }
  try {
    return { dataUrl: await chrome.tabs.captureVisibleTab(current.windowId, { format: 'png' }) }
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) }
  }
}

const isCanceled = (reason: unknown) => /USER_CANCELED|canceled by the user/i.test(String(reason))

/** 保存が終わるまで待ち、実際のファイル名と場所を返す */
async function save(url: string, filename: string, saveAs: boolean): Promise<SaveResponse> {
  try {
    const id = await chrome.downloads.download({ url, filename, saveAs })
    for (;;) {
      const [item] = await chrome.downloads.search({ id })
      if (!item) return { error: '保存の状態を確認できませんでした。' }
      if (item.state === 'complete') return { id, path: item.filename }
      if (item.state === 'interrupted') {
        return isCanceled(item.error) ? { canceled: true } : { error: `保存できませんでした。（${item.error}）` }
      }
      await new Promise((r) => setTimeout(r, 200))
    }
  } catch (e) {
    return isCanceled(e) ? { canceled: true } : { error: e instanceof Error ? e.message : String(e) }
  }
}

chrome.runtime.onMessage.addListener((message: Request, sender, sendResponse) => {
  if (message.type === 'capture') {
    capture(sender.tab).then(sendResponse, (e) => sendResponse({ error: String(e) }))
    return true
  }
  if (message.type === 'save') {
    void save(message.url, message.filename, message.saveAs).then(sendResponse)
    return true
  }
  if (message.type === 'show-download') chrome.downloads.show(message.id)
  if (message.type === 'progress' && sender.tab?.id !== undefined) {
    void setBadge(sender.tab.id, message.percent === null ? '' : `${message.percent}%`)
  }
  return false
})
