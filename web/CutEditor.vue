<script setup lang="ts">
import { computed, ref, watch, nextTick, toRaw } from 'vue'
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Scissors,
  Undo2,
  Trash2,
  Plus,
  Check,
} from 'lucide-vue-next'
import { types, type Region } from './model.ts'
import { layoutIssues, type Layout, type Cut } from './layout.ts'
import Fragment from './Fragment.vue'
import { renderPage } from './pageCanvas.ts'
const props = defineProps<{ layout: Layout; file: File; name: string; initialPage?: number }>()
const emit = defineEmits<{ back: []; apply: [layout: Layout, title: string] }>()
const title = ref(props.name)
const layout = ref(structuredClone(toRaw(props.layout)))
const cuts = computed(() => layout.value.cuts)
const active = ref(
    Math.max(
      0,
      cuts.value.findIndex((c) => c.regions.some((r) => r.page === props.initialPage)),
    ),
  ),
  piece = ref(
    Math.max(0, cuts.value[active.value]?.regions.findIndex((r) => r.page === props.initialPage) ?? 0),
  )
const item = computed(() => cuts.value[active.value])
const area = computed(() => item.value?.regions[piece.value])
const page = ref(props.initialPage || area.value?.page || 1)
const tool = ref<'select' | 'append' | 'new' | 'replace' | 'split'>(item.value ? 'select' : 'new')
const canvas = ref<HTMLCanvasElement>(),
  board = ref<HTMLElement>(),
  reader = ref<HTMLElement>()
const zoom = ref(100)
const error = ref(''),
  working = ref(false)
