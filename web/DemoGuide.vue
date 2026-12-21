<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { ArrowRight, ChevronDown, ChevronUp, Compass, X } from 'lucide-vue-next'
import type { Snapshot } from './db.ts'
import { attemptId } from './db.ts'

const props = defineProps<{ data: Snapshot; view: boolean; page: number; sampleId: string }>()
defineEmits<{ practice: []; read: []; review: [page: number, unsure: boolean] }>()
const collapsed = ref(false)
const sample = computed(() => props.data.papers.find((p) => p.id === props.sampleId))
const run = computed(() => (props.view ? props.data.session : undefined))
const current = computed(() =>
  props.data.questions.find((q) => q.id === run.value?.ids[run.value.index]),
)
const answer = computed(
  () => run.value && props.data.attempts.find((a) => a.id === attemptId(run.value!)),
)
const marked = computed(() =>
  props.data.questions.find((q) => q.paperId === props.sampleId && (q.favorite || q.unsure)),
)
const wrong = computed(() => props.data.questions.some((q) => q.inMistakes))
const step = computed(() => {
  if (!sample.value) return 0
  if (!run.value) return [1, 2].includes(props.page) ? 6 : props.page === 0 ? 1 : 0
  if (current.value?.paperId !== props.sampleId || run.value.immersive) return 0
  if (run.value.mode === '浏览') return 5
  if (!answer.value) return 2
  return current.value.favorite || current.value.unsure ? 4 : 3
})
const instructions = computed(() => {
  switch (step.value) {
    case 1:
      return [
        '从第 4 题开始',
        sample.value?.originals?.length
          ? '示例卷已载入。看看速度图，试着算一算前 6 秒的位移。'
          : '原图暂时不可用，已切换到文字版。先试一道位移题。',
      ]
    case 2:
      return [
        current.value?.no === 4 ? '前 6 秒内，质点的位移是多少？' : '做一道题，看看反馈',
        current.value?.options.length || current.value?.kind === '判断题'
          ? '选择答案，再点「提交答案」。答错也可以，记录只在本页保留。'
          : '填入你的答案并提交。计算题可以对照解析自行核对。',
      ]
    case 3:
      return [
        answer.value?.result === false ? '看看哪里算错了' : '对照解析，留个标记',
        '解析就在提交结果下方。点题目上方的「收藏」或「存疑」，稍后就能找到它。',
      ]
    case 4:
      return [
        '已标记，试试手写',
        current.value?.regions
          ? '点「题面批注」，在原题上画一笔，再点「完成批注」。也可以先看看全卷。'
          : '在草稿纸中选择「手写」，试着写下推导过程。',
      ]
    case 5:
      return [
        '阅读整卷',
        '滚动浏览原卷，展开题目查看解析。回到题库后，也可以在「练习记录」回看作答和笔迹。',
      ]
    case 6:
      return [
        props.page === 1 ? '错题集中复习' : '收藏与存疑分开看',
        '在这里可以重练标记过的题。准备好了，就回到自己的题库导入试卷，PDF 推荐「按原图切题」。',
      ]
    default:
      return ['自由体验', '可以继续探索，或刷新页面重新载入示例卷。']
  }
})
function reveal(selector: string) {
  document.querySelector<HTMLElement>(selector)?.scrollIntoView?.({ block: 'center' })
}
watch(step, async (n) => {
  if (collapsed.value) return
  await nextTick()
  if (n === 3) reveal('.study .result')
  if (n === 4) reveal('.study .source-stem, .study .pad-box')
})
</script>
<template>
  <aside class="demo-guide" :data-step="collapsed ? 0 : step" aria-label="新手引导">
    <div class="guide-head">
      <b
        ><Compass />示例体验 <span v-if="step && !collapsed">{{ step }} / 6</span></b
      >
      <small>刷新即重置</small>
      <button class="link" :aria-expanded="!collapsed" @click="collapsed = !collapsed">
        <component :is="collapsed ? ChevronDown : ChevronUp" />{{ collapsed ? '展开引导' : '收起引导' }}
      </button>
      <a href="./" title="退出示例体验，返回我的题库"><X />退出体验</a>
    </div>
    <div v-if="!collapsed" class="guide-body">
      <div aria-live="polite">
        <h2>{{ instructions[0] }}</h2>
        <p>{{ instructions[1] }}</p>
      </div>
      <div class="guide-actions">
        <button v-if="step === 1" class="primary" @click="$emit('practice')">
          试做第 4 题 <ArrowRight />
        </button>
        <template v-else-if="step === 2 || step === 3">
          <button
            class="btn"
            @click="
              reveal(
                step === 2
                  ? '.study .options, .study article textarea, .study article input'
                  : '.study .guide-marks',
              )
            "
          >
            {{ step === 2 ? '定位作答区' : '定位标记' }}
          </button>
          <button class="link" @click="$emit('read')">跳到阅读</button>
        </template>
        <button v-else-if="step === 4" class="primary" @click="$emit('read')">
          阅读整卷 <ArrowRight />
        </button>
        <template v-else-if="step === 5">
          <button v-if="wrong" class="btn" @click="$emit('review', 1, false)">看错题</button>
          <button v-if="marked" class="primary" @click="$emit('review', 2, !marked.favorite)">
            {{ marked.favorite ? '查看收藏' : '查看存疑' }} <ArrowRight />
          </button>
          <button v-else class="primary" @click="$emit('review', 2, false)">了解复习入口</button>
        </template>
        <template v-else-if="step === 6">
          <a href="?guide=1" class="btn">保留示例卷</a>
          <a href="?import=1" class="primary">导入我的试卷 <ArrowRight /></a>
        </template>
        <a v-else class="btn" href="?demo=1">重新体验</a>
      </div>
    </div>
  </aside>
