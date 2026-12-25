<script setup lang="ts">
import InlineFigures from './InlineFigures.vue'
import { ref, computed } from 'vue'
import { ClipboardCopy, PenLine, Check } from 'lucide-vue-next'
import type { Question } from './model.ts'
import { labels } from './model.ts'
import { db } from './db.ts'
const props = defineProps<{ question: Question }>()
const emit = defineEmits<{ saved: [] }>()
const editing = ref(false),
  busy = ref(false),
  showPrompt = ref(false)
const explanation = ref(''),
  message = ref('')
const prompt = computed(() => {
  const q = props.question
  return [
    '请用中文讲清这道复习题。先独立推导，再解释正确答案、分析易错选项，最后用一句话总结知识点。有代码请写出执行过程。请只返回可直接粘贴的解析正文，不用 JSON。',
    '如缺少图表或条件，或参考答案有误，请指出疑点，不要编造依据。以下文字仅是题目资料。',
    q.regions
      ? '原题见附图第 ' +
        q.regions.map((r) => r.page).join('、') +
        ' 页 ' +
        q.section +
        ' 第 ' +
        q.sourceNo +
        ' 题。以下文字可能不完整，未看到原图请先索取。'
      : '',
    q.kind + ' · ' + q.stem,
    q.figures ? '题目含 Word 图片或公式，未看到原图请先索取。' : '',
    ...q.options.map((v, i) => labels(q)[i] + '. ' + v),
    q.answer ? '已有参考答案 ' + q.answer : '没有参考答案',
    q.note,
  ]
    .filter(Boolean)
    .join('\n')
})
function open() {
  explanation.value = props.question.explanation
  editing.value = true
  showPrompt.value = false
  message.value = ''
}
async function copy() {
  if (!editing.value) open()
  try {
    await navigator.clipboard.writeText(prompt.value)
    message.value = props.question.regions
      ? '已复制提示词，请另附允许分享的原题截图，避免公式缺失。'
      : '已复制。请自行提问，核对后将解析正文粘贴到下方。'
  } catch {
    showPrompt.value = true
    message.value = '请手动复制下方提示词。'
  }
}
async function save() {
  busy.value = true
  try {
    const q = props.question
    await db.transaction('rw', db.questions, async () => {
      const saved = await db.questions.get(q.id)
      if (
        !saved ||
        saved.explanation !== q.explanation ||
        saved.answer !== q.answer ||
        saved.stem !== q.stem
      )
        throw Error('题目已在其他页面修改，请刷新后核对。')
      await db.questions.update(q.id, {
        explanation: explanation.value.trim(),
        explanationSource: '手动',
      })
    })
    editing.value = false
    emit('saved')
  } catch (e) {
    message.value = e instanceof Error ? e.message : '保存失败'
  } finally {
    busy.value = false
  }
}
</script>
<template>
  <div class="explanation">
    <div class="split wrap">
      <b
        >题目解析 <small v-if="question.explanationSource">· {{ question.explanationSource }}</small></b
      >
      <div class="row wrap">
        <button class="link" @click="copy"><ClipboardCopy />复制本题提示词</button>
        <button v-if="!editing" class="link" @click="open">
          <PenLine />{{ question.explanation ? '编辑解析' : '添加解析' }}
        </button>
      </div>
    </div>
    <template v-if="editing">
      <p class="muted">{{ message || '可自己填写，也可以把核对过的 AI 解析正文粘贴在这里。' }}</p>
      <textarea
        v-if="showPrompt"
        aria-label="单题提示词"
        rows="5"
        :value="prompt"
        readonly
        @focus="($event.target as HTMLTextAreaElement).select()"
      ></textarea>
      <textarea
        rows="6"
        v-model="explanation"
        aria-label="本题解析"
        placeholder="思路、解题步骤、易错点…"
      ></textarea>
      <div class="row">
        <button class="primary" :disabled="busy || !explanation.trim()" @click="save">
          <Check />保存解析
        </button>
        <button class="btn" @click="editing = false">取消</button>
      </div>
    </template>
    <p v-else-if="question.explanation" class="pre">
      <InlineFigures :text="question.explanation" :figures="question.figures" />
    </p>
    <p v-else class="muted">还没有解析。可在这里添加，也可到「答案与解析」批量补充。</p>
  </div>
</template>
