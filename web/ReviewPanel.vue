<script setup lang="ts">
import { suggestSplit } from './recognition.ts'
import QuestionStem from './QuestionStem.vue'
import { computed, ref, shallowRef, nextTick, toRaw } from 'vue'
import InlineFigures from './InlineFigures.vue'
import { Plus, Check, X, AlertCircle, ArrowLeft, CircleCheck, Files, Pencil } from 'lucide-vue-next'
import { types, subjective, type Paper, type Question, type UnreadBlock } from './model.ts'
import { currentNote, newDraft, countWarning, mismatch, type Correction } from './review.ts'

const props = defineProps<{
  paper: Paper
  questions: Question[]
  originalFile?: File
  selectedId?: string
  blockKey?: string
  preview?: boolean
  rawText?: string
  commit: (edit: Correction) => Promise<void>
  rename: (name: string) => Promise<void>
}>()
const emit = defineEmits<{ back: [] }>()
const selected = shallowRef<Question>()
const failed = shallowRef<UnreadBlock>()
const draft = ref<Question>()
const group = ref(0),
  busy = ref(false),
  message = ref(''),
  error = ref(''),
  resolved = ref(false)
const renaming = ref(false)
const name = ref('')
const nameError = ref('')
function beginName() {
  name.value = props.paper.title
  nameError.value = ''
  renaming.value = true
}
async function saveName() {
  if (!name.value.trim() || busy.value) return
  busy.value = true
  try {
    await props.rename(name.value.trim())
    renaming.value = false
  } catch (e) {
    nameError.value = e instanceof Error ? e.message : '试卷名称保存失败'
  } finally {
    busy.value = false
  }
}
const dirty = ref(false)
const originalText = ref(false)
const source = ref<HTMLElement>()
function judgeAnswer(choice: string) {
  if (!draft.value) return
  draft.value.answer = choice
  changed()
}
function changed() {
  dirty.value = true
  error.value = ''
  message.value = ''
  originalText.value = false
}
const warning = computed(() => (draft.value ? currentNote(draft.value) : ''))
const proposed = computed(() => {
  const d = draft.value
  return d?.note.includes('可能有合并选项') && !d.regions ? suggestSplit(d.stem, d.options) : undefined
})
function applySplit() {
  if (!draft.value || !proposed.value) return
  Object.assign(draft.value, proposed.value)
  changed()
}
const content = ref<HTMLElement>()
const pending = computed(() => props.paper.pending || [])
const issues = computed(() => props.questions.filter((q) => q.note))
// Keep a just-corrected item in place until the user switches filters.
const fixedHere = ref(new Set<string>())
const visible = computed(
  () =>
    [
      props.questions,
      props.questions.filter((q) => q.note || fixedHere.value.has(q.id)),
      props.questions.filter((q) => !q.answer),
      props.questions.filter((q) => !q.explanation),
    ][group.value],
)
const isChoice = computed(() => draft.value?.kind === '单选题' || draft.value?.kind === '多选题')
const filters = ['全部', '待修正', '缺答案', '缺解析']
function canLeave() {
  return (
    !busy.value &&
    (!(dirty.value || (renaming.value && name.value.trim() !== props.paper.title)) ||
      window.confirm('名称或题目尚未保存，确定要放弃修改吗？'))
  )
}
defineExpose({ canLeave })
function removeOption(i: number) {
  if (!draft.value) return
  draft.value.options.splice(i, 1)
  draft.value.answer = ''
  changed()
}
function addOption() {
  draft.value?.options.push('')
  changed()
}
function edit(q?: Question, b?: UnreadBlock) {
  if (!canLeave()) return
  message.value = ''
  error.value = ''
  dirty.value = false
  originalText.value = false
  if (source.value) source.value.scrollTop = 0
  resolved.value = false
  selected.value = q
  failed.value = b
  draft.value = q ? { ...q, options: [...q.options] } : newDraft(props.paper, props.questions, b)
  if (isChoice.value) while (draft.value.options.length < 2) draft.value.options.push('')
  if (content.value) content.value.scrollTop = 0
}
function changeKind() {
  if (!draft.value) return
  draft.value.answer = ''
  changed()
  if (isChoice.value) while (draft.value.options.length < 2) draft.value.options.push('')
}
function filterList(i: number) {
  if (!canLeave()) return
  dirty.value = false
  error.value = ''
  message.value = ''
  if (group.value !== i) fixedHere.value.clear()
  group.value = i
  if ((i === 0 || i === 1) && pending.value.length) edit(undefined, pending.value[0])
  else if (visible.value.length) edit(visible.value[0])
  else draft.value = undefined
}
const initial = props.questions.find((q) => q.id === props.selectedId)
if (initial) edit(initial)
else if (pending.value.length)
  edit(undefined, pending.value.find((b) => b.key === props.blockKey) || pending.value[0])
