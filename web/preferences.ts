import { demo } from './workspace.ts'

// A tour can change layouts, pen settings and mistake collection without affecting later study.
const preview = new Map<string, string>()
export function preference(key: string, fallback = '') {
  if (demo) return preview.get(key) ?? fallback
  try {
    return window.localStorage.getItem('shiti.' + key) ?? fallback
  } catch {
    return fallback
  }
}

export function clearPreferences() {
  if (demo) {
    preview.clear()
    return true
  }
  try {
    const storage = window.localStorage
    for (const key of Object.keys(storage)) {
      if (key.startsWith('shiti.')) storage.removeItem(key)
    }
    return true
  } catch {
    return false
  }
}
export function prefer(key: string, value: string) {
  if (demo) {
    preview.set(key, value)
    return
  }
  try {
    window.localStorage.setItem('shiti.' + key, value)
  } catch {
    /* Keep using the in-memory choice. */
  }
}
