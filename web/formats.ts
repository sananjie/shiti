export const formats = ['txt', 'md', 'docx', 'pdf', 'pptx', 'xlsx', 'csv']
export const accept = formats.map((x) => '.' + x).join(',')
const pictures = ['jpg', 'jpeg', 'png', 'webp']
export const importAccept = [accept, '.shiti', ...pictures.map((x) => '.' + x)].join(',')
export function isPicture(path: string) {
  return pictures.includes(extension(path))
}
export const maxFileSize = 40 * 1024 * 1024
export function extension(path: string) {
  return (
    path
      .trim()
      .match(/\.([a-z0-9]+)$/i)?.[1]
      .toLowerCase() || ''
  )
}
export function supported(path: string, withImages = false) {
  return (
    (formats.includes(extension(path)) || (withImages && isPicture(path))) &&
    !/(?:^|[\\/])(?:~\$|\.)/.test(path)
  )
}
export const legacyHint = '请先用 Office 或 WPS 另存为 DOCX、XLSX 或 PPTX。'
