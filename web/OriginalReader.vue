<script setup lang="ts">
import { onMounted, onBeforeUnmount, ref } from 'vue'
import { ArrowLeft, ChevronLeft, ChevronRight, Minus, Plus } from 'lucide-vue-next'
import type { PDFDocumentLoadingTask, PDFDocumentProxy } from 'pdfjs-dist/legacy/build/pdf.mjs'
import type { Material, Region } from './model.ts'
import { extension } from './formats.ts'
import { readerIssue } from './readerStatus.ts'
const props = defineProps<{ files: File[]; material?: Material; startPage?: number }>()
const emit = defineEmits<{ back: []; update: [change: Partial<Material>] }>()
const selecting = ref(false),
  contrast = ref(false),
  draft = ref<Region>()
let start: { x: number; y: number } | undefined
function point(e: PointerEvent) {
  const r = canvas.value!.getBoundingClientRect()
  return {
    x: Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)),
    y: Math.max(0, Math.min(1, (e.clientY - r.top) / r.height)),
  }
}
function begin(e: PointerEvent) {
  if (!selecting.value || e.button !== 0) return
  ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
  start = point(e)
}
function mark(e: PointerEvent) {
  if (!start) return
  const p = point(e)
  draft.value = {
    page: page.value,
    x: Math.min(p.x, start.x),
    y: Math.min(p.y, start.y),
    w: Math.abs(p.x - start.x),
    h: Math.abs(p.y - start.y),
  }
}
function finish(e: PointerEvent) {
  if (!start) return
  mark(e)
  const r = draft.value
  if (e.type === 'pointerup' && r && r.w > 0.005 && r.h > 0.002)
    emit('update', { highlights: [...(props.material?.highlights || []), r] })
  start = undefined
  draft.value = undefined
  selecting.value = false
}
function style(r: Region) {
  return { left: r.x * 100 + '%', top: r.y * 100 + '%', width: r.w * 100 + '%', height: r.h * 100 + '%' }
}
const page = ref(1),
  total = ref(0),
  zoom = ref(100),
  error = ref(''),
  loading = ref(true)
const canvas = ref<HTMLCanvasElement>(),
  viewport = ref<HTMLElement>()
