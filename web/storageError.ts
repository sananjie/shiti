// Dexie can wrap a browser error more than once (and BulkError has per-row failures).
export function storageError(error: unknown) {
  const messages = new Set<string>()
  const names = new Set<string>()
  const visited = new Set<unknown>()
  function read(value: unknown) {
    if (!value || visited.has(value) || visited.size >= 8) return
    visited.add(value)
    const e = value as {
      name?: string
      message?: string
      inner?: unknown
      cause?: unknown
      failures?: unknown[]
    }
    if (e.name) names.add(e.name)
    if (e.message)
      for (const line of e.message.split('\n')) {
        const text = line
          .trim()
          .replace(/^\w+Error:?\s+/, '')
          .trim()
        if (text) messages.add(text)
      }
    read(e.inner)
    read(e.cause)
    read(e.failures?.[0])
  }
  read(error)
  const details = [...names, ...messages].join(' · ').slice(0, 600)
  const result = (message: string, reconnect = false) => ({ message, details, reconnect })
  if (/QuotaExceeded|QuotaError|disk full|full disk|not enough space/i.test(details))
    return result('浏览器报告可用存储空间不足。请先保留未保存的内容，释放空间后重试。')
  if (/SecurityError|NotAllowedError|MissingAPIError|InvalidStateError/.test(details))
    return result('浏览器未提供可用的本地存储。请检查本站的数据保存权限和浏览模式。')
  if (/VersionError|UpgradeError/.test(details))
    return result('本地题库版本不兼容。请保存其他页面的草稿，关闭旧版拾题后再用最新版打开。')
  if (/ConstraintError/.test(details))
    return result('题库已有相同记录，可能是其他页面刚完成了导入。请核对重复的试卷。')
  if (/DataCloneError/.test(details)) return result('浏览器无法保存部分内容的数据格式。')
  if (/NotReadableError|NotFoundError/.test(details))
    return result('无法读取所需的文件或本地记录。请检查原件是否仍可访问。')
  if (/opening backing store/i.test(details))
    return result('浏览器无法打开题库的存储文件，尚未读取试卷。可以重试连接，或先用独立的备用题库。', true)
  if (/backing store|indexedDB\.open|DatabaseClosedError|OpenFailedError|UnknownError/i.test(details))
    return result(
      '浏览器暂时无法访问本地数据库。请重试连接。若仍失败，请先保留草稿，再重启浏览器。',
      true,
    )
  return result(details || '浏览器未返回具体原因，请重试。')
}
