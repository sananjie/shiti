<script setup lang="ts">
import InlineFigures from './InlineFigures.vue'
import ScratchPad from './ScratchPad.vue'
import { useWriting } from './writing.ts'
import { preference, prefer } from './preferences.ts'
import { demo } from './workspace.ts'
import StudyExtras from './StudyExtras.vue'
import QuestionStem from './QuestionStem.vue'
import MistakeAction from './MistakeAction.vue'
import { computed, ref, watch, onBeforeUnmount, onMounted } from 'vue'
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Star,
  Flag,
  Eye,
  EyeOff,
  Check,
  History,
  RotateCcw,
  TriangleAlert,
  ListChecks,
} from 'lucide-vue-next'
import { db, attemptId, submit, saveDraft, submitSheet, leaveExam, type Snapshot } from './db.ts'
import { labels, written, subjective, type Session, type Question } from './model.ts'
import ExplanationEditor from './ExplanationEditor.vue'
const props = defineProps<{ data: Snapshot; history: boolean }>()
const emit = defineEmits<{
  saved: [session: Session]
  copy: []
  exit: []
  refresh: [msg?: string]
  toggle: []
  move: [session: Session]
  finish: []
  restart: [qs: Question[], name: string, category?: Session['category']]
}>()
const s = computed(() => props.data.session!)
const map = computed(() => new Map(props.data.questions.map((q) => [q.id, q])))
const questions = computed(() => s.value.ids.map((id) => map.value.get(id)!))
const q = computed(() => questions.value[s.value.index])
const paper = computed(() => props.data.papers.find((p) => p.id === q.value.paperId)!)
const sheet = computed(() => s.value.immersive === true)
const drafts = ref([...(s.value.drafts || s.value.selections || [])])
const answered = computed(() => drafts.value.filter((d) => d.trim()).length)
const flagged = computed(() => questions.value.filter((v) => v.unsure).length)
const saving = ref(0)
const failed = ref(false)
const confirm = ref<HTMLDialogElement>()
const leaving = ref<HTMLDialogElement>()
const leaveError = ref('')
let afterLeave: () => void
function requestLeave(proceed: () => void) {
  if (busy.value || expired.value) return
  afterLeave = proceed
  leaveError.value = ''
  leaving.value?.showModal()
}
function tourAction(action: 'choose' | 'submit' | 'mark' | 'illustrate') {
  if (!demo || sheet.value || busy.value) return
  if (action === 'choose' && !given.value) pick(q.value.answer)
  if (action === 'submit' && given.value && !opened.value) void send()
  if (action === 'mark' && !q.value.favorite && !q.value.unsure) void mark('unsure')
  // This ellipse belongs only to the sample velocity plot. Never replace a user's strokes.
  if (action === 'illustrate' && q.value.no === 4 && !notes.value.get(q.value.id)?.overlays) {
    const points = Array.from({ length: 49 }, (_, i) => {
      const a = (i * Math.PI) / 24
      return [0.474 + 0.09 * Math.cos(a), 0.786 + 0.147 * Math.sin(a)]
    }).flat()
    write(q.value.id, { overlays: [[{ tool: 'pen', color: '#c63433', size: 2.5, points }]] })
  }
}
defineExpose({ requestLeave, tourAction })
async function leave(pause: boolean) {
  if (busy.value || saving.value || savingInk.value || errors.value.size || failed.value) return
  busy.value = true
  try {
    await leaveExam(s.value, pause)
    window.clearInterval(timer)
    leaving.value?.close()
    afterLeave()
  } catch (e) {
    leaveError.value = String(e)
    tick()
    busy.value = false
  }
}
const { notes, write, savingInk, errors, retry } = useWriting(s.value, props.data.traces)
const layouts = ['左右分栏', '上下布局', '专注模式']
const layout = ref(preference('workspaceLayout', layouts[0]))
const padOpen = ref(false)
const splitAt = ref(Number(preference('splitAt', '51')) || 51)
const wide = ref<HTMLElement>()
watch(layout, (v) => {
  prefer('workspaceLayout', v)
  padOpen.value = false
})
function resize(e: PointerEvent) {
  if (!wide.value || !(e.target as HTMLElement).hasPointerCapture(e.pointerId)) return
  const box = wide.value.getBoundingClientRect()
  splitAt.value = Math.max(35, Math.min(65, Math.round((100 * (e.clientX - box.left)) / box.width)))
  prefer('splitAt', String(splitAt.value))
}
const clock = ref(Date.now())
const remaining = computed(() =>
  s.value.deadline ? Math.max(0, Math.ceil((s.value.deadline - clock.value) / 1000)) : 0,
)
const expired = computed(() => !!s.value.deadline && remaining.value === 0)
let timer: number | undefined
function tick() {
  clock.value = Date.now()
}
onMounted(() => {
  if (!s.value.deadline) return
  timer = window.setInterval(tick, 500)
  document.addEventListener('visibilitychange', tick)
})
onBeforeUnmount(() => {
  window.clearInterval(timer)
  document.removeEventListener('visibilitychange', tick)
})
async function persist() {
  const session = s.value
  const value = given.value
  drafts.value[session.index] = value
  saving.value++
  try {
    const saved = await saveDraft(session, value)
    if (saved.index === s.value.index) emit('saved', saved)
    failed.value = false
    error.value = ''
  } catch {
    failed.value = true
    error.value = '草稿未保存，请检查存储空间后重试。'
  } finally {
    saving.value--
  }
}
function enterFill(event: Event) {
  tick()
  if (expired.value) return
  fill.value = (event.target as HTMLInputElement).value
  void persist()
}
async function handIn() {
  if (busy.value || saving.value || failed.value) return
  busy.value = true
  try {
    await submitSheet(s.value, [...drafts.value])
    window.scrollTo(0, 0)
    emit('refresh')
  } catch (e) {
    error.value = e instanceof Error ? e.message : '交卷失败，请重试'
  } finally {
    confirm.value?.close()
    busy.value = false
  }
}
const rounds = computed(
  () =>
    new Map(props.data.attempts.filter((a) => a.id.startsWith(s.value.run + ':')).map((a) => [a.id, a])),
)
const row = computed(() => (sheet.value ? undefined : rounds.value.get(attemptId(s.value))))
const past = computed(() => props.data.attempts.filter((a) => a.qid === q.value.id).reverse())
const choose = ref<string[]>([]),
  fill = ref(''),
  busy = ref(false),
  error = ref(''),
  summary = ref(false)
