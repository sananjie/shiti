function localService() {
  return typeof window !== 'undefined' && window.location.origin === 'http://127.0.0.1:5186'
}

// Check before importing a lazy module. A failed module request may stick until reload.
export async function checkLocalReader() {
  if (!localService()) return
  try {
    await fetch('/icon.svg', { cache: 'no-store', signal: AbortSignal.timeout(3000) })
  } catch {
    throw Error('连接不上本机拾题服务（5186）。请重新启动「启动拾题.cmd」，保持窗口打开，再点重试。')
  }
}

export function readerIssue(error: unknown) {
  if (!(error instanceof Error)) return
  if (error.name === 'PasswordException') return 'PDF 需要密码，请使用可直接打开的副本。'
  if (error.name === 'InvalidPDFException') return 'PDF 为空或格式无效，请检查原文件或重新导出。'
  if (
    /dynamically imported module|module script|importing a module|setting up fake worker/i.test(
      error.message,
    )
  )
    return localService()
      ? '读取组件加载失败。请确认「启动拾题.cmd」窗口保持打开，保存未完成的操作后刷新重试。'
      : '读取组件加载失败。请检查网络，保存未完成的操作后刷新重试。'
}
