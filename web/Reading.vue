<script setup lang="ts">
import InlineFigures from './InlineFigures.vue'
import TraceView from './TraceView.vue'
import ScratchPad from './ScratchPad.vue'
import { preference, prefer } from './preferences.ts'
import { annotated, drawn, layers, traceMap, type Trace } from './study.ts'
import { useWriting } from './writing.ts'
import StudyExtras from './StudyExtras.vue'
import QuestionStem from './QuestionStem.vue'
import MistakeAction from './MistakeAction.vue'
import { autoCollect, switchCollection } from './mistakes.ts'
import { computed, ref, onMounted, onBeforeUnmount, nextTick, watch } from 'vue'
import {
  ArrowLeft,
  Eye,
  EyeOff,
  ChevronDown,
  ChevronUp,
  Star,
  Flag,
  Search,
  Check,
  BookOpen,
} from 'lucide-vue-next'
import OriginalReader from './OriginalReader.vue'
import { asFile } from './materials.ts'
import { shallowRef } from 'vue'
import type { Question, Paper } from './model.ts'
import { labels, written } from './model.ts'
import { db, type Snapshot } from './db.ts'
import ExplanationEditor from './ExplanationEditor.vue'
const props = defineProps<{ data: Snapshot; history: boolean }>()
const emit = defineEmits<{
  copy: []
  records: []
  exit: []
  toggle: []
  refresh: [msg?: string]
  position: [at: number]
  finish: []
  retry: [qs: Question[]]
  edit: [paper: Paper, id: string]
}>()
const comparing = ref<HTMLDialogElement>()
const original = shallowRef<File>()
const startPage = ref(1)
async function compare(q: Question) {
  if (!q.originalId) return
  try {
    const [material, content] = await Promise.all([
      db.materials.get(q.originalId),
      db.contents.get(q.originalId),
    ])
    if (!material || !content) throw Error()
    original.value = asFile(material, content.bytes)
    startPage.value = q.regions?.[0].page || 1
    comparing.value?.showModal()
  } catch {
    error.value = '无法显示这道题的原件。'
  }
}
const s = computed(() => props.data.session!)
const review = !!s.value.submitted
const query = ref(''),
  group = ref('全部'),
  error = ref('')
const active = ref(s.value.index)
const reveal = ref(new Set(review ? s.value.ids : []))
const { notes, write, errors, savingInk, retry } = useWriting(s.value, props.data.traces)
const editing = ref('')
const key =
  'reading.' +
  [...new Set(props.data.questions.filter((q) => s.value.ids.includes(q.id)).map((q) => q.paperId))]
    .sort()
    .join('.')
const choices = computed(() => {
  const ids = new Set(s.value.ids)
  return props.data.studies.filter((a) => a.id !== s.value.run && a.ids.some((id) => ids.has(id)))
})
const existing = (id: string) => (id === s.value.run || choices.value.some((a) => a.id === id) ? id : '')
const firstId = ref(review ? s.value.run : existing(s.value.initialArchive || preference(key)))
const secondId = ref(review || s.value.initialArchive ? '' : existing(preference(key + '.other')))
const pair = computed(() => !!firstId.value && !!secondId.value && firstId.value !== secondId.value)
const show = ref<string[]>(
  preference(key + '.layers', [...layers, '对错'].join(','))
    .split(',')
    .filter(Boolean),
)
const flags = [...layers, '对错']
const settings = ref(false)
const explanation = ref(review || preference(key + '.explanation', '1') === '1')
const refAnswer = ref(review || preference(key + '.answer', '1') === '1')
const own = computed(() => firstId.value === s.value.run)
const left = computed(() => (own.value ? notes.value : traceMap(props.data.traces, firstId.value)))
const right = computed(() => traceMap(props.data.traces, secondId.value))
const caption = (id: string) =>
  id === s.value.run ? '本次阅读' : choices.value.find((a) => a.id === id)?.title || '原卷'