let attempted = false
watch(
  [expired, saving, failed, busy],
  () => {
    if (!expired.value || saving.value || failed.value || busy.value || attempted) return
    attempted = true
    leaving.value?.close()
    void handIn()
  },
  { immediate: true },
)
const opened = computed(() => !!row.value)
const given = computed(() => (written(q.value.kind) ? fill.value : choose.value.join(',')))
const count = (result: boolean | null) =>
  [...rounds.value.values()].filter((a) => a.result === result).length
const wrong = computed(() => questions.value.filter((_, i) => at(i)?.result === false))
const at = (i: number) => rounds.value.get(s.value.run + ':' + i)
watch(
  () => attemptId(s.value),
  () => {
    const saved = drafts.value[s.value.index] || ''
    choose.value = saved && !written(q.value.kind) ? saved.split(',') : []
    fill.value = written(q.value.kind) ? saved : ''
    error.value = ''
    summary.value = false

    window.scrollTo(0, 0)
  },
  { immediate: true },
)
function pick(key: string) {
  tick()
  if (expired.value || row.value || busy.value) return
  if (q.value.kind === '多选题') {
    choose.value = choose.value.includes(key)
      ? choose.value.filter((v) => v !== key)
      : [...choose.value, key].sort()
  } else choose.value = sheet.value && choose.value.includes(key) ? [] : [key]
  void persist()
}
function step(i: number) {
  if (errors.value.size || failed.value || busy.value || saving.value) return
  if (i === s.value.ids.length) {
    if (sheet.value) confirm.value?.showModal()
    else {
      summary.value = true
      window.scrollTo(0, 0)
    }
  } else if (i >= 0 && i !== s.value.index) emit('move', { ...s.value, index: i })
}
async function send() {
  if (sheet.value || busy.value) return
  busy.value = true
  try {
    await submit(s.value, given.value)
    emit('refresh')
  } catch (e) {
    error.value = String(e)
  } finally {
    busy.value = false
  }
}
async function mark(key: 'favorite' | 'unsure') {
  try {
    await db.questions.update(
      q.value.id,
      key === 'favorite' ? { favorite: !q.value.favorite } : { unsure: !q.value.unsure },
    )
    emit('refresh')
  } catch {
    error.value = '标记失败，请检查本地存储'
  }
}
function state(key: string) {
  const selected = row.value ? row.value.given.split(',').includes(key) : choose.value.includes(key)
  const correct = opened.value && q.value.answer.split(',').includes(key)
  return { selected, correct, bad: selected && row.value?.result === false && !correct }
}
</script>
<template>
  <div class="split practice-head">
    <button
      class="link"
      :disabled="saving > 0 || !!savingInk || failed || busy || !!errors.size"
      @click="emit('exit')"
    >
      <ArrowLeft />返回题库
    </button>
    <span class="muted">{{ sheet ? '沉浸刷题' : '即时反馈' }} · {{ s.name }}</span>
    <strong v-if="s.deadline" :class="{ warning: remaining <= 60 }" role="timer">{{
      expired
        ? '时间到，自动交卷'
        : '剩余 ' + Math.floor(remaining / 60) + ':' + String(remaining % 60).padStart(2, '0')
    }}</strong>
    <small v-if="sheet" role="status">{{
      failed || errors.size ? '草稿未保存' : saving || savingInk ? '正在保存…' : '草稿已自动保存'
    }}</small>
    <button v-else class="btn" @click="emit('toggle')">
      <Eye v-if="history" /><EyeOff v-else />{{ history ? '隐藏原考' : '显示原考' }}
    </button>
  </div>
  <div class="split wrap writing-controls">
    <div class="segments">
      <button v-for="l in layouts" :key="l" :class="{ active: layout === l }" @click="layout = l">
        {{ l }}
      </button>
    </div>
    <div class="row wrap">
      <small v-if="errors.size" role="alert" class="warning">批注未保存</small
      ><button v-if="errors.size" class="btn" @click="retry">重试保存</button>
      <small v-else-if="!sheet" role="status">{{
        savingInk || saving ? '保存中…' : '有作答或批注时自动存档'
      }}</small>
      <button
        class="btn"
        :disabled="!!saving || !!savingInk || !!errors.size || failed || busy"
        @click="emit('copy')"
      >
        另存快照
      </button>
      <button v-if="layout === layouts[2] && !summary" class="soft" @click="padOpen = !padOpen">
        {{ padOpen ? '收起草稿纸' : '展开草稿纸' }}
      </button>
    </div>
  </div>
  <section v-if="summary" class="panel summary stack">
    <ListChecks :size="42" />
    <h1>本轮练习小结</h1>
    <p>已提交 {{ rounds.size }} / {{ s.ids.length }} 题 · 仅统计本次提交时可判分的题</p>
    <div class="report">
      <div>
        <b>{{ count(true) }}</b>答对
      </div>
      <div>
        <b>{{ count(false) }}</b>答错
      </div>
      <div>
        <b>{{ count(null) }}</b>待核对
      </div>
      <div>
        <b>{{ s.ids.length - rounds.size }}</b>未提交
      </div>
    </div>
    <div class="row wrap">
      <button @click="summary = false" class="btn">返回检查</button>
      <button @click="emit('restart', questions, s.name, s.category)" class="btn">
        <RotateCcw />再练一遍
      </button>
      <button v-if="wrong.length" @click="emit('restart', wrong, '本轮错题', '专项')" class="btn">
        重练错题
      </button>
      <button class="primary" :disabled="!!savingInk || !!errors.size" @click="emit('finish')">
        完成练习
      </button>
    </div>
  </section>
  <div
    ref="wide"
    class="layout study"
    v-else
    :class="{
      halves: layout === layouts[0],
      stacked: layout === layouts[1],
      focus: layout === layouts[2],
    }"
    :style="{ '--split': splitAt + '%' }"
  >
    <article class="panel stack">
      <div class="split wrap">
        <div class="row">
          <span class="chip">{{ q.kind }}</span><span class="muted"
            >第 {{ q.no }} 题 {{ q.points ? '· ' + q.points + ' 分' : '' }}</span
          >
        </div>
        <div class="row guide-marks">
          <button
            :class="['link', { on: q.favorite }]"
            :aria-pressed="q.favorite"
            @click="mark('favorite')"
          >
            <Star :fill="q.favorite ? 'currentColor' : 'none'" />收藏
          </button>
          <button :class="['link', { on: q.unsure }]" :aria-pressed="q.unsure" @click="mark('unsure')">
            <Flag />存疑
          </button>
        </div>
      </div>
      <small class="muted">{{ paper.subject }} / {{ paper.title }}</small>
      <div v-if="!sheet && history" class="notice">
        原考 · {{ q.history }} {{ q.score === undefined ? '' : ' · ' + q.score + ' 分' }}
      </div>
      <p v-if="q.note" class="warning"><TriangleAlert /> {{ q.note }}</p>
      <QuestionStem
        :key="q.id"
        :q="q"
        :editable="!expired"
        :overlays="notes.get(q.id)?.overlays"
        :margins="notes.get(q.id)?.margins"
        @expand="(margins) => write(q.id, { margins })"
        @draw="(v) => write(q.id, { overlays: v })"
      />
      <div
        v-if="!written(q.kind)"
        class="options"
        :class="{
          'image-choices':
            q.regions && q.options.length && q.options.every((o) => o.startsWith('原卷选项 ')),
          'short-choices': q.regions && q.options.length === 4 && q.options.every((o) => o.length <= 5),
        }"
      >
        <button
          v-for="(label, i) in labels(q)"
          :key="label"
          class="option"
          :class="state(label)"
          @click="pick(label)"
          :disabled="!!row || busy || expired"
          :aria-pressed="state(label).selected"
        >
          <b v-if="q.kind !== '判断题'">{{ label }}</b>
          <span class="pre"
            ><InlineFigures
              :text="q.regions && q.options[i]?.startsWith('原卷选项 ') ? '' : q.options[i] || label"
              :figures="q.figures"
          /></span>
          <Check v-if="state(label).correct" />
        </button>
      </div>
      <template v-else-if="subjective(q.kind)">
        <textarea
          aria-label="填写解答"
          rows="7"
          maxlength="2000"
          :value="row?.given ?? fill"
          :disabled="!!row || busy || expired"
          @input="enterFill"
          placeholder="写下思路和解答过程"
        ></textarea>
        <small>主观题只记录作答，提交后可对照参考答案，不计入自动判分。</small>
      </template>
      <input
        v-else
        aria-label="填写答案"
        maxlength="2000"
        :value="row?.given ?? fill"
        :disabled="!!row || busy || expired"
        @input="enterFill"
        placeholder="填写答案，按原文匹配"
        @keydown.enter="!sheet && !busy && !row && given.trim() && send()"
      />
      <div v-if="opened" class="result" :class="{ bad: row?.result === false }">
        <h3 v-if="row" class="written-answer">
          {{
            subjective(q.kind)
              ? '已记录，请自行核对'
              : row.result === null
                ? '已记录，暂时无法判分'
                : row.result
                  ? '回答正确'
                  : '回答错误'
          }}
          · 你的答案 {{ row.given }}
        </h3>
        <MistakeAction
          v-if="row && row.result !== true"
          :q="q"
          :included="q.inMistakes ?? past[0]?.result === false"
          settings
          @refresh="emit('refresh', $event)"
        />
        <p v-if="q.answer" class="written-answer">
          参考答案 <b><InlineFigures :text="q.answer" :figures="q.figures" /></b> ·
          {{ q.source === '已核对' ? 'AI 生成，已人工核对' : q.source }}
        </p>
        <p v-else>这道题缺少标准答案，可前往「答案与解析」。</p>
        <ExplanationEditor :key="q.id" :question="q" @saved="emit('refresh', '已保存解析')" />
      </div>

      <StudyExtras
        v-if="!sheet"
        :key="'notes-' + q.id"
        :q="q"
        :attempt="row"
        @refresh="emit('refresh')"
      />
      <div v-if="error" class="row warning" role="alert">
        {{ error }}<button class="btn" v-if="failed" @click="persist">重试保存</button>
      </div>
      <div class="split wrap">
        <button
          class="btn"
          :disabled="!s.index || busy || failed || saving > 0"
          @click="step(s.index - 1)"
        >
          <ChevronLeft />上一题
        </button>
        <div class="row wrap">
          <button
            v-if="!row && !sheet"
            data-tour-submit
            class="primary"
            :disabled="!given.trim() || busy"
            @click="send"
          >
            {{ subjective(q.kind) ? '提交解答' : q.answer ? '提交答案' : '记录作答' }}
          </button>
          <button
            :class="row || sheet ? 'primary' : 'btn'"
            :disabled="busy || failed || saving > 0"
            @click="step(s.index + 1)"
          >
            {{
              s.index === s.ids.length - 1
                ? sheet
                  ? '提交答题卡'
                  : '查看小结'
                : !row && !sheet
                  ? '跳过'
                  : '下一题'
            }}<ChevronRight />
          </button>
        </div>
      </div>
      <details v-if="!sheet && past.length" :key="q.id">
        <summary><History /> 本机作答记录（{{ past.length }} 次）</summary>
        <div class="fileline split" v-for="a in past" :key="a.id">
          <small>{{ new Date(a.time).toLocaleString() }}</small><b
            >{{ a.given }} · {{ a.result === null ? '待核对' : a.result ? '正确' : '错误' }}</b
          >
        </div>
      </details>
    </article>
    <div
      class="divider"
      role="separator"
      aria-label="拖动调整分栏"
      v-if="layout === layouts[0]"
      @pointerdown="($event.target as HTMLElement).setPointerCapture($event.pointerId)"
      @pointermove="resize"
    ></div>
    <aside v-show="layout !== layouts[2] || padOpen" class="panel pad-box">
      <button v-if="layout === layouts[2]" class="link dismiss-pad" @click="padOpen = false">
        收起草稿纸
      </button>
      <ScratchPad :key="q.id" v-if="!expired" :trace="notes.get(q.id)" @write="(p) => write(q.id, p)" />
    </aside>
    <aside class="panel stack cardaside">
      <div class="split">
        <h3>答题卡</h3>
        <span>{{ s.index + 1 }} / {{ s.ids.length }}</span>
      </div>
      <div class="numbers">
        <button
          v-for="(id, i) in s.ids"
          :key="id"
          :class="{
            current: i === s.index,
            filled: sheet && !!drafts[i]?.trim(),
            flagged: sheet && questions[i].unsure,
            done: !sheet && at(i)?.result === true,
            miss: !sheet && at(i)?.result === false,
            pending: !sheet && at(i)?.result === null,
          }"
          :aria-label="
            '第 ' +
            (i + 1) +
            ' 题' +
            (sheet
              ? (drafts[i]?.trim() ? '，已答' : '，未答') + (questions[i].unsure ? '，存疑' : '')
              : '')
          "
          :disabled="busy || failed || saving > 0"
          @click="step(i)"
        >
          {{ i + 1 }}
        </button>
      </div>
      <template v-if="sheet">
        <small>已答 {{ answered }} · 未答 {{ s.ids.length - answered }} · 存疑 {{ flagged }}</small>
        <div class="split wrap">
          <button
            class="link"
            :disabled="busy || failed || saving > 0"
            v-if="answered < s.ids.length"
            @click="step(drafts.findIndex((v) => !v.trim()))"
          >
            首道未答题
          </button>
          <button class="primary" :disabled="busy || saving > 0 || failed" @click="step(s.ids.length)">
            交卷
          </button>
        </div>
      </template>
      <p v-else class="muted">
        答对 {{ count(true) }} · 答错 {{ count(false) }} · 待核对 {{ count(null) }}
      </p>
      <button v-if="!sheet" class="btn" @click="step(s.ids.length)">本轮小结</button>
    </aside>
  </div>
  <dialog v-if="sheet" ref="leaving" @cancel="busy && $event.preventDefault()">
    <div class="modal stack">
      <h2>要离开考场吗？</h2>
      <small
        >已答 {{ answered }} / {{ s.ids.length }} 题<span v-if="s.deadline">
          · 选择前仍在计时</span
        ></small
      >
      <p>
        <strong>暂停考试</strong>　保留答题卡和当前位置，{{
          s.deadline ? '停止计时，' : ''
        }}可从「练习记录」继续。
      </p>
      <p><strong>退出考场</strong>　结束本轮，不交卷、不计分。已保存的作答和批注可回看，无法续答。</p>
      <p role="alert" v-if="leaveError || failed || errors.size" class="warning">
        {{ leaveError || '草稿或批注未保存，请返回重试。' }}
      </p>
      <div class="split wrap">
        <button class="link" :disabled="busy" @click="leaving?.close()">继续答题</button>
        <div class="row wrap">
          <button
            class="btn warning"
            :disabled="busy || !!saving || !!savingInk || failed || !!errors.size"
            @click="leave(false)"
          >
            退出考场
          </button>
          <button
            class="primary"
            :disabled="busy || !!saving || !!savingInk || failed || !!errors.size"
            @click="leave(true)"
          >
            暂停考试
          </button>
        </div>
      </div>
    </div>
  </dialog>
  <dialog v-if="sheet" ref="confirm" @cancel="busy && $event.preventDefault()">
    <div class="modal stack">
      <h2>确认提交答题卡？</h2>
      <p>
        本轮共 {{ s.ids.length }} 题，已答 {{ answered }} 题，未答
        {{ s.ids.length - answered }} 题，标记存疑 {{ flagged }} 题。
      </p>
      <p class="muted">交卷后无法更改本轮作答。未答题和缺少答案的题目不计入正确率。</p>
      <div class="row">
        <button class="btn" :disabled="busy" @click="confirm?.close()">返回检查</button>
        <button class="primary" :disabled="busy || saving > 0 || failed" @click="handIn">
          {{ busy ? '正在交卷…' : '确认交卷' }}
        </button>
      </div>
    </div>
  </dialog>
