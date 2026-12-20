import type { Session } from './model.ts'

// Normalized points and logical line widths stay independent of screen resolution.
export interface Stroke {
  color: string
  size: number
  tool: 'pen' | 'highlight'
  points: number[]
}
export type PaperStyle = '白纸' | '点阵' | '方格' | '黄纸'
// Units are fractions of the original cut height. The original image always spans y=0..1.
export type Margins = [number, number]
export const marginLimit = 6
export function inkBounds(lines: Stroke[]) {
  let x = Infinity,
    y = Infinity,
    right = -Infinity,
    bottom = -Infinity
  for (const { points } of lines) {
    for (let i = 0; i < points.length; i += 2) {
      x = Math.min(x, points[i])
      right = Math.max(right, points[i])
      y = Math.min(y, points[i + 1])
      bottom = Math.max(bottom, points[i + 1])
    }
  }
  return { x, y, right, bottom }
}
export interface Trace {
  run: string
  qid: string
  given?: string
  result?: boolean | null
  key?: string
  note?: string
  text?: string
  ink?: Stroke[]
  overlays?: Stroke[][]
  margins?: Margins[]
  paper?: PaperStyle
}
export interface Study {
  id: string
  title: string
  ids: string[]
  updated: number
  mode: Session['mode']
  origin: '自动' | '快照' | '导入'
}
export const layers = ['作答', '文字批注', '文字草稿', '手写草稿', '题面笔迹'] as const
export type Layer = (typeof layers)[number]
export function subset(t: Trace, keep: readonly Layer[]): Trace {
  const { run, qid, given, result, key, text, note, ink, overlays, paper } = t
  return {
    run,
    qid,
    ...(keep.includes('作答') ? { given, result, key } : {}),
    ...(keep.includes('文字批注') ? { note } : {}),
    ...(keep.includes('文字草稿') ? { text } : {}),
    ...(keep.includes('手写草稿') ? { ink, paper } : {}),
    ...(keep.includes('题面笔迹') ? { overlays, margins: t.margins } : {}),
  }
}
export function drawn(t?: Trace) {
  return !!(t?.ink?.length || t?.overlays?.some((a) => a.length))
}
export function annotated(t?: Trace) {
  return !!(drawn(t) || t?.note?.trim() || t?.text?.trim())
}
export function meaningful(t: Trace) {
  return !!t.given?.trim() || annotated(t) || !!t.margins?.some(([top, bottom]) => top || bottom)
}
export function stamp(time: number) {
  return new Date(time).toLocaleString('zh-CN', {
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  })
}
export function traceMap(rows: Trace[], id: string) {
  return new Map(rows.filter((t) => t.run === id).map((t) => [t.qid, t]))
}
export const colors = ['#19212d', '#205ec2', '#c63433', '#ffca28', '#45c992']
export const surfaces: PaperStyle[] = ['白纸', '点阵', '方格', '黄纸']
function strokes(a: Stroke[], [top, bottom]: Margins = [0, 0]) {
  return (
    Array.isArray(a) &&
    a.every(
      (p) =>
        p &&
        colors.includes(p.color) &&
        ['pen', 'highlight'].includes(p.tool) &&
        Number.isFinite(p.size) &&
        p.size > 0 &&
        p.size <= 50 &&
        Array.isArray(p.points) &&
        p.points.length >= 2 &&
        p.points.length % 2 === 0 &&
        p.points.every(
          (n, i) =>
            Number.isFinite(n) && (i % 2 === 0 ? n >= 0 && n <= 1 : n >= -top && n <= 1 + bottom),
        ),
    )
  )
}
export function validateStudies(studies: Study[], traces: Trace[], known: Set<string>) {
  const groups = new Map<string, Set<string>>()
  const seen = new Map<string, Set<string>>()
  if (!Array.isArray(studies) || !Array.isArray(traces)) return false
  for (const s of studies) {
    if (
      !s ||
      typeof s.id !== 'string' ||
      !s.id ||
      groups.has(s.id) ||
      typeof s.title !== 'string' ||
      !Number.isFinite(s.updated) ||
      !['练习', '浏览'].includes(s.mode) ||
      !['自动', '快照', '导入'].includes(s.origin) ||
      !Array.isArray(s.ids) ||
      !s.ids.length ||
      s.ids.some((id) => !known.has(id)) ||
      new Set(s.ids).size !== s.ids.length
    )
      return false
    groups.set(s.id, new Set(s.ids))
    seen.set(s.id, new Set())
  }
  return traces.every((t) => {
    if (!t || !groups.get(t.run)?.has(t.qid) || seen.get(t.run)!.has(t.qid)) return false
    seen.get(t.run)!.add(t.qid)
    return (
      [t.text, t.note, t.given, t.key].every((v) => v === undefined || typeof v === 'string') &&
      [undefined, null, true, false].includes(t.result) &&
      (t.paper === undefined || surfaces.includes(t.paper)) &&
      (t.ink === undefined || strokes(t.ink)) &&
      (t.margins === undefined ||
        (Array.isArray(t.margins) &&
          t.margins.every(
            (m) =>
              Array.isArray(m) &&
              m.length === 2 &&
              m.every((n) => Number.isFinite(n) && n >= 0 && n <= marginLimit),
          ))) &&
      (t.overlays === undefined ||
        (Array.isArray(t.overlays) && t.overlays.every((a, i) => strokes(a, t.margins?.[i])))) &&
      meaningful(t)
    )
  })
}
