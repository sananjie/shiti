<script setup lang="ts">
import InlineFigures from './InlineFigures.vue'
import { ref, computed, watch } from 'vue'
import BatchAI from './BatchAI.vue'
import AnswerFile from './AnswerFile.vue'
import { Files, ClipboardCopy, ArrowRight, FileInput, Check, ChevronDown } from 'lucide-vue-next'
import { proposals, promptFor, labels, type Proposal } from './model.ts'
import { accept, type Snapshot } from './db.ts'
const props = defineProps<{ data: Snapshot }>()
const emit = defineEmits<{ updated: [msg: string] }>()
const bulk = ref(false)
const noAnswer = computed(() => props.data.questions.filter((q) => !q.answer))
const noExplanation = computed(() => props.data.questions.filter((q) => q.answer && !q.explanation))
const explain = ref(noAnswer.value.length === 0 && noExplanation.value.length > 0)
const label = computed(() => (explain.value ? '解析' : '答案'))
const missing = computed(() => (explain.value ? noExplanation.value : noAnswer.value))
const papers = computed(() =>
  props.data.papers
    .map((p) => ({
      ...p,
      count: missing.value.filter((q) => q.paperId === p.id).length,
    }))
    .filter((p) => p.count),
)
const pid = ref(''),
  method = ref<'ai' | 'number' | 'file'>('ai'),
  ai = computed(() => method.value === 'ai'),
  byFile = computed(() => method.value === 'file'),
  fileVersion = ref(0),
  start = ref(0),
  text = ref(''),
  feedback = ref(''),
  busy = ref(false)
const paper = computed(() => papers.value.find((p) => p.id === pid.value) || papers.value[0])
const list = computed(() => missing.value.filter((q) => q.paperId === paper.value?.id))
const batch = computed(() => list.value.slice(start.value, start.value + 10))
const rows = ref<Proposal[]>([]),
  warnings = ref<string[]>([])