</template>
<style scoped>
.image-choices {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.image-choices .option {
  flex: 1 0 64px;
  min-height: 46px;
  justify-content: center;
  padding: 10px;
  gap: 3px;
}
.image-choices .option span:empty {
  display: none;
}
.short-choices {
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 110px), 1fr));
  gap: 8px;
}
.short-choices .option {
  padding: 9px 7px;
  gap: 6px;
}
.writing-controls {
  margin: 0 0 15px;
  gap: 8px;
}
.writing-controls .segments button {
  font-size: 13px;
  padding: 7px 10px;
}
.layout.study {
  grid-template-columns: minmax(0, 1fr);
  gap: 14px;
}
.layout.study .cardaside {
  position: static;
  grid-column: 1/-1;
  padding: 16px;
}
.study .numbers {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.study .numbers button {
  width: 38px;
  height: 38px;
  flex: none;
}
.study .pad-box {
  min-width: 0;
  padding: 18px;
}
.divider {
  display: none;
}
.focus {
  max-width: 880px;
  margin: auto;
}
.focus .pad-box {
  position: fixed;
  z-index: 8;
  right: 12px;
  bottom: 12px;
  width: min(540px, calc(100vw - 24px));
  max-height: 90dvh;
  overflow: auto;
  box-shadow: 0 7px 32px #132c251c;
}
.dismiss-pad {
  margin: 0 auto 10px;
}
.pad-box:has(.notepad.full) {
  position: static;
  overflow: visible;
}
.study.stacked .pad-box {
  width: min(100%, 880px);
  justify-self: center;
}
@media (min-width: 850px) {
  .layout.study.halves {
    grid-template-columns: minmax(0, calc(var(--split) - 8px)) 16px minmax(0, 1fr);
    gap: 14px 0;
  }
  .halves article {
    min-width: 0;
  }
  .halves .pad-box {
    position: sticky;
    top: 12px;
  }
  .divider {
    display: grid;
    cursor: col-resize;
    touch-action: none;
    align-self: stretch;
    place-items: center;
  }
  .divider:before {
    content: '';
    height: 44px;
    width: 4px;
    border-radius: 4px;
    background: var(--line);
  }
  .divider:hover:before {
    background: var(--green);
  }
}
[role='timer'] {
  font-variant-numeric: tabular-nums;
}

.numbers .filled {
  background: var(--mint);
  color: var(--green);
  box-shadow: inset 0 0 0 1px var(--line-strong);
}
.numbers .flagged {
  position: relative;
}
.flagged:after {
  content: '';
  position: absolute;
  width: 7px;
  height: 7px;
  border-radius: 50%;
  right: 3px;
  top: 3px;
  background: var(--warn-ink);
}
.cardaside {
  position: sticky;
  top: 15px;
}
@media (max-width: 900px) {
  .cardaside {
    position: static;
  }
}
</style>