function rememberView() {
  if (review) return
  prefer(key, firstId.value)
  prefer(key + '.other', pair.value ? secondId.value : '')
  prefer(key + '.layers', show.value.join(','))
  prefer(key + '.answer', refAnswer.value ? '1' : '0')
  prefer(key + '.explanation', explanation.value ? '1' : '0')
}
watch([firstId, secondId, show, refAnswer, explanation], rememberView, { deep: true, immediate: true })
watch(choices, () => {
  if (!existing(firstId.value)) firstId.value = ''
  if (!existing(secondId.value)) secondId.value = ''
})
watch(group, (filter) => {
  if (!firstId.value && ['有手写', '有批注', '有草稿'].includes(filter)) {
    const matching = new Set(
      props.data.traces
        .filter((t) => matches(t, filter) && s.value.ids.includes(t.qid))
        .map((t) => t.run),
    )
    firstId.value = choices.value.find((a) => matching.has(a.id))?.id || ''
  }
})
watch(firstId, (id) => {
  if (!id || id === secondId.value) secondId.value = ''
  if (!id) group.value = '全部'
  editing.value = ''
})
function compareRuns() {
  editing.value = ''
  if (pair.value) {
    secondId.value = ''
    return
  }
  firstId.value ||= choices.value[0]?.id || ''
  secondId.value = choices.value.find((a) => a.id !== firstId.value)?.id || ''
}
function editWriting(id: string) {
  if (editing.value === id) {
    editing.value = ''
    return
  }
  if (!own.value) {
    reset()
    secondId.value = ''
    firstId.value = s.value.run
    nextTick(() => {
      editing.value = id
      const pos = s.value.ids.indexOf(id)
      if (pos >= 0) jump(pos)
    })
  } else editing.value = id
}
function matches(t: Trace | undefined, mode: string) {
  if (mode === '有批注') return annotated(t)
  if (mode === '有手写') return drawn(t)
  if (mode === '有草稿') return !!(t?.text?.trim() || t?.ink?.length)
  if (mode === '已作答') return !!t?.given?.trim()
  return false
}
const items = computed(() => {
  const qs = new Map(props.data.questions.map((q) => [q.id, q]))
  const papers = new Map(props.data.papers.map((p) => [p.id, p]))
  const attempts = new Map(props.data.attempts.map((a) => [a.id, a]))
  return s.value.ids.map((id, i) => {
    const q = qs.get(id)!
    const a = attempts.get(s.value.run + ':' + i)
    const paper = papers.get(q.paperId)!
    return {
      i,
      q,
      a,
      paper,
      verdict: !a ? '未答' : a.result === null ? '待核对' : a.result ? '答对' : '答错',
    }
  })
})
const lastResult = computed(() => new Map(props.data.attempts.map((a) => [a.qid, a.result])))
const groups = ['答对', '答错', '待核对', '未答']
const count = (name: string) => items.value.filter((v) => v.verdict === name).length
const accuracy = computed(() => {
  const right = count('答对'),
    graded = right + count('答错')
  return graded ? Math.round((right * 100) / graded) + '%' : '—'
})
const wrong = computed(() => items.value.filter((v) => v.verdict === '答错').map((v) => v.q))
const filtered = computed(() =>
  items.value.filter(({ q, verdict }) => {
    const match =
      group.value === '全部' ||
      (review && group.value === verdict) ||
      matches(left.value.get(q.id), group.value) ||
      (pair.value && matches(right.value.get(q.id), group.value)) ||
      (group.value === '有批注' && !!q.memo) ||
      (!review &&
        group.value === '答错' &&
        (left.value.get(q.id)?.result === false ||
          (pair.value && right.value.get(q.id)?.result === false))) ||
      (group.value === '存疑' && q.unsure) ||
      (group.value === '收藏' && q.favorite)
    return (
      editing.value === q.id ||
      (match &&
        [
          q.stem,
          q.memo,
          q.explanation,
          left.value.get(q.id)?.note,
          left.value.get(q.id)?.text,
          right.value.get(q.id)?.note,
          right.value.get(q.id)?.text,
          ...q.options,
        ]
          .join(' ')
          .toLowerCase()
          .includes(query.value.trim().toLowerCase()))
    )
  }),
)
const expanded = computed(() => filtered.value.every((v) => reveal.value.has(v.q.id)))
function toggleAll() {
  const hide = expanded.value
  for (const { q } of filtered.value) hide ? reveal.value.delete(q.id) : reveal.value.add(q.id)
}
function toggle(q: Question) {
  if (reveal.value.has(q.id)) reveal.value.delete(q.id)
  else reveal.value.add(q.id)
}
async function mark(q: Question, field: 'unsure' | 'favorite') {
  try {
    await db.questions.update(
      q.id,
      field === 'unsure' ? { unsure: !q.unsure } : { favorite: !q.favorite },
    )
    emit('refresh')
  } catch {
    error.value = '标记未保存，请检查浏览器存储空间。'
  }
}
const list = ref<HTMLElement>()
function position(i: number) {
  if (i === active.value) return
  active.value = i
  emit('position', i)
}
function jump(i: number) {
  position(i)
  list.value?.querySelector('[data-pos="' + i + '"]')?.scrollIntoView?.({ block: 'start' })
}
function reset() {
  query.value = ''
  group.value = '全部'
}
watch(filtered, (rows) => {
  if (rows.length && !rows.some((v) => v.i === active.value)) position(rows[0].i)
})
let timer = 0
function onScroll() {
  clearTimeout(timer)
  timer = window.setTimeout(() => {
    if (!list.value || window.scrollY < 10) return
    const sections = list.value.querySelectorAll<HTMLElement>('[data-pos]')
    const current = [...sections].find((n) => n.getBoundingClientRect().bottom > 175)
    if (current) position(Number(current.dataset.pos))
  }, 150)
}
onMounted(async () => {
  if (!review && active.value) await nextTick(() => jump(active.value))
  window.addEventListener('scroll', onScroll, { passive: true })
})
onBeforeUnmount(() => {
  clearTimeout(timer)
  window.removeEventListener('scroll', onScroll)
})
</script>
<template>
  <div class="practice-head split wrap">
    <button class="link" :disabled="!!errors.size || !!savingInk" @click="emit('exit')">
      <ArrowLeft />返回题库
    </button>
    <span class="muted">{{ review ? '交卷回顾' : '整卷浏览' }} · {{ s.name }}</span>
    <button class="btn" :disabled="!!errors.size || !!savingInk" @click="emit('finish')">
      <Check />{{ review ? '完成练习' : '完成浏览' }}
    </button>
  </div>
  <section v-if="review" class="panel stack exam-result">
    <div class="split wrap">
      <h2>本轮结果</h2>
      <div class="row wrap" v-if="wrong.length">
        <button class="link" @click="switchCollection">
          {{ autoCollect ? '答错自动收录 · 改为手动' : '手动收录 · 改为自动' }}
        </button>
        <button class="btn" @click="group = group === '答错' ? '全部' : '答错'">
          {{ group === '答错' ? '查看全部' : '只看错题' }}
        </button>
        <button class="soft" @click="emit('retry', wrong)">重练错题</button>
      </div>
    </div>
    <div class="report">
      <div>
        <b>{{ accuracy }}</b>正确率
      </div>
      <div v-for="name in groups" :key="name">
        <b>{{ count(name) }}</b>{{ name }}
      </div>
    </div>
    <small>正确率仅统计已作答且有参考答案的题目。下方可按结果筛选，逐题查看解析。</small>
  </section>
  <div class="archive-tools stack" v-if="!review">
    <div class="row wrap">
      <select v-model="firstId" aria-label="学习存档">
        <option value="">干净原卷</option>
        <option :value="s.run">本次阅读批注</option>
        <option v-for="a in choices" :key="a.id" :value="a.id">
          {{ a.title }}{{ a.origin === '导入' ? ' · 导入' : '' }}
        </option>
      </select>
      <template v-if="pair">
        <span>与</span
        ><select v-model="secondId" aria-label="右侧存档">
          <option v-for="a in choices.filter((v) => v.id !== firstId)" :key="a.id" :value="a.id">
            {{ a.title }}
          </option>
        </select>
      </template>
      <button class="link" v-if="choices.length >= 2 || (own && choices.length)" @click="compareRuns">
        {{ pair ? '退出对照' : '左右对照' }}
      </button>
      <button class="link" @click="settings = !settings" :aria-expanded="settings">显示内容</button>
      <button class="link" :disabled="!!errors.size || !!savingInk" @click="emit('records')">
        管理与导入存档
      </button>
      <button
        v-if="notes.size"
        class="link"
        :disabled="!!savingInk || !!errors.size"
        @click="emit('copy')"
      >
        另存快照
      </button>
    </div>
    <div v-if="settings" class="row wrap settings">
      <label class="row" v-for="flag in flags" :key="flag"
        ><input type="checkbox" :value="flag" v-model="show" />{{ flag }}</label
      >
      <label class="row"><input type="checkbox" v-model="refAnswer" />展开时显示参考答案</label>
      <label class="row"><input type="checkbox" v-model="explanation" />展开时显示解析</label>
    </div>
    <small v-if="errors.size" class="warning"
      >批注未保存<button class="link" @click="retry">重试保存</button></small
    >
    <small v-else-if="own">{{
      savingInk ? '正在保存…' : '批注随本次阅读独立存档，不会改动历史记录。'
    }}</small>
  </div>
  <div class="read-tools">
    <div class="split wrap">
      <label class="search"
        ><Search /><input
          type="search"
          v-model="query"
          aria-label="卷内搜索"
          placeholder="搜索题干、选项、解析或笔记"
      /></label>
      <div class="row wrap">
        <select aria-label="筛选题目" v-model="group">
          <option
            v-for="v in [
              '全部',
              ...(review ? groups : firstId ? ['答错', '已作答'] : []),
              '有批注',
              '有手写',
              '有草稿',
              '收藏',
              '存疑',
            ]"
            :key="v"
          >
            {{ v }}
          </option>
        </select>
        <select
          aria-label="跳转题号"
          :value="active"
          :disabled="!filtered.length"
          @change="jump(Number(($event.target as HTMLSelectElement).value))"
        >
          <option v-for="v in filtered" :key="v.i" :value="v.i">第 {{ v.i + 1 }} 题</option>
        </select>
        <button
          v-if="refAnswer || explanation"
          class="soft"
          :disabled="!filtered.length"
          @click="toggleAll"
        >
          {{ expanded && filtered.length ? '全部收起' : '全部展开' }}
        </button>
      </div>
    </div>
    <div class="split meta">
      <small
        ><BookOpen :size="15" /> {{ filtered.length }} 题 ·
        {{ review ? '已交卷，作答已锁定' : '浏览不计入作答次数' }}</small
      >
      <button class="link" @click="emit('toggle')">
        <Eye v-if="history" /><EyeOff v-else />{{ history ? '隐藏原考' : '显示原考' }}
      </button>
    </div>
  </div>
  <p v-if="error" role="alert" class="warning">{{ error }}</p>
  <section class="panel reading-list" ref="list">
    <article v-for="{ i, q, a, paper, verdict } in filtered" :key="q.id" :data-pos="i" class="stack">
      <div class="split wrap">
        <div class="row wrap">
          <span class="chip">{{ i + 1 }} · {{ q.kind }}</span>
          <small>{{ paper.subject }} / {{ paper.title }} · 第 {{ q.no }} 题</small>
        </div>
        <div class="row">
          <button
            :class="['link', { on: q.favorite }]"
            :aria-pressed="q.favorite"
            @click="mark(q, 'favorite')"
          >
            <Star />收藏
          </button>
          <button
            :class="['link', { on: q.unsure }]"
            :aria-pressed="q.unsure"
            @click="mark(q, 'unsure')"
          >
            <Flag />存疑
          </button>
        </div>
      </div>
      <small v-if="history"
        >原考 · {{ q.history }}{{ q.score === undefined ? '' : ' · ' + q.score + ' 分' }}</small
      >
      <small class="warning" v-if="q.note">{{ q.note }}</small>
      <div class="row wrap" v-if="q.regions || q.note">
        <button v-if="q.regions" class="link" @click="compare(q)">对照原页</button>
        <button class="link" @click="emit('edit', paper, q.id)">修正本题</button>
      </div>
      <QuestionStem
        v-if="!pair || !q.regions"
        :q="q"
        :editable="!review && editing === q.id"
        :overlays="show.includes('题面笔迹') || editing === q.id ? left.get(q.id)?.overlays : undefined"
        :margins="show.includes('题面笔迹') || editing === q.id ? left.get(q.id)?.margins : undefined"
        @expand="(margins) => write(q.id, { margins })"
        @draw="(v) => write(q.id, { overlays: v })"
      />
      <div
        class="read-options"
        v-if="!written(q.kind) && (!q.regions || q.options.some((o) => !o.startsWith('原卷选项 ')))"
      >
        <div
          v-for="(label, j) in labels(q)"
          :key="label"
          class="read-line"
          :class="{
            key: refAnswer && reveal.has(q.id) && q.answer.split(',').includes(label),
            miss:
              refAnswer &&
              reveal.has(q.id) &&
              a?.result === false &&
              a.given.split(',').includes(label) &&
              !q.answer.split(',').includes(label),
          }"
        >
          <b v-if="q.kind !== '判断题'">{{ label }}</b>
          <span class="pre"><InlineFigures :text="q.options[j] || label" :figures="q.figures" /></span>
          <Check
            :size="16"
            v-if="refAnswer && reveal.has(q.id) && q.answer.split(',').includes(label)"
          />
          <small v-if="a?.given.split(',').includes(label)">你的选择</small>
        </div>
      </div>
      <div class="side-by-side" v-if="pair">
        <TraceView
          v-for="id in [firstId, secondId]"
          :key="id"
          pair
          :title="caption(id)"
          :q="q"
          :trace="(id === firstId ? left : right).get(q.id)"
          :show="show"
        />
      </div>
      <TraceView
        v-else-if="firstId && editing !== q.id"
        :q="q"
        :trace="left.get(q.id)"
        :show="review ? layers.slice(1) : show"
      />
      <ScratchPad
        v-if="editing === q.id"
        :key="q.id"
        :trace="notes.get(q.id)"
        @write="(v) => write(q.id, v)"
      />
      <div class="split wrap">
        <button v-if="!review && !pair" class="link" @click="editWriting(q.id)">
          {{ editing === q.id ? '收起批注' : firstId && !own ? '另写本轮批注' : '写批注' }}
        </button>
        <button
          v-if="refAnswer || explanation"
          class="link reveal"
          :aria-expanded="reveal.has(q.id)"
          @click="toggle(q)"
        >
          {{ reveal.has(q.id) ? '收起答案' : refAnswer ? '查看答案' : '查看解析'
          }}<ChevronUp v-if="reveal.has(q.id)" /><ChevronDown v-else />
        </button>
        <span v-if="review" class="written-answer" :class="{ warning: verdict === '答错' }"
          >{{ verdict }}{{ a ? ' · 你的答案 ' + a.given : '' }}</span
        >
      </div>
      <MistakeAction
        v-if="review ? a && a.result !== true : q.inMistakes || lastResult.get(q.id) === false"
        :q="q"
        :included="q.inMistakes ?? lastResult.get(q.id) === false"
        @refresh="emit('refresh', $event)"
      />
      <div v-if="reveal.has(q.id) && (refAnswer || explanation)" class="result">
        <p v-if="refAnswer && q.answer" class="written-answer">
          参考答案 <b><InlineFigures :text="q.answer" :figures="q.figures" /></b> ·
          {{ q.source === '已核对' ? 'AI 生成，已人工核对' : q.source }}
        </p>
        <p v-else-if="refAnswer">暂无参考答案，可在「答案与解析」补充。</p>
        <small v-if="a && a.key !== q.answer"
          >交卷时的参考答案为 {{ a.key || '待补充' }}，本轮保留原判分。</small
        >
        <ExplanationEditor v-if="explanation" :question="q" @saved="emit('refresh', '已保存解析')" />
      </div>

      <StudyExtras :q="q" :attempt="a" @refresh="emit('refresh')" />
    </article>
    <div v-if="!filtered.length" class="empty">
      <h2>没有匹配的题目</h2>
      <button class="btn" @click="reset">查看全部题目</button>
    </div>
  </section>
  <div class="split wrap read-end">
    <button class="btn" v-if="filtered.length" @click="jump(filtered[0].i)">回到首题</button>
    <button class="primary" :disabled="!!errors.size || !!savingInk" @click="emit('finish')">
      {{ review ? '完成练习' : '完成浏览' }}
    </button>
  </div>
  <dialog ref="comparing" class="roomy" @close="original = undefined" @click.self="comparing?.close()">
    <div class="modal">
      <OriginalReader
        v-if="original"
        :files="[original]"
        :start-page="startPage"
        @back="comparing?.close()"
      />
    </div>
  </dialog>
