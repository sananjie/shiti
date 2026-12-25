<script setup lang="ts">
import { ref, computed, shallowRef, watch, onMounted, onBeforeUnmount } from 'vue'
import { PenLine, Highlighter, Eraser, Undo2, Redo2, Trash2, Check, MoveVertical } from 'lucide-vue-next'
import {
  type Stroke,
  colors,
  surfaces,
  type PaperStyle,
  type Margins,
  inkBounds,
  marginLimit,
} from './study.ts'
import { prefer, preference } from './preferences.ts'
const props = defineProps<{
  lines?: Stroke[]
  paper?: PaperStyle
  overlay?: boolean
  readonly?: boolean
  margins?: Margins
}>()
const emit = defineEmits<{
  draw: [lines: Stroke[]]
  surface: [paper: PaperStyle]
  expand: [margins: Margins]
}>()
const editing = ref(!props.overlay)
const active = computed(() => editing.value && !props.readonly)
const paper = computed(() => props.paper || surfaces.find((p) => p === preference('padPaper')) || '点阵')
const mode = ref<Stroke['tool'] | 'erase'>('pen')
const size = ref(2.5)
const pen = ref(colors[0]),
  highlight = ref(colors[3])
const stylus = ref(preference('stylus') === '1')
watch(stylus, (v) => prefer('stylus', v ? '1' : '0'))
const color = computed(() => (mode.value === 'highlight' ? highlight.value : pen.value))
function choose(c: string) {
  if (mode.value === 'highlight') highlight.value = c
  else {
    pen.value = c
    mode.value = 'pen'
  }
}
function changeSurface(e: Event) {
  const value = (e.target as HTMLSelectElement).value as PaperStyle
  prefer('padPaper', value)
  emit('surface', value)
}
const undo = shallowRef<Stroke[][]>([])
const redo = shallowRef<Stroke[][]>([])
const current = computed(() => props.lines || [])
const bounds = computed(() => inkBounds(current.value))
const thumbnail = computed(() => props.readonly && !props.overlay)
const fullPage = ref(false)
const zoom = ref(100)
const crop = computed(() => {
  if (!thumbnail.value || fullPage.value || !current.value.length) return { x: 0, y: 0, w: 1, h: 1 }
  const { x, y, right, bottom } = bounds.value
  // Keep some space around the ink even for a dot or a short horizontal mark.
  return { x: x - 0.05, y: y - 0.06, w: right - x + 0.1, h: bottom - y + 0.12 }
})
const thumbStyle = computed(() => {
  const { w, h } = crop.value
  const ratio = (1.25 * w) / h
  const width = (Math.min(w * 820, 560, 270 * ratio) * zoom.value) / 100
  return { aspectRatio: String(ratio), width: 'min(100%, ' + width + 'px)' }
})