let task: PDFDocumentLoadingTask | undefined
let doc: PDFDocumentProxy | undefined
let closed = false
async function show(n: number) {
  if (closed || !canvas.value || n < 1 || n > total.value) return
  loading.value = true
  error.value = ''
  page.value = n
  if (props.material) emit('update', { page: n })
  const target = canvas.value
  if (viewport.value) viewport.value.scrollTop = viewport.value.scrollLeft = 0
  try {
    if (doc) {
      const sheet = await doc.getPage(n)
      try {
        if (closed) return
        const size = sheet.getViewport({ scale: 1 })
        const view = sheet.getViewport({ scale: Math.min(3, 2500 / Math.max(size.width, size.height)) })
        target.width = Math.ceil(view.width)
        target.height = Math.ceil(view.height)
        await sheet.render({ canvas: target, viewport: view }).promise
      } finally {
        sheet.cleanup()
      }
    } else {
      const bitmap = await createImageBitmap(props.files[n - 1])
      try {
        if (closed) return
        const scale = Math.min(1, 3200 / Math.max(bitmap.width, bitmap.height))
        target.width = Math.round(bitmap.width * scale)
        target.height = Math.round(bitmap.height * scale)
        target.getContext('2d')!.drawImage(bitmap, 0, 0, target.width, target.height)
      } finally {
        bitmap.close()
      }
    }
  } catch {
    error.value = '本页无法显示，请检查原文件。'
  } finally {
    loading.value = false
  }
}
onMounted(async () => {
  try {
    if (extension(props.files[0].name) === 'pdf') {
      const { openPdf } = await import('./pdf.ts')
      if (closed) return
      task = await openPdf(new Uint8Array(await props.files[0].arrayBuffer()))
      if (closed) {
        await task.destroy()
        return
      }
      doc = await task.promise
      total.value = doc.numPages
    } else total.value = props.files.length
    await show(Math.min(total.value, props.startPage || props.material?.page || 1))
  } catch (e) {
    error.value = readerIssue(e) ?? '无法打开文件，请检查文件是否损坏或需要密码。'
    loading.value = false
  }
})
onBeforeUnmount(() => {
  closed = true
  void task?.destroy()
})
</script>
<template>
  <section class="original-reader">
    <button v-if="!material" class="link" @click="emit('back')">
      <ArrowLeft />{{ startPage ? '返回题目' : '返回导入' }}
    </button>
    <h2 v-if="!material">{{ files[doc ? 0 : page - 1].name }}</h2>
    <small v-if="!material && !startPage">原件仅在本次打开，未做文字识别或脱敏，不会写入题库。</small>
    <div class="split wrap">
      <div class="row">
        <button class="btn" aria-label="上一页" :disabled="loading || page <= 1" @click="show(page - 1)">
          <ChevronLeft />
        </button>
        <select
          aria-label="跳到原件页"
          :value="page"
          :disabled="loading"
          @change="show(Number(($event.target as HTMLSelectElement).value))"
        >
          <option v-for="n in total" :value="n" :key="n">{{ n }} / {{ total }} 页</option>
        </select>
        <button
          class="btn"
          aria-label="下一页"
          :disabled="loading || page >= total"
          @click="show(page + 1)"
        >
          <ChevronRight />
        </button>
      </div>
      <div class="row">
        <button class="icon-btn" aria-label="缩小" :disabled="zoom <= 50" @click="zoom -= 25">
          <Minus />
        </button>
        <button class="link" @click="zoom = 100" title="恢复宽度">{{ zoom }}%</button>
        <button class="icon-btn" aria-label="放大" :disabled="zoom >= 250" @click="zoom += 25">
          <Plus />
        </button>
      </div>
    </div>
    <div class="row wrap" v-if="material">
      <button class="link" @click="selecting = !selecting" :disabled="loading || !!error">
        {{ selecting ? '拖动画框 · 取消' : '框选高亮' }}
      </button>
      <button
        class="link"
        v-if="material.highlights?.some((r) => r.page === page)"
        @click="
          emit('update', {
            highlights: material.highlights.filter(
              (r, i, a) => i !== a.map((v) => v.page).lastIndexOf(page),
            ),
          })
        "
      >
        撤销本页高亮
      </button>
      <button class="link" @click="contrast = !contrast">
        {{ contrast ? '恢复原色' : '增强对比度' }}
      </button>
      <select
        v-if="Object.values(material.notes || {}).some(Boolean)"
        :disabled="loading"
        aria-label="批注目录"
        value=""
        @change="show(+($event.target as HTMLSelectElement).value)"
      >
        <option value="" disabled>批注目录</option>
        <option
          v-for="n in Object.keys(material.notes || {}).filter((k) => material?.notes?.[k])"
          :key="n"
          :value="n"
        >
          第 {{ n }} 页
        </option>
      </select>
    </div>
    <div class="page-scroll" ref="viewport">
      <p class="warning" v-if="error">{{ error }}</p>
      <p v-if="loading" role="status">正在打开原件…</p>
      <div
        class="surface"
        v-show="!loading && !error"
        :style="{ width: zoom + '%' }"
        :class="{ selecting }"
        @pointerdown="begin"
        @pointermove="mark"
        @pointerup="finish"
        @pointercancel="finish"
      >
        <canvas
          ref="canvas"
          :style="{ filter: contrast ? 'contrast(1.35) brightness(1.06)' : 'none' }"
          :aria-label="'第 ' + page + ' 页'"
        ></canvas>
        <i
          v-for="(r, i) in material?.highlights?.filter((r) => r.page === page)"
          :key="i"
          :style="style(r)"
        ></i>
        <i v-if="draft" :style="style(draft)"></i>
      </div>
    </div>
    <label v-if="material && total" class="field"
      >第 {{ page }} 页批注<textarea
        rows="3"
        :value="material.notes?.[page] || ''"
        @input="
          emit('update', {
            notes: { ...material.notes, [page]: ($event.target as HTMLTextAreaElement).value },
          })
        "
        placeholder="记下这页的重点，输入自动保存"
      ></textarea>
    </label>
  </section>
</template>
<style scoped>
.original-reader {
  display: grid;
  gap: 10px;
  grid-template-columns: minmax(0, 1fr);
}
.original-reader > .link {
  justify-self: start;
}
.original-reader .btn,
.original-reader select {
  min-height: 36px;
  padding: 6px 8px;
}
.page-scroll {
  overflow: auto;
  max-height: calc(88dvh - 215px);
  overscroll-behavior: contain;
  background: #f2f5f3;
  border: 1px solid var(--line);
  border-radius: 10px;
}
.surface {
  position: relative;
  margin: auto;
}
.surface.selecting {
  touch-action: none;
  cursor: crosshair;
}
.surface i {
  position: absolute;
  pointer-events: none;
  background: #ffd84867;
  mix-blend-mode: multiply;
}
canvas {
  width: 100%;
  margin: auto;
  display: block;
}
.page-scroll p {
  padding: 18px;
}
</style>