const picked = computed(() => rows.value.filter((r) => r.selected))
const regular = computed(() => rows.value.filter((r) => !r.caution))
const hasCautions = computed(() => regular.value.length < rows.value.length)
const allPicked = computed(() => picked.value.length > 0 && regular.value.every((r) => r.selected))
const prompt = computed(() => promptFor(batch.value, explain.value))
const promptArea = ref<HTMLTextAreaElement>()
function reset() {
  rows.value = []
  warnings.value = []
  feedback.value = ''
}
function previewKey(entries: Proposal[]) {
  reset()
  rows.value = entries
}
function toggleAll() {
  if (allPicked.value) {
    for (const row of rows.value) row.selected = false
  } else {
    for (const row of regular.value) row.selected = true
  }
}
watch(bulk, () => {
  if (byFile.value) reset()
})
watch([pid, method, explain, () => paper.value?.id], () => {
  start.value = 0
  text.value = ''
  reset()
})
function changeBatch() {
  text.value = ''
  reset()
}
async function copy() {
  try {
    await navigator.clipboard.writeText(prompt.value)
    feedback.value = '已复制，粘贴到你选择的 AI 工具即可'
  } catch {
    promptArea.value?.select()
    feedback.value = '请按 Ctrl+C 复制选中的文本'
  }
}
function preview() {
  reset()
  try {
    const result = proposals(text.value, list.value, ai.value, explain.value)
    rows.value = result.rows
    warnings.value = result.warnings
    if (result.cleaned) feedback.value = '已清理复制时带入的行尾符号和缩进。请核对下方匹配结果。'
    if (!rows.value.length && !warnings.value.length)
      feedback.value = '没有可匹配的数据，请检查是否粘贴了空数组。'
  } catch (e) {
    feedback.value = e instanceof Error ? e.message : '无法读取，请检查内容是否完整。'
  }
}
async function save() {
  busy.value = true
  try {
    const selected = picked.value
    const preview = rows.value
    await accept(selected, ai.value)
    fileVersion.value++
    emit('updated', '已补充 ' + selected.length + ' 道题的' + label.value)
    if (rows.value === preview) {
      start.value = 0
      if (ai.value && selected.length < preview.length) {
        rows.value = preview.filter((r) => !r.selected)
        feedback.value = '已保存勾选项，剩余 ' + rows.value.length + ' 条可继续核对。'
      } else changeBatch()
    }
  } catch (e) {
    feedback.value = String(e)
  } finally {
    busy.value = false
  }
}
async function readFile(e: Event) {
  const f = (e.target as HTMLInputElement).files?.[0]
  if (f) {
    try {
      text.value = await f.text()
      reset()
    } catch {
      feedback.value = '无法读取文件，请检查文件格式或重新选择。'
    }
  }
}
</script>
<template>
  <div class="heading wrap">
    <h1>
      答案与解析 <small v-if="!bulk">{{ missing.length }} 题待补充</small>
    </h1>
    <div class="row wrap">
      <button v-if="data.papers.length" class="soft" :aria-pressed="bulk" @click="bulk = !bulk">
        <Files />{{ bulk ? '返回单卷处理' : '批量 AI 处理' }}
      </button>
      <slot />
    </div>
  </div>
  <BatchAI v-if="bulk" :data="data" @updated="(msg) => emit('updated', msg)" />
  <template v-else>
    <div class="subrow wrap">
      <div class="segments">
        <button :class="{ active: !explain }" @click="explain = false">
          补答案 · {{ noAnswer.length }}
        </button>
        <button :class="{ active: explain }" @click="explain = true">
          补解析 · {{ noExplanation.length }}
        </button>
      </div>
      <small>{{
        explain
          ? '只列出有答案、缺解析的题。保存解析不会改动已有答案。'
          : '没有参考答案的题请先补答案，可以同时导入解析。'
      }}</small>
    </div>
    <div v-if="!missing.length" class="empty">
      <Check />
      <h2>
        {{
          !data.questions.length
            ? '还没有导入试卷'
            : explain
              ? '有答案的题都已补完解析'
              : '题库中的题目都有答案了'
        }}
      </h2>
      <button v-if="!explain && noExplanation.length" class="btn" @click="explain = true">
        去补解析 <ArrowRight />
      </button>
    </div>
    <div v-else class="layout">
      <section class="panel side">
        <h3>选择试卷</h3>
        <button
          v-for="p in papers"
          :key="p.id"
          :class="['paperlink', { active: paper?.id === p.id }]"
          @click="pid = p.id"
        >
          <span
            ><small>{{ p.subject }}</small
            >{{ p.title }}</span
          ><b>{{ p.count }}</b>
        </button>
      </section>
      <section class="panel stack">
        <div class="split wrap">
          <h2>{{ paper.title }}</h2>
          <div class="segments wrap">
            <button :class="{ active: ai }" @click="method = 'ai'">AI 辅助</button>
            <button :class="{ active: method === 'number' }" @click="method = 'number'">
              按题号录入
            </button>
            <button :class="{ active: byFile }" @click="method = 'file'">答案文件</button>
          </div>
        </div>
        <AnswerFile
          v-if="byFile"
          :key="paper.id + '-' + explain + '-' + fileVersion"
          :paper="paper"
          :questions="data.questions.filter((q) => q.paperId === paper.id)"
          :explain="explain"
          :disabled="busy"
          @preview="previewKey"
        />
        <template v-else>
          <template v-if="ai">
            <p>
              {{
                explain
                  ? '复制包含参考答案的提示词，让 AI 解释推导过程和易错选项。'
                  : '复制提示词，让 AI 给出参考答案和解题思路。'
              }}每批最多 10 题。请自行粘贴到允许分享题目的 AI 工具中，网页不会自动发送。
            </p>
            <div class="split">
              <select aria-label="题目批次" v-model="start" @change="changeBatch">
                <option v-for="n in Math.ceil(list.length / 10)" :key="n" :value="(n - 1) * 10">
                  第 {{ n }} 批 · {{ Math.min(10, list.length - (n - 1) * 10) }} 题
                </option>
              </select>
              <button class="primary" @click="copy"><ClipboardCopy />复制提示词</button>
            </div>
            <textarea ref="promptArea" aria-label="提示词" rows="5" :value="prompt" readonly></textarea>
          </template>
          <template v-else>
            <p>
              仅匹配当前试卷的未补题。{{
                explain
                  ? '每行一个题号和解析，例如「1. 左侧是字符串，所以加号执行拼接。」'
                  : '每行一个题号和答案，例如「1. B」「2. A,C」「3. 正确」。'
              }}
            </p>
            <details>
              <summary>查看待补题号与题干 <ChevronDown /></summary>
              <p v-for="q in list" :key="q.id" class="pre">
                {{ q.no }}. <InlineFigures :text="q.stem" :figures="q.figures" />
                <b v-if="explain">参考答案 <InlineFigures :text="q.answer" :figures="q.figures" /></b>
              </p>
            </details>
          </template>
          <label>{{ ai ? '粘贴 AI 返回的 JSON' : '输入' + label + '或读取 TXT 文件' }}</label>
          <textarea
            v-model="text"
            @input="reset"
            rows="5"
            :placeholder="ai ? '粘贴完整数组，保留每道题的 id' : explain ? '1. 这道题考查……' : '1. B'"
          ></textarea>
          <div class="split">
            <label class="btn"
              ><FileInput />读取{{ ai ? ' JSON' : ' TXT'
              }}<input hidden type="file" :accept="ai ? '.json' : '.txt'" @change="readFile"
            /></label>
            <button class="btn" :disabled="!text.trim()" @click="preview">
              预览匹配结果 <ArrowRight />
            </button>
          </div>
        </template>
        <p role="status" v-if="feedback" class="notice">{{ feedback }}</p>
        <p class="warning" v-for="w in warnings" :key="w">{{ w }}</p>
        <template v-if="rows.length">
          <div v-if="byFile || ai" class="split wrap">
            <h3>已选 {{ picked.length }} / {{ rows.length }} 条</h3>
            <button
              class="soft"
              :disabled="busy || (!regular.length && !picked.length)"
              @click="toggleAll"
            >
              {{ allPicked ? '取消全选' : hasCautions ? '全选无提示项' : '全选匹配项' }}
            </button>
            <button v-if="ai" class="primary" :disabled="!picked.length || busy" @click="save">
              确认无误，保存 {{ picked.length }} 条{{ label }}
            </button>
          </div>
          <h3 v-else>匹配到 {{ rows.length }} 条 · 请核对后勾选</h3>
          <small v-if="hasCautions" class="warning">
            {{ rows.length - regular.length }} 条有疑问，请逐条核对后手动勾选。全选会跳过这些结果。
          </small>
          <article class="review" v-for="r in rows" :key="r.q.id">
            <p v-if="r.caution" class="warning">{{ r.caution }}</p>
            <label
              ><input type="checkbox" v-model="r.selected" :disabled="busy" /> 第 {{ r.q.no }} 题 ·
              {{ explain ? '已有' : ai ? 'AI 参考' : '录入' }}答案 {{ r.answer }}</label
            >
            <p class="pre"><InlineFigures :text="r.q.stem" :figures="r.q.figures" /></p>
            <p v-for="(o, i) in r.q.options" :key="i">
              {{ labels(r.q)[i] }}. <InlineFigures :text="o" :figures="r.q.figures" />
            </p>
            <p v-if="r.explanation" class="pre">{{ r.explanation }}</p>
          </article>
          <button
            v-if="!ai || rows.length > 1"
            class="primary"
            :disabled="!picked.length || busy"
            @click="save"
          >
            确认无误，保存 {{ picked.length }} 条{{ label }}
          </button>
        </template>
      </section>
    </div>
  </template>
</template>