const dirty = ref(false)
const undo = ref<{ cuts: Cut[]; index: number }[]>([])
const shown = computed(() =>
  cuts.value
    .flatMap((q, i) => q.regions.map((r, j) => ({ r, i, j })))
    .filter((o) => o.r.page === page.value),
)
const alerts = computed(() => layoutIssues(layout.value))
const stats = computed(() => {
  const map = new Map<string, number>()
  for (const c of cuts.value) map.set(c.kind, (map.get(c.kind) || 0) + 1)
  return [...map].map(([kind, n]) => kind + ' ' + n).join(' · ')
})
function before() {
  undo.value.push({ cuts: structuredClone(toRaw(cuts.value)), index: active.value })
  if (undo.value.length > 15) undo.value.shift()
  dirty.value = true
}
function revert() {
  const prev = undo.value.pop()
  if (!prev) return
  layout.value.cuts = prev.cuts
  select(prev.index)
}
function canLeave() {
  return !dirty.value || window.confirm('放弃本次切题调整？')
}
defineExpose({ canLeave })
function select(i: number, j = 0) {
  active.value = Math.max(0, Math.min(i, cuts.value.length - 1))
  piece.value = j
  tool.value = item.value ? 'select' : 'new'
  if (area.value) page.value = area.value.page
  nextTick(() => {
    if (reader.value) reader.value.scrollTop = 0
    const el = board.value
    if (el && area.value) el.scrollTop = Math.max(0, el.scrollHeight * area.value.y - 28)
  })
}
function box(r: Region) {
  return { left: r.x * 100 + '%', top: r.y * 100 + '%', width: r.w * 100 + '%', height: r.h * 100 + '%' }
}
let gen = 0
watch(
  [page, canvas],
  async () => {
    if (!canvas.value) return
    const run = ++gen
    working.value = true
    error.value = ''
    try {
      const img = await renderPage(layout.value.id, page.value, props.file)
      if (!canvas.value || run !== gen) return
      const target = canvas.value
      target.width = img.width
      target.height = img.height
      target.getContext('2d')!.drawImage(img, 0, 0)
      await nextTick()
      if (board.value)
        board.value.scrollTop =
          area.value?.page === page.value ? Math.max(0, board.value.scrollHeight * area.value.y - 28) : 0
    } catch {
      error.value = '本页无法显示，请换页或返回。'
    } finally {
      if (run === gen) working.value = false
    }
  },
  { flush: 'post' },
)
function clamp(n: number, start = 0, end = 1) {
  return Math.max(start, Math.min(end, n))
}
function point(e: PointerEvent) {
  const b = canvas.value!.getBoundingClientRect()
  return { x: clamp((e.clientX - b.left) / b.width), y: clamp((e.clientY - b.top) / b.height) }
}
let start: { x: number; y: number } | undefined
let edge: 'top' | 'bottom' | undefined
let original: Region | undefined
const drawing = ref<Region>()
function down(e: PointerEvent, side?: 'top' | 'bottom') {
  if (working.value || error.value || e.button !== 0 || start) return
  const p = point(e)
  if (tool.value === 'split') {
    const r = area.value
    if (!r || page.value !== r.page || p.y < r.y + 0.01 || p.y > r.y + r.h - 0.01) return
    before()
    const c = item.value
    const tail = c.regions.splice(piece.value + 1)
    const bottom = { ...r, y: p.y, h: r.y + r.h - p.y }
    r.h = p.y - r.y
    cuts.value.splice(active.value + 1, 0, {
      ...c,
      regions: [bottom, ...tail],
      text: '',
      number: c.number + 1,
    })
    select(active.value + 1)
    return
  }
  if (!side && tool.value === 'select') return
  ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
  start = p
  edge = side
  if (side) {
    before()
    original = { ...area.value }
  }
}
function move(e: PointerEvent) {
  if (!start) return
  const p = point(e)
  if (edge && original) {
    const r = area.value,
      end = original.y + original.h
    if (edge === 'top') {
      r.y = clamp(p.y, 0, end - 0.009)
      r.h = end - r.y
    } else r.h = clamp(p.y - r.y, 0.009, 1 - r.y)
  } else
    drawing.value = {
      page: page.value,
      x: Math.min(p.x, start.x),
      y: Math.min(p.y, start.y),
      w: Math.abs(p.x - start.x),
      h: Math.abs(p.y - start.y),
    }
}
function stop() {
  start = undefined
  edge = undefined
  original = undefined
  drawing.value = undefined
}
function up(e: PointerEvent) {
  if (!start) return
  move(e)
  const r = toRaw(drawing.value)
  stop()
  if (!r || r.w < 0.025 || r.h < 0.009) return
  before()
  const c = item.value
  if (!c || tool.value === 'new') {
    const i = c ? active.value + 1 : 0
    cuts.value.splice(i, 0, {
      number: c ? c.number + 1 : 1,
      kind: c?.kind || '解答题',
      section: c?.section || '',
      count: c?.count || 4,
      points: 0,
      text: '',
      regions: [r],
    })
    select(i)
  } else if (tool.value === 'append') {
    c.regions.push(r)
    select(active.value, c.regions.length - 1)
  } else {
    c.regions[piece.value] = r
    select(active.value, piece.value)
  }
}
function merge() {
  before()
  const c = cuts.value.splice(active.value + 1, 1)[0]
  item.value.regions.push(...c.regions)
  select(active.value)
}
function remove() {
  before()
  if (item.value.regions.length > 1) item.value.regions.splice(piece.value, 1)
  else cuts.value.splice(active.value, 1)
  select(active.value)
}
function apply() {
  const value = structuredClone(toRaw(layout.value))
  emit('apply', value, title.value.trim())
}
</script>
<template>
  <section class="cut">
    <div class="split wrap">
      <button class="link" @click="canLeave() && emit('back')"><ArrowLeft />返回预览</button>
      <strong>原卷切题 · {{ cuts.length }} 题</strong>
      <button
        class="primary"
        :disabled="
          !title.trim() || !cuts.length || cuts.some((c) => !Number.isInteger(c.number) || c.number < 1)
        "
        @click="apply"
      >
        <Check />应用到导入预览
      </button>
    </div>
    <div class="split wrap">
      <input v-model="title" aria-label="试卷名称" @input="dirty = true" maxlength="180" />
      <small
        >{{ stats || '未定位到题号，拖动框选第一题' }}
        {{
          layout.expected
            ? (layout.sections?.length ? ' · 各大题标注合计 ' : ' · 按一页一题预计 ') +
              layout.expected +
              ' 题'
            : ''
        }}</small
      >
    </div>
    <div class="columns">
      <section>
        <div class="row wrap tools">
          <button class="link" aria-label="前页" :disabled="page <= 1" @click="page--">
            <ChevronLeft />
          </button>
          <select v-model="page" aria-label="原卷页码">
            <option v-for="n in layout.pages" :value="n" :key="n">
              第 {{ n }} / {{ layout.pages }} 页
            </option>
          </select>
          <button class="link" aria-label="后页" :disabled="page >= layout.pages" @click="page++">
            <ChevronRight />
          </button>
          <button class="link" @click="zoom = zoom === 100 ? 155 : 100">
            {{ zoom === 100 ? '放大' : '适宽' }}
          </button>
          <button class="link" @click="revert" :disabled="!undo.length"><Undo2 />撤销</button>
        </div>
        <div ref="board" class="board">
          <p v-if="working">正在打开第 {{ page }} 页…</p>
          <p class="warning" v-if="error">{{ error }}</p>
          <div
            class="sheet"
            :class="{ draw: tool !== 'select' }"
            :style="{ width: zoom + '%', visibility: working || error ? 'hidden' : 'visible' }"
            @pointerdown="down($event)"
            @pointermove="move"
            @pointerup="up"
            @pointercancel="stop"
          >
            <canvas ref="canvas" />
            <button
              v-for="{ r, i, j } in shown"
              :key="i + '-' + j"
              class="box"
              :class="{ chosen: i === active && j === piece }"
              :style="box(r)"
              :aria-label="'选中第 ' + (i + 1) + ' 题'"
              @click="select(i, j)"
            ></button>
            <template v-if="area?.page === page && tool === 'select'">
              <button
                v-for="side in ['top', 'bottom'] as const"
                :key="side"
                class="grip"
                :aria-label="'调整' + (side === 'top' ? '上' : '下') + '边界'"
                :style="{
                  top: (area.y + (side === 'top' ? 0 : area.h)) * 100 + '%',
                  left: (area.x + area.w / 2) * 100 + '%',
                }"
                @pointerdown.stop="down($event, side)"
              ></button>
            </template>
            <div class="box chosen" v-if="drawing" :style="box(drawing)"></div>
          </div>
        </div>
      </section>
      <section>
        <div class="row wrap tools">
          <button class="link" :disabled="active <= 0" @click="select(active - 1)">
            <ChevronLeft />
          </button>
          <select
            :value="active"
            aria-label="跳到切题"
            @change="select(Number(($event.target as HTMLSelectElement).value))"
          >
            <option v-for="(c, i) in cuts" :key="i" :value="i">
              {{ i + 1 }} · {{ c.section || c.kind }} 第 {{ c.number }} 题
            </option>
          </select>
          <button class="link" :disabled="active + 1 >= cuts.length" @click="select(active + 1)">
            <ChevronRight />
          </button>
        </div>
        <div class="sample" ref="reader">
          <template v-if="item">
            <div class="split wrap"><b>阅读预览</b><small>原图 · 点击片段定位原页</small></div>
            <button
              v-for="(r, j) in item.regions"
              class="part"
              :class="{ picked: j === piece }"
              :key="j"
              @click="select(active, j)"
            >
              <Fragment :file="file" :id="layout.id" :area="r" />
            </button>
            <div class="row wrap tools" @change="dirty = true">
              <label
                >分区 <input v-model="item.section" maxlength="40" placeholder="例如 一、选择题"
              /></label>
              <label>原题号 <input v-model.number="item.number" type="number" min="1" /></label>
              <select v-model="item.kind" aria-label="题型">
                <option v-for="k in types" :key="k">{{ k }}</option>
              </select>
              <label v-if="['单选题', '多选题'].includes(item.kind)"
                >选项
                <select v-model="item.count">
                  <option v-for="n in 7" :key="n" :value="n + 1">{{ n + 1 }} 个</option>
                </select></label
              >
            </div>
            <p class="warning" v-if="alerts.length">{{ alerts.join('。') }}</p>
            <small>题面保留原图，选项数量与题型请核对。当前分割线可上下拖动。</small>
          </template>
          <p v-else>选择左侧原卷中的题目范围。手机上用手指拖出矩形。</p>
        </div>
      </section>
    </div>
    <div class="row wrap tools">
      <button :class="tool === 'select' ? 'soft' : 'btn'" @click="tool = 'select'">定位</button>
      <button :class="tool === 'new' ? 'soft' : 'btn'" @click="tool = 'new'"><Plus />框选新题</button>
      <template v-if="item">
        <button :class="tool === 'replace' ? 'soft' : 'btn'" @click="tool = 'replace'">重框片段</button>
        <button :class="tool === 'append' ? 'soft' : 'btn'" @click="tool = 'append'">追加跨页</button>
        <button :class="tool === 'split' ? 'soft' : 'btn'" @click="tool = 'split'">
          <Scissors />拆分
        </button>
        <button class="btn" @click="merge" :disabled="active + 1 >= cuts.length">合并下题</button>
        <button class="link warning" @click="remove">
          <Trash2 />{{ item.regions.length > 1 ? '删除片段' : '删除此题' }}
        </button>
      </template>
    </div>
    <small>{{
      tool === 'split'
        ? '在选中片段内点击分割位置。'
        : tool === 'select'
          ? '点击原卷题目或切换题号进行对照。应用后还需确认导入。'
          : tool === 'append'
            ? '翻到续页后拖出选框，新片段将接在本题下方。'
            : '在原卷上拖出矩形框，完成后自动回到定位模式。'
    }}</small>
  </section>