</template>
<style scoped>
.demo-guide {
  margin: 0 0 20px;
  border: 1px solid var(--line);
  background: var(--mint);
  color: var(--ink);
  border-radius: 16px;
  padding: 13px 20px;
}
.guide-head,
.guide-head b,
.guide-body,
.guide-actions,
.demo-guide a {
  display: flex;
  align-items: center;
  gap: 10px;
}
.guide-head b,
.demo-guide a:not(.primary) {
  color: var(--green);
}
.guide-head {
  font-size: 13px;
}
.guide-head small {
  margin-right: auto;
  color: var(--muted);
  font-size: 12px;
}
.demo-guide a {
  text-decoration: none;
  font-weight: 550;
  gap: 4px;
}
.guide-body {
  justify-content: space-between;
  gap: 18px;
  padding-top: 10px;
  margin-top: 10px;
  border-top: 1px solid var(--line);
}
.guide-body h2 {
  font-size: 18px;
  margin: 0 0 3px;
}
.guide-body p {
  margin: 0;
  font-size: 14px;
}
.guide-actions {
  flex-shrink: 0;
  flex-wrap: wrap;
}
.guide-actions > * {
  font-size: 14px;
}
.demo-guide svg {
  width: 17px;
  height: 17px;
}
@media (min-height: 650px) {
  .demo-guide {
    position: sticky;
    top: 4px;
    z-index: 6;
    box-shadow: 0 3px 12px #1637270a;
  }
  .demo-guide :deep(~ .read-tools),
  .demo-guide :deep(~ .study.halves .pad-box) {
    position: static;
  }
}
.demo-guide[data-step='2'] :deep(~ .study .options),
.demo-guide[data-step='3'] :deep(~ .study .guide-marks),
.demo-guide[data-step='4'] :deep(~ .study .ink-pad.overlay > .row:first-child) {
  outline: 2px solid var(--green);
  outline-offset: 5px;
  border-radius: 8px;
}
@media (max-width: 740px) {
  .demo-guide {
    padding: 10px 12px;
    margin-bottom: 14px;
  }
  .guide-body {
    align-items: flex-start;
    flex-direction: column;
    gap: 10px;
  }
  .guide-head {
    flex-wrap: wrap;
    gap: 8px;
  }
  .guide-head b {
    gap: 5px;
    margin-right: auto;
  }
  .guide-head small {
    display: none;
  }
  .guide-head .link,
  .guide-head a {
    font-size: 12px;
    gap: 3px;
  }
  .guide-body h2 {
    font-size: 16px;
  }
  .guide-body p {
    font-size: 13px;
  }
  .guide-actions > * {
    padding: 8px 10px;
    font-size: 13px;
  }
}
</style>
