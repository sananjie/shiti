// Preferences are optional even when the browser restricts localStorage.
export function preference(key: string, fallback = '') {
  try {
    return window.localStorage.getItem('shiti.' + key) ?? fallback
  } catch {
    return fallback
  }
}

export function clearPreferences() {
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
  try {
    window.localStorage.setItem('shiti.' + key, value)
  } catch {
    /* Keep using the in-memory choice. */
  }
}
