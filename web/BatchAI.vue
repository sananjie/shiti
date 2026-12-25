<script setup lang="ts">
import InlineFigures from './InlineFigures.vue'
import { computed, ref, watch, nextTick, shallowRef } from 'vue'
import { Download, FileInput, ArrowRight, ChevronDown, X, Check, CircleAlert } from 'lucide-vue-next'
import { type Snapshot, accept } from './db.ts'
import { labels, type Question } from './model.ts'
import { preference, prefer } from './preferences.ts'
import {
  tasks,
  formats,
  needs,
  packTasks,
  download,
  reviewFiles,
  type Source,
  type Task,
  type Format,
} from './aiFiles.ts'

const props = defineProps<{ data: Snapshot }>()
const emit = defineEmits<{ updated: [message: string] }>()
const task = ref<Task>(tasks[0])
const format = ref<Format>(formats[0])
const cap = ref(20)
const ids = ref(props.data.papers.map((p) => p.id))
// Remember only the last exported selection. No question text or AI responses go into preferences.
function restoreSelection() {
  try {
    const saved = JSON.parse(preference('aiScope', 'null'))
    if (!saved || !Array.isArray(saved.ids)) return
    const valid = ids.value.filter((id) => saved.ids.includes(id))
    if (!valid.length) return
    ids.value = valid
    if (tasks.includes(saved.task)) task.value = saved.task
    if (formats.includes(saved.format)) format.value = saved.format
    if ([10, 20, 30, 50].includes(saved.cap)) cap.value = saved.cap
  } catch {
    /* Missing or outdated preference */
  }
}
restoreSelection()
const pending = computed(() => props.data.questions.filter((q) => needs(q, task.value)))
const papers = computed(() => {
  const counts = new Map<string, number>()
  for (const q of pending.value) counts.set(q.paperId, (counts.get(q.paperId) || 0) + 1)
  return props.data.papers
    .map((p) => ({ ...p, count: counts.get(p.id) || 0 }))
    .filter((p) => p.count > 0)
})
const groups = computed(() =>
  [...new Set(papers.value.map((p) => p.subject))].map((name) => {
    const entries = papers.value.filter((p) => p.subject === name)
    const keys = entries.map((p) => p.id)
    return { name, entries, keys, selected: keys.filter((id) => ids.value.includes(id)).length }
  }),
)
const chosen = computed(() => papers.value.filter((p) => ids.value.includes(p.id)))
const scope = computed(() =>
  chosen.value.flatMap((p) => pending.value.filter((q) => q.paperId === p.id)),
)
const paperNames = computed(
  () => new Map(props.data.papers.map((p) => [p.id, p.subject + ' / ' + p.title])),
)
const describe = (q: Question) => paperNames.value.get(q.paperId) + ' · 第 ' + q.no + ' 题'
const parts = computed(() => packTasks(chosen.value, scope.value, task.value, format.value, cap.value))
const files = shallowRef<Source[]>([])
const pasted = ref('')
const error = ref(''),
  notice = ref(''),
  busy = ref(false)