const base = ref<HTMLElement>()
const baseHeight = ref(0)
let observer: ResizeObserver | undefined
onMounted(() => {
  if (!props.overlay || !base.value) return
  baseHeight.value = base.value.getBoundingClientRect().height
  if (typeof ResizeObserver === 'undefined') return
  observer = new ResizeObserver(([entry]) => {
    baseHeight.value = entry.contentRect.height
  })
  observer.observe(base.value)
})
onBeforeUnmount(() => observer?.disconnect())
const adjusting = ref(false)
const pending = shallowRef<Margins>()
const edges = computed<Margins>(() => pending.value || props.margins || [0, 0])
const vertical = computed(() => 1 + edges.value[0] + edges.value[1])
const frame = computed(() => {
  if (props.overlay) return '0 ' + -edges.value[0] + ' 1 ' + vertical.value
  const { x, y, w, h } = crop.value
  return [x, y, w, h].join(' ')
})
const spacing = computed(() => ({
  paddingTop: edges.value[0] * baseHeight.value + 'px',
  paddingBottom: edges.value[1] * baseHeight.value + 'px',
}))
function expand() {
  if (!props.overlay || props.readonly) return
  editing.value = true
  adjusting.value = true
}
function closeTools() {
  editing.value = !editing.value
  adjusting.value = false
}
watch(
  () => props.readonly,
  (v) => {
    if (props.overlay && v) editing.value = adjusting.value = false
  },
)
const sides = [0, 1] as const
type Side = (typeof sides)[number]
let drag: { id: number; side: Side; y: number; start: number } | undefined
function beginResize(e: PointerEvent, side: Side) {
  if (e.button !== 0 || drag || pointer !== undefined) return
  ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
  drag = { id: e.pointerId, side, y: e.clientY, start: edges.value[side] }
}
function setEdge(side: Side, distance: number) {
  if (!base.value || !baseHeight.value) return
  const b = bounds.value
  const extent = side === 0 ? -b.y : b.bottom - 1
  const min = extent > 0 ? Math.min(marginLimit, extent + 4 / baseHeight.value) : 0
  const max = Math.min(marginLimit, (0.6 * base.value.clientWidth) / baseHeight.value)
  const next: Margins = [...edges.value]
  next[side] = Math.max(min, Math.min(max, distance / baseHeight.value))
  pending.value = next
}
function resizeEdge(e: PointerEvent) {
  if (e.pointerId !== drag?.id) return
  const dy = (e.clientY - drag.y) * (drag.side === 0 ? -1 : 1)
  if (Math.abs(dy) > 2 || pending.value) setEdge(drag.side, drag.start * baseHeight.value + dy)
}
function commitEdges() {
  if (!pending.value) return
  emit('expand', pending.value)
  pending.value = undefined
}
function nudge(side: Side, delta: number) {
  setEdge(side, edges.value[side] * baseHeight.value + delta)
  commitEdges()
}
function endResize(e: PointerEvent) {
  if (e.pointerId !== drag?.id) return
  if (!pending.value) nudge(drag.side, 48)
  else commitEdges()
  drag = undefined
}
function cancelResize() {
  pending.value = undefined
  drag = undefined
}
function fitInk() {
  setEdge(0, 0)
  setEdge(1, 0)
  commitEdges()
}
const confirmClear = ref(false)
const live = shallowRef<Stroke>()
const preview = shallowRef<Stroke[]>()
const svg = ref<SVGSVGElement>()
let pointer: number | undefined, box: DOMRect
const points: number[] = []
function change(lines: Stroke[]) {
  undo.value = [...undo.value.slice(-39), current.value]
  redo.value = []
  confirmClear.value = false
  emit('draw', lines)
}
function history(back: boolean) {
  const [src, dest] = back ? [undo, redo] : [redo, undo]
  if (!src.value.length) return
  dest.value = [...dest.value, current.value]
  const restored = src.value.at(-1)!
  if (props.overlay) {
    const { y, bottom } = inkBounds(restored)
    if (-y > edges.value[0] || bottom > 1 + edges.value[1])
      emit('expand', [Math.max(-y, edges.value[0]), Math.max(bottom - 1, edges.value[1])])
  }
  emit('draw', restored)
  src.value = src.value.slice(0, -1)
}
function near(line: Stroke, x: number, y: number) {
  const a = line.points
  for (let i = 0; i < a.length; i += 2) {
    const ax = (x - a[i]) * box.width,
      ay = ((y - a[i + 1]) * box.height) / vertical.value
    const dx = ((a[i + 2] ?? a[i]) - a[i]) * box.width,
      dy = (((a[i + 3] ?? a[i + 1]) - a[i + 1]) * box.height) / vertical.value
    const t = Math.min(1, Math.max(0, (ax * dx + ay * dy) / (dx * dx + dy * dy || 1)))
    if ((ax - t * dx) ** 2 + (ay - t * dy) ** 2 < (9 + line.size / 2) ** 2) return true
  }
  return false
}
let tap: { x: number; y: number; time: number } | undefined
let down: { x: number; y: number } | undefined
function detectTap(e: PointerEvent) {
  if (!props.overlay || props.readonly || e.pointerType === 'mouse' || !down) return
  if (Math.hypot(e.clientX - down.x, e.clientY - down.y) > 5) return
  if (tap && e.timeStamp - tap.time < 350 && Math.hypot(e.clientX - tap.x, e.clientY - tap.y) < 18) {
    tap = undefined
    expand()
  } else tap = { x: e.clientX, y: e.clientY, time: e.timeStamp }
}
function start(e: PointerEvent) {
  if (
    !active.value ||
    pointer !== undefined ||
    drag ||
    e.button !== 0 ||
    (stylus.value && e.pointerType !== 'pen')
  )
    return
  const el = svg.value!
  box = el.getBoundingClientRect()
  el.setPointerCapture(e.pointerId)
  pointer = e.pointerId
  points.length = 0
  confirmClear.value = false
  move(e)
}
function move(e: PointerEvent) {
  if (pointer !== e.pointerId) return
  const norm = (v: number) => Math.round(Math.max(0, Math.min(1, v)) * 100000) / 100000
  const x = norm((e.clientX - box.left) / box.width),
    y = Math.max(
      -edges.value[0],
      Math.min(
        1 + edges.value[1],
        norm((e.clientY - box.top) / box.height) * vertical.value - edges.value[0],
      ),
    )
  if (mode.value === 'erase') {
    preview.value = (preview.value || current.value).filter((l) => !near(l, x, y))
    return
  }
  points.push(x, y)
  live.value = {
    tool: mode.value,
    color: color.value,
    size: size.value * (mode.value === 'highlight' ? 6 : 1),
    points,
  }
}
function finish(e?: PointerEvent) {
  if (pointer === undefined || (e && e.pointerId !== pointer)) return
  pointer = undefined
  const tapOnly =
    props.overlay &&
    down &&
    e &&
    Math.hypot(e.clientX - down.x, e.clientY - down.y) < 3 &&
    points.length <= 4
  if (live.value && !tapOnly) change([...current.value, { ...live.value, points: [...points] }])
  else if (preview.value && preview.value.length !== current.value.length) change(preview.value)
  live.value = undefined
  preview.value = undefined
}
onBeforeUnmount(() => finish())
function path(l: Stroke) {
  const a = l.points
  let d = 'M' + a[0] + ' ' + a[1]
  for (let i = 2; i < a.length; i += 2) d += ' L' + a[i] + ' ' + a[i + 1]
  return a.length === 2 ? d + 'l0.00001 0' : d
}
const paths = computed(() => (preview.value || current.value).map((l) => ({ l, d: path(l) })))
</script>
<template>
  <div class="ink-pad" :class="{ overlay }">
    <div class="row wrap" v-if="overlay && !readonly">
      <button class="link" :data-tour-done="editing ? '' : undefined" @click="closeTools">
        <component :is="editing ? Check : PenLine" />{{ editing ? '完成批注' : '题面批注' }}
      </button>
      <button
        class="link"
        @click="adjusting ? (adjusting = false) : expand()"
        title="双击题图也可调整留白"
      >
        <MoveVertical />{{ adjusting ? '收起调节' : '调整留白' }}
      </button>
      <button class="link" v-if="adjusting" @click="fitInk">收紧留白</button>
    </div>
    <div v-if="thumbnail" class="thumb-controls row wrap">
      <small>手写草稿</small>
      <button class="link" @click="fullPage = !fullPage">{{ fullPage ? '适应笔迹' : '看整张' }}</button>
      <input
        type="range"
        min="50"
        max="200"
        step="10"
        v-model.number="zoom"
        aria-label="手写草稿显示大小"
      />
      <button class="link" title="重置大小" @click="zoom = 100">{{ zoom }}%</button>
    </div>
    <div v-if="active" class="ink-controls row wrap">
      <button
        v-for="(icon, k) in { pen: PenLine, highlight: Highlighter, erase: Eraser }"
        :key="k"
        :aria-pressed="mode === k"
        :title="{ pen: '钢笔', highlight: '荧光笔', erase: '整笔擦除' }[k]"
        :aria-label="{ pen: '钢笔', highlight: '荧光笔', erase: '整笔擦除' }[k]"
        @click="mode = k"
      >
        <component :is="icon" />
      </button>
      <button
        v-for="(c, i) in mode === 'highlight' ? colors.slice(3) : colors.slice(0, 3)"
        :key="c"
        @click="choose(c)"
        :aria-label="(mode === 'highlight' ? ['黄', '绿'] : ['黑', '蓝', '红'])[i] + '色'"
        :aria-pressed="color === c"
        class="swatch"
      >
        <i :style="{ background: c }" />
      </button>
      <input type="range" min="1" max="6" step=".5" aria-label="笔迹粗细" v-model.number="size" />
      <button title="撤销" aria-label="撤销" :disabled="!undo.length" @click="history(true)">
        <Undo2 />
      </button>
      <button title="重做" aria-label="重做" :disabled="!redo.length" @click="history(false)">
        <Redo2 />
      </button>
      <button
        title="清空笔迹"
        aria-label="清空笔迹"
        :disabled="!current.length"
        @click="confirmClear = !confirmClear"
      >
        <Trash2 />
      </button>
      <button class="warning" v-if="confirmClear" @click="change([])">确认清空</button>
      <select v-if="!overlay" aria-label="草稿纸背景" :value="paper" @change="changeSurface">
        <option v-for="v in surfaces" :key="v">{{ v }}</option>
      </select>
      <label class="row"><input type="checkbox" v-model="stylus" />仅用笔</label>
    </div>
    <div class="ink-wrap" :class="{ adjusting }">
      <template v-if="adjusting">
        <button
          v-for="side in sides"
          :key="side"
          class="edge"
          :class="side ? 'lower' : 'upper'"
          :aria-label="side ? '调整下方留白' : '调整上方留白'"
          title="上下拖动，点击加宽一格"
          @pointerdown.prevent="beginResize($event, side)"
          @pointermove="resizeEdge"
          @pointerup="endResize"
          @pointercancel="cancelResize"
          @lostpointercapture="cancelResize"
          @click="!$event.detail && nudge(side, 48)"
          @keydown.up.prevent="nudge(side, side ? -16 : 16)"
          @keydown.down.prevent="nudge(side, side ? 16 : -16)"
        >
          <MoveVertical />
        </button>
      </template>
      <div
        class="ink-area"
        :class="{ active }"
        :data-paper="overlay ? '' : paper"
        :style="overlay ? spacing : thumbnail ? thumbStyle : undefined"
        @dblclick="expand"
        @pointerdown.capture="down = { x: $event.clientX, y: $event.clientY }"
        @pointerup="detectTap"
      >
        <div v-if="overlay" ref="base" class="ink-base"><slot /></div>
        <svg
          v-if="active || current.length"
          class="ink-svg"
          ref="svg"
          :viewBox="frame"
          preserveAspectRatio="none"
          :aria-label="overlay ? '题面笔迹' : '手写草稿'"
          @pointerdown="start"
          @pointermove="move"
          @pointerup="finish"
          @lostpointercapture="finish"
          @pointercancel="finish"
          @contextmenu.prevent
        >
          <path
            v-for="({ l, d }, i) in paths"
            :key="i"
            :stroke="l.color"
            :stroke-width="l.size"
            :opacity="l.tool === 'highlight' ? 0.38 : 1"
            :d="d"
            vector-effect="non-scaling-stroke"
          />
          <path
            v-if="live"
            :stroke="live.color"
            :stroke-width="live.size"
            :opacity="live.tool === 'highlight' ? 0.38 : 1"
            :d="path(live)"
            vector-effect="non-scaling-stroke"
          />
        </svg>
      </div>
    </div>
  </div>
