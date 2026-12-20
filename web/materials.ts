import type { Material } from './model.ts'
import { maxFileSize } from './formats.ts'
export type Binary = { id: string; bytes: ArrayBuffer }
export type Attachment = { material: Material; content: Binary }
export async function fileBytes(file: File) {
  if (file.size > maxFileSize) throw Error(file.name + ' 超过 40 MB，请拆分文件')
  if (file.arrayBuffer) return file.arrayBuffer()
  return new Promise<ArrayBuffer>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result as ArrayBuffer)
    reader.onerror = () => reject(reader.error)
    reader.readAsArrayBuffer(file)
  })
}
export async function fingerprint(bytes: ArrayBuffer) {
  const hash = await crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, '0')).join('')
}
export async function attach(file: File, subject: string, category = '试卷原件'): Promise<Attachment> {
  const bytes = await fileBytes(file)
  const id = await fingerprint(bytes)
  return {
    material: {
      id,
      name: file.name,
      title: file.name.replace(/\.[^.]+$/, '') || file.name,
      added: Date.now(),
      subject: subject || '未分类',
      category,
      size: bytes.byteLength,
      tags: '',
    },
    content: { id, bytes },
  }
}
export const sizeLabel = (n: number) =>
  n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.ceil(n / 1024) + ' KB'
export function asFile(mat: Material, bytes: ArrayBuffer) {
  return new File([bytes], mat.name)
}