else edit(issues.value[0] || props.questions.find((q) => !q.answer) || props.questions[0])
async function save() {
  if (!draft.value || busy.value) return
  const d = draft.value
  busy.value = true
  error.value = ''
  message.value = ''
  try {
    await props.commit({
      question: {
        ...d,
        figures: toRaw(d.figures),
        ...(d.regions ? { regions: d.regions.map((r) => ({ ...r })) } : {}),
        options: [...d.options],
        note: resolved.value ? '' : d.note,
      },
      original: selected.value,
      block: failed.value,
    })
    await nextTick()
    const q = props.questions.find((item) => item.no === d.no)
    if (!q) throw Error('请重新打开详情查看最新数据')
    busy.value = false
    dirty.value = false
    if (q.reviewed) fixedHere.value.add(q.id)
    edit(q)
    message.value = props.preview
      ? '修改完成，已更新预览。返回导入预览后，确认导入即可保存到题库。'
      : '修改完成，已保存到本地题库。'
  } catch (e) {
    error.value = e instanceof Error ? e.message : '保存失败，请重试'
  } finally {
    busy.value = false
  }
}
</script>
<template>
  <div class="review-panel stack">
    <button class="link review-back" @click="(!preview || canLeave()) && emit('back')">
      <ArrowLeft />{{ preview ? '返回导入预览' : selectedId ? '返回阅读' : '返回题库' }}
    </button>
    <div>
      <div v-if="!renaming" class="row review-title">
        <h2>{{ paper.title }} · 试题详情</h2>
        <button class="link" @click="beginName" :disabled="busy" aria-label="修改试卷名称">
          <Pencil :size="15" />改名
        </button>
      </div>
      <form
        v-else
        class="row wrap rename"
        @submit.prevent="saveName"
        @keydown.esc.prevent.stop="renaming = false"
      >
        <input aria-label="试卷名称" v-model="name" required maxlength="180" :disabled="busy" />
        <button class="primary" :disabled="busy || !name.trim()">保存名称</button>
        <button class="btn" type="button" :disabled="busy" @click="renaming = false">取消</button>
      </form>
      <p v-if="renaming && nameError" class="warning" role="alert">{{ nameError }}</p>
      <p class="muted">
        {{ paper.subject }} / {{ paper.file }}　{{ questions.length }} 题已识别 ·
        {{ pending.length }} 题未识别 · {{ issues.length }} 题需核对
      </p>
      <p v-if="mismatch(paper, questions)" class="warning">
        {{ countWarning(paper, questions) }}
      </p>
    </div>
    <div class="split wrap">
      <div class="segments">
        <button
          v-for="(g, i) in filters"
          :key="i"
          :class="{ active: group === i }"
          @click="filterList(i)"
        >
          {{ g }}
        </button>
      </div>
      <button class="btn" @click="edit()"><Plus />补录一道题</button>
    </div>
    <div class="review-layout" :class="{ 'no-questions': !draft }">
      <div v-if="!draft" class="no-matches" role="status">
        <CircleCheck :size="38" />
        <h3>暂无此类题目</h3>
        <p>
          {{
            [
              '',
              '这份试卷没有待修正的题目。',
              '这份试卷的题目都有参考答案。',
              '这份试卷的题目都有解析。',
            ][group]
          }}
        </p>
        <button class="btn" @click="filterList(0)">查看全部题目</button>
      </div>
      <template v-else>
        <div class="review-index">
          <template v-if="group < 2">
            <button
              v-for="b in pending"
              :key="b.key"
              class="paperlink"
              :class="{ active: failed?.key === b.key }"
              @click="edit(undefined, b)"
            >
              <span>第 {{ b.no }} 题<small class="warning">未识别</small></span>
            </button>
          </template>
          <button
            v-for="q in visible"
            :key="q.id"
            class="paperlink"
            :class="{ active: selected?.id === q.id }"
            @click="edit(q)"
          >
            <span
              >第 {{ q.no }} 题<small :class="{ warning: q.note, corrected: q.reviewed && !q.note }">{{
                q.note
                  ? '需核对'
                  : q.reviewed
                    ? '已订正'
                    : !q.answer
                      ? '缺答案'
                      : !q.explanation
                        ? '缺解析'
                        : '完整'
              }}</small></span
            >
          </button>
        </div>
        <div ref="content" class="review-fields">
          <template v-if="draft">
            <div class="raw-source" ref="source">
              <div class="split wrap source-heading">
                <b>{{ originalText ? '提取原文' : '实时预览' }}</b>
                <button v-if="draft.raw || rawText" class="link" @click="originalText = !originalText">
                  <Files />{{ originalText ? '看预览' : '看原文' }}
                </button>
              </div>
              <pre v-if="originalText">{{ draft.raw || rawText }}</pre>
              <div v-else class="live-preview">
                <small
                  >第 {{ draft.no }} 题 · {{ draft.kind }}
                  {{ draft.points ? ' · ' + draft.points + ' 分' : '' }}</small
                >
                <QuestionStem v-if="draft.regions" :q="draft" :file="originalFile" />
                <p v-else class="pre">
                  <InlineFigures :text="draft.stem || '请填写题干'" :figures="draft.figures" />
                </p>
                <template v-if="isChoice && !draft.regions">
                  <div v-for="(o, i) in draft.options" :key="i" class="preview-option">
                    <b>{{ String.fromCharCode(65 + i) }}</b><span class="pre"
                      ><InlineFigures :text="o || '未填写'" :figures="draft.figures"
                    /></span>
                  </div>
                </template>
                <p class="preview-key">
                  参考答案　<b
                    ><InlineFigures :text="draft.answer || '待补充'" :figures="draft.figures"
                  /></b>
                </p>
                <p class="pre" v-if="draft.explanation">
                  <InlineFigures :text="draft.explanation" :figures="draft.figures" />
                </p>
              </div>
            </div>
            <form class="stack" @input="changed" @submit.prevent="save">
              <div class="row wrap">
                <label
                  >题号
                  <input
                    aria-label="题号"
                    type="number"
                    min="1"
                    v-model.number="draft.no"
                    :disabled="!!selected"
                    required
                /></label>
                <label
                  >题型
                  <select v-model="draft.kind" @change="changeKind">
                    <option v-for="kind in types" :key="kind">{{ kind }}</option>
                  </select></label
                >
              </div>
              <p v-if="failed || warning" class="warning">
                <AlertCircle :size="16" /> {{ failed?.reason || warning }}
              </p>
              <button v-if="proposed" type="button" class="soft" @click="applySplit">
                按字母拆为 {{ proposed.options.length }} 个选项
              </button>
              <label class="field"
                >{{ draft.regions ? '检索文字（题面以原图为准）' : '题干'
                }}<textarea
                  v-model="draft.stem"
                  aria-label="题干"
                  rows="4"
                  placeholder="请根据原文补全题目"
                  required
                ></textarea>
              </label>
              <div v-if="isChoice">
                <div v-for="(_, i) in draft.options" :key="i" class="row option-edit">
                  <b>{{ String.fromCharCode(65 + i) }}</b>
                  <textarea
                    rows="2"
                    :aria-label="'选项 ' + String.fromCharCode(65 + i)"
                    v-model="draft.options[i]"
                    required
                  ></textarea>
                  <button
                    class="icon-btn"
                    type="button"
                    title="移除选项"
                    :disabled="draft.options.length <= 2"
                    @click="removeOption(i)"
                  >
                    <X />
                  </button>
                </div>
                <button
                  class="link"
                  type="button"
                  :disabled="draft.options.length >= 8"
                  @click="addOption"
                >
                  <Plus />添加选项
                </button>
              </div>
              <div v-if="draft.kind === '判断题'" class="field">
                <span>参考答案（可留空）</span>
                <div class="segments" role="group" aria-label="判断题参考答案">
                  <button
                    v-for="choice in ['正确', '错误', '']"
                    :key="choice"
                    type="button"
                    :class="{ active: draft.answer === choice }"
                    :aria-pressed="draft.answer === choice"
                    @click="judgeAnswer(choice)"
                  >
                    {{ choice || '留空' }}
                  </button>
                </div>
              </div>
              <label v-else class="field"
                >参考答案（可留空）
                <textarea
                  v-if="subjective(draft.kind)"
                  rows="4"
                  maxlength="2000"
                  aria-label="参考答案"
                  v-model="draft.answer"
                  placeholder="填写参考解答，供自我核对"
                ></textarea>
                <input
                  v-else
                  aria-label="参考答案"
                  v-model="draft.answer"
                  :placeholder="isChoice ? '例如 B 或 A,C' : '填空内容'"
              /></label>
              <label class="field"
                >题目解析（选填）<textarea
                  v-model="draft.explanation"
                  aria-label="题目解析"
                  rows="4"
                  placeholder="填写思路、推导或易错点"
                ></textarea>
              </label>
              <label v-if="warning"
                ><input type="checkbox" v-model="resolved" /> 我已核对，保存后清除剩余提示</label
              >
              <small v-if="selected && !preview"
                >修改后请复核选项顺序与答案。原考和已提交的记录保持不变。</small
              >
            </form>
          </template>
        </div>
      </template>
    </div>
    <div class="split review-footer" :class="{ success: message }">
      <small :class="{ warning: error }" role="status">{{
        error || message || (dirty ? '有修改未保存' : '')
      }}</small>
      <button v-if="!draft || (message && !dirty)" class="btn" @click="emit('back')">
        <ArrowLeft />{{ preview ? '返回导入预览' : selectedId ? '返回阅读' : '返回题库' }}
      </button>
      <button v-else class="primary" :disabled="busy" @click="save">
        <Check />{{ preview ? '更新预览' : '保存题目' }}
      </button>
    </div>
  </div>
</template>
