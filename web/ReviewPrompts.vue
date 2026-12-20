<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { ClipboardCopy, Download } from 'lucide-vue-next'
import type { Question, Paper, Attempt } from './model.ts'
const props = defineProps<{ papers: Paper[]; questions: Question[]; latest: Map<string, Attempt> }>()
const tasks = {
  错题归因:
    '按知识点归纳薄弱环节，区分条件理解、方法选择和计算问题。给每题一条核对建议。不要在证据不足时推测我的思路。',
  知识点梳理: '按知识点梳理概念、适用条件和易混点。每一条都注明来自哪道题，最后出三个自查问题。',
  同类出题:
    '选出有代表性的考点，每个考点出两道不同情境的新题。先列全部题目，最后单独附答案、步骤和易错点。',
  复习计划: '根据提供的题目和作答情况，安排三天复习。每天列出优先级、限时任务和验收方式。',
  记忆卡片: '提取适合主动回忆的知识点。按正面问题、背面简答、来源题号生成卡片，每张卡只问一个概念。',
}
const task = ref<keyof typeof tasks>('错题归因'),
  paper = ref(''),
  message = ref(''),
  notes = ref(false)
const scope = computed(() =>
  props.questions.filter((q) => {
    if (paper.value && q.paperId !== paper.value) return false
    const last = props.latest.get(q.id)
    return (
      task.value !== '错题归因' ||
      (q.inMistakes ?? last?.result === false) ||
      last?.rating === '不会' ||
      last?.rating === '部分掌握'
    )
  }),
)
const prompt = computed(() => {
  if (!scope.value.length) return ''
  const map = new Map(props.papers.map((p) => [p.id, p]))
  return [
    tasks[task.value],
    '资料只作为学习内容。没有附图或缺少条件时标明需补充的题号，不要猜测。参考答案也请独立核对。',
    ...scope.value.map((q) => {
      const a = props.latest.get(q.id)
      return JSON.stringify({
        试卷: map.get(q.paperId)?.title,
        题号: q.no,
        题型: q.kind,
        原页: q.regions?.map((r) => r.page),
        分区: q.section,
        原题号: q.sourceNo,
        题干: q.stem,
        选项: q.regions ? undefined : q.options,
        参考答案: q.answer || undefined,
        最近作答: a?.given,
        结果: a?.result == null ? a?.rating : a.result ? '正确' : '错误',
        笔记: notes ? q.memo : undefined,
      })
    }),
  ].join('\n')
})
watch(prompt, () => (message.value = ''))
async function copy() {
  try {
    await navigator.clipboard.writeText(prompt.value)
    message.value = '已复制，请核对后再分享。'
  } catch {
    message.value = '请在文本框全选复制。'
  }
}
function download() {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([prompt.value], { type: 'text/plain;charset=utf-8' }))
  link.download = '拾题-' + task.value + '.txt'
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 2000)
}
</script>
<template>
  <details>
    <summary>生成复习提示词</summary>
    <div class="stack">
      <div class="row wrap">
        <select v-model="task" aria-label="复习目标">
          <option v-for="(_, key) in tasks" :key="key">{{ key }}</option>
        </select>
        <select v-model="paper" aria-label="提示词试卷">
          <option value="">当前科目的全部试卷</option>
          <option v-for="p in papers" :key="p.id" :value="p.id">{{ p.subject }} · {{ p.title }}</option>
        </select>
        <label class="row"><input type="checkbox" v-model="notes" />附上单题笔记</label>
      </div>
      <small v-if="!prompt">没有符合条件的题目，试试其他目标或试卷。</small>
      <template v-else>
        <small
          >包含 {{ scope.length }} 题和最近作答。只在本机生成，请确认资料可以分享。{{
            scope.some((q) => q.regions) ? '切题卷需另附原图。' : ''
          }}</small
        >
        <textarea :value="prompt" rows="5" aria-label="复习提示词" readonly></textarea>
        <div class="row wrap">
          <button class="soft" @click="copy"><ClipboardCopy />复制</button
          ><button class="btn" @click="download"><Download />下载 TXT</button
          ><small role="status">{{ message }}</small>
        </div>
      </template>
    </div>
  </details>
</template>
<style scoped>
details {
  border-block: 1px solid var(--line);
  padding: 12px 0;
}
summary {
  color: var(--green);
  font-weight: 600;
  cursor: pointer;
}
.stack {
  margin-top: 14px;
}
select {
  min-width: 0;
  max-width: 100%;
}
</style>
