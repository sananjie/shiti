<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { FolderInput, Trash2, TriangleAlert } from 'lucide-vue-next'
import type { Snapshot } from './db.ts'
import type { Paper } from './model.ts'
const props = defineProps<{
  papers: Paper[]
  subjects: string[]
  busy?: boolean
  removing?: boolean
  data: Snapshot
}>()
const emit = defineEmits<{ assign: [ids: string[], subject: string]; remove: [ids: string[]] }>()
const checked = ref<string[]>([]),
  name = ref('')
const confirm = ref(false)
const chosen = computed(() => new Set(checked.value))
const rows = computed(() =>
  confirm.value ? props.papers.filter((p) => chosen.value.has(p.id)) : props.papers,
)
const counts = computed(() => {
  const total = new Map<string, number>()
  for (const q of props.data.questions) total.set(q.paperId, (total.get(q.paperId) || 0) + 1)
  return total
})
const impact = computed(() => {
  const { questions, attempts, session, paused } = props.data
  const ids = new Set(questions.filter((q) => chosen.value.has(q.paperId)).map((q) => q.id))
  const runs = (session ? [session, ...paused] : paused).filter((s) => s.ids.some((id) => ids.has(id)))
  return {
    questions: ids.size,
    attempts: attempts.filter((a) => ids.has(a.qid)).length,
    runs: runs.length,
    drafts: runs.reduce((n, s) => n + (s.drafts?.filter((d) => d.trim()).length ?? 0), 0),
  }
})
const choices = computed(() =>
  Array.from(new Set(['未分类', ...props.subjects, ...props.papers.map((p) => p.subject)])),
)
const full = computed(() => checked.value.length === props.papers.length)
watch(
  () => props.papers.map((p) => p.id).join(','),
  () => {
    checked.value = []
    confirm.value = false
  },
  { immediate: true },
)
function apply(subject: string) {
  emit('assign', [...checked.value], subject.trim())
  name.value = ''
}
</script>
<template>
  <div class="subject-batch">
    <datalist id="subjects" v-if="!removing">
      <option v-for="c in choices" :key="c" :value="c" />
    </datalist>
    <div v-if="confirm" class="delete-summary" role="alert">
      <strong><TriangleAlert :size="18" />确认删除以下 {{ checked.length }} 套试卷？</strong>
      <p>
        将删除 {{ impact.questions }} 道题及其收藏、存疑标记和
        {{ impact.attempts }} 条作答记录，以及所选试卷的存档和批注。此操作无法撤销。
      </p>
      <p v-if="impact.runs">
        会结束包含这些题目的 {{ impact.runs }} 轮练习或浏览。混合存档保留其他试卷的内容。
      </p>
    </div>
    <div v-else class="batch-tools">
      <label
        ><input
          type="checkbox"
          :checked="full"
          :disabled="busy"
          :indeterminate="!!checked.length && !full"
          @change="checked = full ? [] : papers.map((p) => p.id)"
        />
        全选 <small>{{ checked.length }} / {{ papers.length }}</small></label
      >
      <template v-if="removing">
        <small>已选 {{ impact.questions }} 题 · {{ impact.attempts }} 条作答</small>
        <button
          class="primary danger remove-step"
          :disabled="busy || !checked.length"
          @click="confirm = true"
        >
          <Trash2 />删除所选 {{ checked.length }} 套
        </button>
      </template>
      <template v-else>
        <input
          list="subjects"
          v-model="name"
          aria-label="批量指定科目"
          placeholder="选择或输入科目"
          @keydown.enter="checked.length && name.trim() && !busy && apply(name)"
        />
        <button class="primary" @click="apply(name)" :disabled="busy || !checked.length || !name.trim()">
          <FolderInput />应用到所选
        </button>
        <button class="btn" @click="apply('未分类')" :disabled="busy || !checked.length">
          暂不分类
        </button>
      </template>
    </div>
    <div class="batch-list">
      <div v-for="p in rows" :key="p.id" class="batch-row">
        <label class="batch-check">
          <input
            v-if="!confirm"
            :disabled="busy"
            type="checkbox"
            v-model="checked"
            :value="p.id"
            :aria-label="'选择 ' + p.title"
          />
          <span
            ><b>{{ p.title }}</b
            ><small>{{ p.file }}</small></span
          >
        </label>
        <small v-if="removing">{{ counts.get(p.id) || 0 }} 题</small>
        <span class="subject-tag">{{ p.subject }}</span>
      </div>
    </div>
    <div v-if="confirm" class="row wrap remove-step">
      <button class="btn" :disabled="busy" @click="confirm = false">返回选择</button>
      <button class="primary danger" :disabled="busy" @click="emit('remove', [...checked])">
        {{ busy ? '正在删除…' : '确认删除 ' + checked.length + ' 套' }}
      </button>
    </div>
  </div>
</template>