const report = ref<ReturnType<typeof reviewFiles>>()
const reportAnchor = ref<HTMLElement>()
const rows = computed(() => report.value?.rows || [])
const selected = computed(() => rows.value.filter((row) => row.selected))
const regular = computed(() => rows.value.filter((row) => !row.caution))
const cautionCount = computed(() => rows.value.length - regular.value.length)
const filter = ref<'全部' | '有疑问' | '未勾选'>('全部')
const page = ref(0)
const pageSize = 10
const filtered = computed(() =>
  rows.value.filter(
    (row) => filter.value === '全部' || (filter.value === '有疑问' ? row.caution : !row.selected),
  ),
)
const shown = computed(() => filtered.value.slice(page.value * pageSize, (page.value + 1) * pageSize))
watch(filter, () => (page.value = 0))
watch(
  () => filtered.value.length,
  (n) => {
    page.value = Math.min(page.value, Math.max(0, Math.ceil(n / pageSize) - 1))
  },
)
function invalidate() {
  report.value = undefined
  notice.value = ''
  error.value = ''
  page.value = 0
  filter.value = '全部'
}
watch([task, ids, files, pasted], invalidate, { flush: 'sync' })
function toggle(keys: string[], on: boolean) {
  ids.value = on ? [...new Set([...ids.value, ...keys])] : ids.value.filter((id) => !keys.includes(id))
}
function exportParts(batch = parts.value) {
  if (!batch.length) return
  error.value = ''
  try {
    download(batch)
    prefer(
      'aiScope',
      JSON.stringify({
        ids: chosen.value.map((p) => p.id),
        task: task.value,
        format: format.value,
        cap: cap.value,
      }),
    )
    notice.value =
      '已生成 ' +
      batch.length +
      ' 份任务，共 ' +
      batch.reduce((n, p) => n + p.count, 0) +
      ' 题。' +
      (batch.length > 1
        ? '解压 ZIP 后，逐份提交 Markdown 文件。'
        : '请把 Markdown 文件交给你选择的 AI。')
  } catch {
    error.value = '文件生成失败，请改用分包或缩小范围重试。'
  }
}
function exportMissing() {
  if (report.value)
    exportParts(packTasks(chosen.value, report.value.missing, task.value, format.value, cap.value))
}
async function readFiles(event: Event) {
  const input = event.target as HTMLInputElement
  const incoming = Array.from(input.files || [])
  input.value = ''
  if (!incoming.length) return
  busy.value = true
  const added: Source[] = []
  const failed: string[] = []
  try {
    for (const file of incoming) {
      try {
        added.push({ name: file.name, text: await file.text() })
      } catch {
        failed.push(file.name)
      }
    }
    if (added.length) files.value = [...files.value, ...added]
    if (failed.length) error.value = '读取失败，请重新选择 ' + failed.join('、')
  } finally {
    busy.value = false
  }
}
function preview() {
  invalidate()
  const sources = [...files.value]
  if (pasted.value.trim()) sources.push({ name: '粘贴内容', text: pasted.value })
  report.value = reviewFiles(sources, scope.value, task.value)
  scrollToReport()
}
function scrollToReport() {
  nextTick(() => reportAnchor.value?.scrollIntoView?.({ block: 'start' }))
}
function turn(delta: number) {
  page.value += delta
  scrollToReport()
}
async function save() {
  if (!report.value || busy.value || !selected.value.length) return
  const current = report.value
  const picked = selected.value
  const count = picked.length
  busy.value = true
  error.value = ''
  try {
    await accept(picked, true)
    const savedIds = new Set(picked.map((r) => r.q.id))
    current.rows = current.rows.filter((r) => !savedIds.has(r.q.id))
    files.value = []
    pasted.value = ''
    report.value = current
    notice.value = '已保存 ' + count + ' 题。其余结果可继续核对，重新导出时只包含仍需补充的题目。'
    emit('updated', '已保存 ' + count + ' 题的补充内容')
    scrollToReport()
  } catch (e) {
    error.value = e instanceof Error ? e.message : '本次未保存，请检查本地存储空间。'
  } finally {
    busy.value = false
  }
}
</script>
<template>
  <div class="batch-ai stack">
    <div class="split wrap">
      <div class="segments wrap" role="group" aria-label="补充内容">
        <button
          v-for="t in tasks"
          :key="t"
          :class="{ active: task === t }"
          :aria-pressed="task === t"
          :disabled="busy"
          @click="task = t"
        >
          {{ t }}
        </button>
      </div>
      <small>{{
        task === '仅补解析' ? '只处理已有答案、缺少解析的题。' : '只补缺失项，保留已有答案和解析。'
      }}</small>
    </div>
    <div class="setup">
      <section class="panel stack scope">
        <div class="split wrap">
          <h3><span class="step">1</span>选择试卷</h3>
          <div class="row">
            <button class="link" :disabled="busy" @click="ids = data.papers.map((p) => p.id)">
              全选
            </button>
            <button class="link" :disabled="busy" @click="ids = []">清空</button>
          </div>
        </div>
        <div v-if="papers.length" class="paper-groups">
          <div v-for="g in groups" :key="g.name" class="paper-group">
            <div class="split">
              <label>
                <input
                  type="checkbox"
                  :checked="g.selected === g.keys.length"
                  :indeterminate="g.selected > 0 && g.selected < g.keys.length"
                  :disabled="busy"
                  @change="toggle(g.keys, ($event.target as HTMLInputElement).checked)"
                />
                <b>{{ g.name }}</b>
              </label>
              <small>{{ g.selected }} / {{ g.keys.length }} 套</small>
            </div>
            <label v-for="p in g.entries" :key="p.id" class="paper-option">
              <input type="checkbox" v-model="ids" :value="p.id" :disabled="busy" /><span>{{
                p.title
              }}</span
              ><small>{{ p.count }} 题</small>
            </label>
          </div>
        </div>
        <p class="muted" v-else>{{ data.papers.length ? '这类题目已全部补完。' : '请先导入试卷。' }}</p>
        <strong class="scope-total">已选 {{ chosen.length }} 套 · {{ scope.length }} 题待补充</strong>
      </section>
      <section class="panel stack export">
        <h3><span class="step">2</span>导出 AI 任务</h3>
        <div class="row wrap">
          <select aria-label="导出方式" v-model="format">
            <option v-for="v in formats" :key="v">{{ v }}</option>
          </select>
          <select v-if="format === '智能分包'" aria-label="每份题数上限" v-model.number="cap">
            <option v-for="n in [10, 20, 30, 50]" :key="n" :value="n">每份最多 {{ n }} 题</option>
          </select>
        </div>
        <small>{{
          format === '智能分包'
            ? '同时按题目长度分包，长题自动减少每份题数，单题保持完整。'
            : format === '按卷导出'
              ? '每套试卷生成一份任务，适合按章节补充。'
              : '所选题目放在一份文件里。题目过多时，AI 的回复可能被截断。'
        }}</small>
        <button class="primary" :disabled="!parts.length || busy" @click="exportParts()">
          <Download />{{
            parts.length > 1
              ? '下载 ZIP · ' + parts.length + ' 份任务'
              : '下载 Markdown · ' + scope.length + ' 题'
          }}
        </button>
        <details v-if="parts.length">
          <summary>查看任务文件 · {{ parts.length }} 份 <ChevronDown /></summary>
          <div class="split fileline" v-for="part in parts" :key="part.name">
            <span>{{ part.name }}</span><button class="link" @click="exportParts([part])">
              单独下载
            </button>
          </div>
        </details>
        <small
          >文件已写好提示词和题目编号，不含你的作答记录。请自行上传至允许分享这些题目的 AI
          工具，拾题不会自动发送。</small
        >
      </section>
    </div>
    <section class="panel stack">
      <div class="split wrap">
        <h3><span class="step">3</span>导入 AI 回复</h3>
        <label class="btn input-files"
          ><FileInput />选择 JSON 文件
          <input
            type="file"
            aria-label="批量读取 JSON"
            accept=".json,.txt"
            multiple
            :disabled="busy"
            @change="readFiles"
          />
        </label>
      </div>
      <small
        >可多次添加文件，也可直接粘贴 JSON 数组。按上方勾选的范围匹配，已经保存的题目会自动跳过。</small
      >
      <div v-if="files.length" class="file-tags row wrap">
        <button
          v-for="(f, i) in files"
          :key="i"
          class="chip"
          :aria-label="'移除 ' + f.name"
          :disabled="busy"
          @click="files = files.filter((_, idx) => idx !== i)"
        >
          {{ f.name }}<X />
        </button>
      </div>
      <textarea
        v-model="pasted"
        rows="3"
        aria-label="粘贴批量 JSON"
        :disabled="busy"
        placeholder="在此粘贴 AI 返回的 JSON，保留每题原始 id"
      ></textarea>
      <div class="split wrap">
        <small>已添加 {{ files.length }} 个文件{{ pasted.trim() ? ' · 含粘贴内容' : '' }}</small>
        <button
          class="soft"
          :disabled="busy || !scope.length || (!files.length && !pasted.trim())"
          @click="preview"
        >
          预览匹配结果 <ArrowRight />
        </button>
      </div>
    </section>
    <div ref="reportAnchor" class="results stack">
      <p v-if="notice" class="notice" role="status"><Check />{{ notice }}</p>
      <p v-if="error" class="warning" role="alert">{{ error }}</p>
      <section class="panel stack" v-if="report">
        <div class="split wrap">
          <h3>核对结果</h3>
          <button v-if="report.missing.length" class="btn" @click="exportMissing">
            <Download />只导出漏题 · {{ report.missing.length }} 题
          </button>
        </div>
        <div class="report" aria-live="polite">
          <div>
            <b>{{ rows.length }}</b
            >可核对保存
          </div>
          <div>
            <b>{{ report.missing.length }}</b
            >未返回
          </div>
          <div>
            <b>{{ report.issues.length }}</b
            >冲突或无效
          </div>
          <div>
            <b>{{ report.warnings.length }}</b
            >导入提示
          </div>
        </div>
        <small v-if="report.cleaned">已清理 {{ report.cleaned }} 份回复中的复制格式。</small>
        <details v-if="report.warnings.length || report.issues.length" open>
          <summary>查看异常详情 <ChevronDown /></summary>
          <p v-for="item in report.issues" :key="item.q.id" class="warning">
            {{ describe(item.q) }} · {{ item.reason }}
          </p>
          <p v-for="(msg, i) in report.warnings" :key="i" class="warning">{{ msg }}</p>
        </details>
        <details v-if="report.missing.length">
          <summary>查看未返回的题目 <ChevronDown /></summary>
          <p v-for="q in report.missing" :key="q.id">{{ describe(q) }} · {{ q.stem.slice(0, 50) }}</p>
        </details>
        <template v-if="rows.length">
          <div class="split wrap">
            <h3>待核对 · {{ rows.length }} 题</h3>
            <select v-model="filter" aria-label="筛选匹配结果">
              <option value="全部">全部</option>
              <option value="有疑问">有疑问 · {{ cautionCount }}</option>
              <option value="未勾选">未勾选</option>
            </select>
          </div>
          <small>编号匹配不能保证答案正确。批量勾选会跳过有疑问的结果，这些题需要逐条核对。</small>
          <div class="split wrap batch-confirm">
            <div class="row wrap">
              <button
                class="link"
                :disabled="busy || !regular.length"
                @click="regular.forEach((r) => (r.selected = true))"
              >
                勾选全部无提示项
              </button>
              <button
                class="link"
                :disabled="busy || !selected.length"
                @click="rows.forEach((r) => (r.selected = false))"
              >
                取消勾选
              </button>
            </div>
            <button class="primary" :disabled="busy || !selected.length" @click="save">
              <Check />核对并保存 {{ selected.length }} 题
            </button>
          </div>
          <p v-if="!shown.length" class="muted">当前筛选下没有匹配结果。</p>
          <article v-for="r in shown" :key="r.q.id" class="review">
            <div class="split wrap">
              <label
                ><input type="checkbox" :disabled="busy" v-model="r.selected" /><strong>{{
                  describe(r.q)
                }}</strong></label
              >
              <b>{{ r.explainOnly ? '已有答案' : '建议答案' }} {{ r.answer }}</b>
            </div>
            <p v-if="r.caution" class="warning"><CircleAlert :size="16" /> {{ r.caution }}</p>
            <p class="pre"><InlineFigures :text="r.q.stem" :figures="r.q.figures" /></p>
            <div class="pre" v-for="(o, i) in r.q.options" :key="i">
              {{ labels(r.q)[i] }}. <InlineFigures :text="o" :figures="r.q.figures" />
            </div>
            <p class="pre explanation" v-if="r.explanation">{{ r.explanation }}</p>
          </article>
          <div v-if="filtered.length > pageSize" class="split">
            <button class="btn" :disabled="page === 0" @click="turn(-1)">上一页</button>
            <small>{{ page + 1 }} / {{ Math.ceil(filtered.length / pageSize) }}</small>
            <button class="btn" :disabled="(page + 1) * pageSize >= filtered.length" @click="turn(1)">
              下一页
            </button>
          </div>
        </template>
      </section>
    </div>
  </div>