</template>
<style scoped>
.cut,
.sample {
  display: grid;
  gap: 10px;
  min-width: 0;
  grid-template-columns: minmax(0, 1fr);
}
.columns {
  display: grid;
  grid-template-columns: 1.1fr 1fr;
  gap: 16px;
}
.columns > section {
  min-width: 0;
}
.tools {
  gap: 6px;
  font-size: 13px;
  padding: 3px 0;
}
.tools :is(.btn, .soft, select),
.cut .tools input[type='number'] {
  padding: 6px 9px;
  min-height: 34px;
  font-size: 13px;
}
.tools label {
  display: flex;
  align-items: center;
  gap: 5px;
}
.cut .tools label input:not([type]) {
  max-width: 150px;
  padding: 6px;
}
.tools input[type='number'] {
  width: 62px;
}
.tools select {
  max-width: 72%;
}
.board,
.sample {
  height: clamp(290px, 54dvh, 760px);
  overflow: auto;
  border-radius: var(--radius);
  border: 1px solid var(--line);
  background: var(--surface-subtle);
  overscroll-behavior: contain;
}
.sample {
  background: var(--surface);
  padding: 12px;
  align-content: start;
}
.sheet {
  position: relative;
  user-select: none;
}
.sheet canvas {
  width: 100%;
  display: block;
}
.box {
  position: absolute;
  border: 1px solid color-mix(in srgb, var(--green) 45%, transparent);
  background: color-mix(in srgb, var(--green) 6%, transparent);
}
.box:hover,
.chosen {
  outline: 2px solid var(--green);
  outline-offset: -1px;
  background: color-mix(in srgb, var(--green) 14%, transparent);
}
.grip {
  position: absolute;
  transform: translate(-50%, -50%);
  width: 48px;
  height: 13px;
  touch-action: none;
  border-radius: 8px;
  background: var(--green);
  cursor: ns-resize;
}
.grip:after {
  content: '';
  width: 20px;
  border-top: 2px solid white;
}
.draw {
  cursor: crosshair;
  touch-action: none;
}
.draw .box {
  pointer-events: none;
}
.part {
  display: block;
  width: 100%;
  border: 1px solid transparent;
  padding: 4px;
}
.part.picked {
  border-color: var(--green);
}
@media (max-width: 760px) {
  .columns {
    grid-template-columns: minmax(0, 1fr);
    gap: 6px;
  }
  .board {
    height: 39dvh;
  }
  .sample {
    height: auto;
    max-height: 33dvh;
  }
  .cut {
    gap: 6px;
  }
  .cut .split input {
    width: 100%;
  }
}
</style>