</template>
<style scoped>
.archive-tools {
  gap: 8px;
  padding-bottom: 4px;
}
.archive-tools select {
  font-size: 14px;
  max-width: min(300px, 100%);
  padding: 8px;
}
.settings {
  background: var(--mint);
  border-radius: 9px;
  padding: 10px 14px;
  font-size: 13px;
}
.side-by-side {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 16px;
}
.side-by-side > div {
  border: 1px solid var(--line);
  padding: 14px;
  border-radius: 10px;
}
@media (max-width: 630px) {
  .side-by-side {
    grid-template-columns: 1fr;
  }
}

.exam-result {
  margin-bottom: 15px;
}
.read-tools {
  position: sticky;
  top: 0;
  z-index: 2;
  padding: 10px 0;
  background: var(--paper-bg, #f6f8f6);
}
.read-tools select {
  padding: 8px 10px;
  font-size: 14px;
}
.meta {
  margin-top: 9px;
}
.reading-list {
  padding: 0 clamp(16px, 4vw, 44px);
}
.reading-list article {
  scroll-margin-top: 112px;
  gap: 13px;
  padding: 26px 0;
}
.reading-list article + article {
  border-top: 1px solid var(--line);
}
.read-options {
  display: grid;
  gap: 7px;
}
.read-line {
  display: flex;
  align-items: baseline;
  gap: 14px;
  color: var(--ink);
}
.read-line b {
  min-width: 18px;
  color: var(--muted);
}
.read-line.key,
.read-line.key b,
.reveal {
  color: var(--green);
  font-weight: 650;
}
.read-line.miss,
.read-line.miss b {
  color: var(--bad-ink);
}
.read-line small {
  white-space: nowrap;
  font-weight: 500;
  color: inherit;
}
.read-end {
  margin: 18px 0;
}
@media (max-width: 670px) {
  .read-tools .row {
    width: 100%;
    justify-content: space-between;
  }
  .reading-list article {
    scroll-margin-top: 172px;
  }
  .read-tools select {
    padding: 8px;
  }
  .read-tools .soft {
    padding-inline: 10px;
  }
}
</style>
