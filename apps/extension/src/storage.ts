import type { CategoryId, ColorId, FeedbackItem } from '../../../packages/schema/src'

/** 番号は並び順で決まるため、保存しない */
export type StoredItem = Omit<FeedbackItem, 'no'>
export type PageData = { url: string; title: string; viewportWidth: number; items: StoredItem[] }
/** saveAs: 出力のたびに保存先を選ぶ */
export type Settings = { color: ColorId; category: CategoryId; saveAs: boolean }

export const DEFAULT_SETTINGS: Settings = { color: 'red', category: 'memo', saveAs: true }

/** ページの区別。#/ で始まるハッシュは、SPA の画面として扱う */
export function currentPageKey(): string {
  const { origin, pathname, search, hash } = location
  return origin + pathname + search + (/^#[/!]/.test(hash) ? hash : '')
}

export async function loadPage(key: string): Promise<PageData | undefined> {
  return (await chrome.storage.local.get(`page:${key}`))[`page:${key}`] as PageData | undefined
}

export async function savePage(key: string, data: PageData): Promise<void> {
  if (data.items.length) await chrome.storage.local.set({ [`page:${key}`]: data })
  else await chrome.storage.local.remove(`page:${key}`)
}

export async function loadSettings(): Promise<Settings> {
  return { ...DEFAULT_SETTINGS, ...((await chrome.storage.local.get('settings')).settings as Partial<Settings> | undefined) }
}

export const saveSettings = (settings: Settings) => chrome.storage.local.set({ settings })