</template>
<style scoped>
.ink-pad {
  min-width: 0;
}
.ink-wrap {
  position: relative;
  min-width: 0;
}
.ink-wrap.adjusting {
  margin: 17px 0;
}
.overlay .ink-area {
  background: white;
  touch-action: manipulation;
  user-select: none;
}
.ink-base {
  min-width: 0;
}
.adjusting .ink-area {
  outline: 1px dashed var(--green);
}
.edge {
  position: absolute;
  z-index: 1;
  left: 50%;
  transform: translateX(-50%);
  width: 52px;
  height: 26px;
  border: 1px solid var(--line);
  border-radius: 13px;
  background: var(--mint);
  color: var(--green);
  touch-action: none;
  cursor: ns-resize;
  user-select: none;
}
.edge.upper {
  top: -15px;
}
.edge.lower {
  bottom: -15px;
}
.edge svg {
  width: 16px;
  height: 16px;
  pointer-events: none;
}
.thumb-controls {
  gap: 10px;
  margin-bottom: 6px;
}
.thumb-controls input {
  accent-color: var(--green);
  width: 76px;
  min-width: 0;
  padding: 0;
}
.thumb-controls button {
  font-size: 12px;
}
.ink-controls {
  gap: 4px;
  padding: 6px 0;
}
.ink-controls button {
  border-radius: 6px;
  padding: 6px;
  min-height: 31px;
  font-size: 13px;
}
.ink-controls button[aria-pressed='true'],
.ink-controls button:hover {
  background: var(--mint);
  color: var(--green);
}
.ink-controls .swatch[aria-pressed='true'] {
  box-shadow: inset 0 0 0 1px var(--green);
}
.swatch i {
  width: 14px;
  height: 14px;
  border-radius: 50%;
}
.ink-controls svg {
  width: 17px;
  height: 17px;
}
.ink-controls input[type='range'] {
  width: 58px;
  min-width: 0;
  padding: 0;
  accent-color: var(--green);
}
.ink-controls label,
.ink-controls select {
  font-size: 12px;
  gap: 4px;
  padding: 4px;
}
.ink-area {
  position: relative;
  display: grid;
  min-width: 0;
}
.ink-area.active {
  outline: 1px solid var(--line);
}
.ink-area:not([data-paper='']) {
  border-radius: 6px;
  aspect-ratio: 1.25;
  background-color: #fff;
  overflow: hidden;
}
.ink-area[data-paper='黄纸'] {
  background-color: #fff2cd;
}
.ink-area[data-paper='点阵'] {
  background-image: radial-gradient(#ced6d3 0.9px, transparent 1px);
  background-size: 17px 17px;
}
.ink-area[data-paper='方格'] {
  background-image:
    linear-gradient(#dee6e6 1px, transparent 1px), linear-gradient(90deg, #dee6e6 1px, transparent 1px);
  background-size: 21px 21px;
}
.ink-area .ink-svg {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
  stroke-linecap: round;
  stroke-linejoin: round;
  fill: none;
  overflow: hidden;
}
.ink-area.active .ink-svg {
  touch-action: none;
  pointer-events: auto;
  user-select: none;
  cursor: crosshair;
}
</style>
