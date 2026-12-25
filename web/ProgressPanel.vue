<script setup lang="ts">
import ReviewPrompts from './ReviewPrompts.vue'
import { computed, ref } from 'vue'
import { RotateCcw, ArrowRight } from 'lucide-vue-next'
import type { Snapshot } from './db.ts'
import type { Question } from './model.ts'
const props = defineProps<{ data: Snapshot }>()
defineEmits<{ practice: [qs: Question[], name: string] }>()
const subject = ref('')
const subjects = computed(() => [...new Set(props.data.papers.map((p) => p.subject))])
const days = Array.from({ length: 7 }, (_, i) => {
  const date = new Date()
  date.setHours(0, 0, 0, 0)
  date.setDate(date.getDate() - 6 + i)
  return { label: i === 6 ? '今天' : date.getMonth() + 1 + '/' + date.getDate(), time: date.getTime() }
})
const stats = computed(() => {
  const papers = props.data.papers.filter((p) => !subject.value || p.subject === subject.value)
  const ids = new Set(papers.map((p) => p.id))
  const qs = props.data.questions.filter((q) => ids.has(q.paperId))
  const keys = new Set(qs.map((q) => q.id))
  const attempts = props.data.attempts.filter((a) => keys.has(a.qid))
  const latest = new Map(attempts.map((a) => [a.qid, a]))
  // First review the next day. Only count successes after the previous review was due.
  const schedule = new Map<string, { due: number; level: number }>()
  const intervals = [1, 3, 7, 14, 30]
  for (const a of attempts) {
    if (a.result === null && !a.rating) continue
    const prev = schedule.get(a.qid)
    const mastered = a.result === true || a.rating === '已掌握'
    if (!prev && mastered) continue
    if (mastered && prev && prev.due > a.time) continue
    const level = mastered ? Math.min((prev?.level ?? 0) + 1, intervals.length - 1) : 0
    const next = new Date(a.time)
    next.setHours(0, 0, 0, 0)
    next.setDate(next.getDate() + intervals[level])
    schedule.set(a.qid, { due: next.getTime(), level })
  }
  const due = qs
    .filter((q) => (schedule.get(q.id)?.due ?? Infinity) <= Date.now())
    .sort((a, b) => schedule.get(a.id)!.due - schedule.get(b.id)!.due)
  const daily = days.map((day, i) => ({
    ...day,
    count: attempts.filter((a) => a.time >= day.time && a.time < (days[i + 1]?.time ?? Infinity)).length,
  }))
  const graded = attempts.filter((a) => a.result !== null)
  const accuracy = graded.length
    ? Math.round((100 * graded.filter((a) => a.result).length) / graded.length) + '%'
    : '—'
  const wrong = qs.filter((q) => latest.get(q.id)?.result === false)
  const untried = qs.filter((q) => !latest.has(q.id))
  const breakdown = papers
    .map((p) => {
      const all = qs.filter((q) => q.paperId === p.id)
      const missed = wrong.filter((q) => q.paperId === p.id)
      return { p, missed, count: all.length, done: all.filter((q) => latest.has(q.id)).length }
    })
    .sort((a, b) => b.missed.length - a.missed.length || a.done / a.count - b.done / b.count)
  return {
    breakdown,
    due,
    qs,
    latest,
    papers,
    wrong,
    untried,
    total: qs.length,
    done: latest.size,
    accuracy,
    daily,
    max: Math.max(1, ...daily.map((d) => d.count)),
  }
})
</script>
<template>
  <h2>复习概览</h2>
  <div class="split wrap">
    <select v-model="subject" aria-label="统计科目">
      <option value="">全部科目</option>
      <option v-for="s in subjects" :key="s">{{ s }}</option>
    </select>
    <small>统计本机已提交的作答，正确率仅计算可判分的记录。</small>
  </div>
  <div class="report">
    <div>
      <b>{{ stats.daily[6].count }}</b>今日作答
    </div>
    <div>
      <b>{{ stats.done }} / {{ stats.total }}</b
      >已练题目
    </div>
    <div>
      <b>{{ stats.accuracy }}</b>累计正确率
    </div>
    <div>
      <b>{{ stats.wrong.length }}</b>最近答错
    </div>
  </div>
  <div class="split wrap">
    <h3>近七天作答次数</h3>
    <div class="row wrap">
      <button
        v-if="stats.untried.length"
        class="btn"
        @click="$emit('practice', stats.untried, (subject || '全部科目') + ' · 未练题目')"
      >
        只练未做题 <ArrowRight />
      </button>
      <button
        v-if="stats.wrong.length"
        class="soft"
        @click="$emit('practice', stats.wrong, (subject || '全部科目') + ' · 错题重练')"
      >
        <RotateCcw />重练错题
      </button>
    </div>
  </div>
  <div class="week">
    <div v-for="d in stats.daily" :key="d.time">
      <b>{{ d.count }}</b><span :style="{ height: (d.count / stats.max) * 70 + 'px' }"></span
      ><small>{{ d.label }}</small>
    </div>
  </div>
  <div class="split wrap">
    <div>
      <h3>到期复习 · {{ stats.due.length }} 题</h3>
      <small>答错或自评未掌握，次日复习。到期答对后间隔 3、7、14、30 天。</small>
    </div>
    <button
      class="primary"
      v-if="stats.due.length"
      @click="$emit('practice', stats.due, (subject || '全部科目') + ' · 到期复习')"
    >
      开始复习 <ArrowRight />
    </button>
  </div>
  <ReviewPrompts :key="subject" :papers="stats.papers" :questions="stats.qs" :latest="stats.latest" />
  <h3>试卷进度</h3>
  <div class="scroll-list">
    <div v-for="{ p, count, done, missed } in stats.breakdown" :key="p.id" class="fileline split wrap">
      <div>
        <small>{{ p.subject }}</small>
        <div>{{ p.title }}</div>
      </div>
      <div class="row">
        <small>已练 {{ done }} / {{ count }}</small>
        <button
          v-if="missed.length"
          class="soft"
          @click="$emit('practice', missed, p.title + ' · 错题')"
        >
          重练 {{ missed.length }} 道错题
        </button>
      </div>
    </div>
  </div>
</template>
<style scoped>
.week {
  display: grid;
  grid-template-columns: repeat(7, 1fr);
  gap: 6px;
  align-items: end;
}
.week > div {
  display: grid;
  justify-items: center;
  gap: 4px;
  font-variant-numeric: tabular-nums;
  color: var(--green);
}
.week span {
  width: min(70%, 38px);
  background: color-mix(in srgb, var(--green) 58%, var(--surface));
  border-radius: var(--radius-sm) var(--radius-sm) 0 0;
}
.week > div:last-child span {
  background: var(--green);
}
@media (max-width: 580px) {
  .report {
    display: grid;
    grid-template-columns: 1fr 1fr;
  }
  .week small {
    font-size: 11px;
  }
}
</style>
