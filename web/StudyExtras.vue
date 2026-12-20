<script setup lang="ts">
import { ref } from 'vue'
import { NotebookPen } from 'lucide-vue-next'
import type { Attempt, Question } from './model.ts'
import { db } from './db.ts'
const props = defineProps<{ q: Question; attempt?: Attempt }>()
const emit = defineEmits<{ refresh: [] }>()
const memo = ref(props.q.memo || ''),
  show = ref(false),
  status = ref('')
const ratings = ['已掌握', '部分掌握', '不会'] as const
let version = 0
async function record() {
  const n = ++version
  status.value = '保存中…'
  try {
    if (!(await db.questions.update(props.q.id, { memo: memo.value }))) throw Error()
    if (version === n) status.value = '已保存'
  } catch {
    status.value = '笔记未保存，请检查本机空间'
  }
}
async function assess(rating: Attempt['rating']) {
  if (!props.attempt) return
  try {
    if (
      !(await db.attempts.update(props.attempt.id, {
        rating: props.attempt.rating === rating ? undefined : rating,
      }))
    )
      throw Error()
    emit('refresh')
  } catch {
    status.value = '自评未保存，请重试'
  }
}
</script>
<template>
  <div class="extras">
    <div class="split wrap">
      <button class="link" :aria-expanded="show" @click="show = !show">
        <NotebookPen />{{ show ? '收起笔记' : memo ? '查看笔记' : '记笔记' }}
      </button>
      <div v-if="attempt?.result === null" class="row wrap">
        <small>自评</small>
        <button
          v-for="r in ratings"
          class="choice"
          :aria-pressed="attempt.rating === r"
          :key="r"
          @click="assess(r)"
        >
          {{ r }}
        </button>
      </div>
      <small role="status">{{ status }}</small>
    </div>
    <textarea
      v-if="show"
      v-model="memo"
      rows="4"
      aria-label="本题笔记"
      @input="record"
      @blur="emit('refresh')"
      placeholder="写下错因、推导或易忘的细节，自动保存到本题"
    ></textarea>
  </div>
</template>
<style scoped>
.extras {
  font-size: 14px;
}
textarea {
  margin-top: 10px;
}
.choice {
  padding: 6px 12px;
  border-radius: 8px;
  border: 1px solid var(--line);
  color: var(--muted);
}
.choice[aria-pressed='true'] {
  background: var(--mint);
  color: var(--green);
  border-color: var(--green);
}
</style>
