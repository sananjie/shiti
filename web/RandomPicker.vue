<script setup lang="ts">
import { ref, computed } from 'vue'
import { Shuffle, ChevronDown } from 'lucide-vue-next'
import type { Question, Paper } from './model.ts'
const props = defineProps<{
  papers: { paper: Paper; questions: Question[] }[]
  initial: string[]
  scope: string
}>()
const emit = defineEmits<{ start: [items: Question[], name: string] }>()
const ids = ref([...props.initial])
const count = ref(10)
const groups = computed(() =>
  [...new Set(props.papers.map((r) => r.paper.subject))].map((name) => {
    const rows = props.papers.filter((r) => r.paper.subject === name)
    const keys = rows.map((r) => r.paper.id)
    return { name, rows, keys, picked: keys.filter((k) => ids.value.includes(k)).length }
  }),
)
const expanded = ref<string[]>(groups.value.length === 1 ? [groups.value[0].name] : [])
const chosen = computed(() => props.papers.filter((p) => ids.value.includes(p.paper.id)))
const pool = computed(() => chosen.value.flatMap((p) => p.questions))
const size = computed(() =>
  Number.isInteger(count.value) && count.value >= 1 ? Math.min(count.value, pool.value.length) : 0,
)
function toggle(keys: string[], on: boolean) {
  ids.value = on ? [...new Set([...ids.value, ...keys])] : ids.value.filter((i) => !keys.includes(i))
}
function expand(name: string) {
  expanded.value = expanded.value.includes(name)
    ? expanded.value.filter((s) => s !== name)
    : [...expanded.value, name]
}
function start() {
  if (!size.value) return
  const qs = [...pool.value]
  for (let i = 0; i < size.value; i++) {
    const j = i + Math.floor(Math.random() * (qs.length - i))
    ;[qs[i], qs[j]] = [qs[j], qs[i]]
  }
  const names = groups.value.filter((g) => g.picked).map((g) => g.name)
  const source =
    chosen.value.length === 1
      ? names[0] + ' · ' + chosen.value[0].paper.title
      : names.length > 2
        ? names[0] + ' 等 ' + names.length + ' 科'
        : names.join('、')
  emit('start', qs.slice(0, size.value), source + ' · ' + props.scope + '随机练习')
}
</script>
<template>
  <h2>随机练习</h2>
  <p class="muted">
    可跨科勾选，展开科目选择章节或试卷。{{ scope ? '本轮仅从「' + scope + '」中抽题。' : '' }}
  </p>
  <div class="split wrap">
    <strong>已选 {{ chosen.length }} 套 · 共 {{ pool.length }} 题</strong>
    <div class="row">
      <button class="link" @click="ids = papers.map((p) => p.paper.id)">全选</button
      ><button class="link" @click="ids = []">清空</button>
    </div>
  </div>
  <div class="random-subjects">
    <section v-for="g in groups" :key="g.name">
      <div class="row subject-pick">
        <label
          ><input
            type="checkbox"
            :checked="g.picked === g.keys.length"
            :indeterminate="g.picked > 0 && g.picked < g.keys.length"
            @change="toggle(g.keys, ($event.target as HTMLInputElement).checked)"
          />
          {{ g.name }}</label
        >
        <button
          class="link"
          :aria-expanded="expanded.includes(g.name)"
          :aria-label="'选择' + g.name + '试卷'"
          @click="expand(g.name)"
        >
          {{ g.picked }} / {{ g.keys.length }} 套 <ChevronDown />
        </button>
      </div>
      <div v-if="expanded.includes(g.name)" class="scope-papers">
        <label v-for="{ paper, questions } in g.rows" :key="paper.id">
          <input type="checkbox" :value="paper.id" v-model="ids" /> <span>{{ paper.title }}</span><small
            >{{ questions.length }} 题</small
          >
        </label>
      </div>
    </section>
  </div>
  <slot />
  <div class="split wrap">
    <label
      >抽取题数
      <input aria-label="抽取题数" type="number" v-model.number="count" min="1" :max="pool.length || 1"
    /></label>
    <button class="primary" :disabled="!size" @click="start">
      <Shuffle />开始随机练习 · {{ size }} 题
    </button>
  </div>
  <small v-if="!pool.length">请至少勾选一套试卷。</small>
  <small v-else-if="!size" class="warning">请填写正整数。</small>
  <small v-else
    >{{
      count > size ? '可选题目不足，将使用全部 ' + size + ' 题。' : ''
    }}从所选试卷合并抽取，同一题不会重复出现。</small
  >
</template>
<style scoped>
.random-subjects {
  max-height: 44dvh;
  overflow: auto;
  border: 1px solid var(--line);
  border-radius: var(--radius);
  background: var(--surface);
}
section + section {
  border-top: 1px solid var(--line);
}
.subject-pick {
  justify-content: space-between;
  background: var(--surface-subtle);
  padding: 13px 16px;
  font-weight: 600;
}
.subject-pick label,
.scope-papers label {
  display: flex;
  align-items: center;
  gap: 7px;
  cursor: pointer;
  overflow-wrap: anywhere;
}
input[type='checkbox'] {
  flex-shrink: 0;
}
button[aria-expanded='true'] svg {
  transform: rotate(180deg);
}
.scope-papers label {
  padding: 10px 18px 10px 38px;
}
.scope-papers label:hover {
  background: var(--mint);
}
.scope-papers small {
  margin-left: auto;
  white-space: nowrap;
}
input[type='number'] {
  width: 90px;
}
</style>