</template>
<style scoped>
.batch-ai {
  font-size: 14px;
}
.setup {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1.1fr);
  gap: 17px;
}
.panel {
  padding: 22px;
  gap: 13px;
}
h3,
label {
  display: flex;
  align-items: center;
  gap: 9px;
}
.step {
  display: inline-grid;
  place-items: center;
  width: 25px;
  height: 25px;
  font-size: 13px;
  border-radius: var(--radius-sm);
  background: var(--mint);
  color: var(--green);
}
.paper-groups {
  max-height: 236px;
  overflow: auto;
  overscroll-behavior: contain;
  padding-right: 6px;
}
.paper-group + .paper-group {
  border-top: 1px solid var(--line);
  margin-top: 8px;
  padding-top: 8px;
}
.paper-group label,
.review label {
  cursor: pointer;
  min-width: 0;
}
.paper-group input,
.review input {
  margin: 0;
  flex-shrink: 0;
}
.paper-option {
  padding: 5px 6px 5px 22px;
}
.paper-option:hover {
  background: var(--mint);
  border-radius: 6px;
}
.paper-option small {
  margin-left: auto;
  white-space: nowrap;
}
.scope-total {
  margin-top: auto;
  color: var(--green);
}
.input-files {
  position: relative;
  overflow: hidden;
}
.input-files input {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  opacity: 0;
  cursor: pointer;
}
.input-files:focus-within {
  outline: 2.5px solid var(--focus);
}
.file-tags button {
  max-width: 100%;
  white-space: normal;
  overflow-wrap: anywhere;
}
.batch-confirm {
  position: sticky;
  top: 0;
  z-index: 1;
  padding: 12px 0;
  background: var(--surface);
  border-bottom: 1px solid var(--line);
}
.batch-confirm .link {
  color: var(--green);
}
.results {
  scroll-margin-top: 12px;
  overflow-wrap: anywhere;
}
.review {
  background: var(--surface-subtle);
  color: var(--ink);
  border: 1px solid var(--line);
}
.review:has(:checked) {
  border-color: var(--green);
  background: var(--mint);
}
.review .split b {
  color: var(--green);
}
@media (max-width: 720px) {
  .setup {
    grid-template-columns: minmax(0, 1fr);
  }
  .panel {
    padding: 16px;
  }
  .paper-groups {
    max-height: 184px;
  }
  .report {
    display: grid;
    grid-template-columns: 1fr 1fr;
  }
  .batch-ai .segments button {
    font-size: 13px;
    padding-inline: 7px;
  }
}
</style>
