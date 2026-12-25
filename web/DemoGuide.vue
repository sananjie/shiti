<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { ArrowRight, Check, ChevronLeft, ChevronRight, Compass, X } from 'lucide-vue-next'
import { attemptId, type Snapshot } from './db.ts'
import { useTourSpotlight } from './useTourSpotlight.ts'

const props = defineProps<{
  data: Snapshot
  sampleId: string
  visit: (screen: 'home' | 'practice' | 'reading' | 'review') => Promise<boolean>
}>()
const emit = defineEmits<{ act: [action: 'choose' | 'submit' | 'mark' | 'illustrate'] }>()
const question = computed(() =>
  props.data.questions.find((q) => q.paperId === props.sampleId && q.no === 4),
)
const pictured = computed(() => !!question.value?.regions?.length)
const run = computed(() => props.data.session)
const answer = computed(
  () => run.value && props.data.attempts.find((a) => a.id === attemptId(run.value!)),
)
const choice = computed(() => answer.value?.given || run.value?.selections?.[run.value.index])
const marked = computed(() => question.value?.favorite || question.value?.unsure)
const step = ref(1)
const guiding = ref(true)
const finished = ref(false)
const moving = ref(false)
const card = ref<HTMLElement>()
const resume = ref<HTMLButtonElement>()
const steps = computed(() => [
  {
    title: '从一张试卷开始',
    text: pictured.value
      ? '导入后，试卷会出现在这里。点「刷题模式」试做第 4 题，或一路点「下一步」看演示。'
      : '原图暂时不可用，已载入文字版。我们先从「刷题模式」试做第 4 题。',
    target: '.shelf .paper',
    trigger: '.paper-foot .soft',
  },
  {
    title: '前 6 秒，位移是多少？',
    text: answer.value
      ? '这是刚才做过的题。回看不会重复计分。'
      : (pictured.value ? '看看速度图，' : '读一读速度变化，') +
        '点选你认为正确的答案。也可以点「下一步」看示范。',
    target: '.study .source-stem, .study .stem, .study .options',
    interact: '.study .options',
  },
  {
    title: answer.value ? '回看你的选择' : '提交这次选择',
    text: answer.value
      ? '正确答案旁会出现对勾。下一步，看看这道题的解析。'
      : '已选 ' + choice.value + '。点「提交答案」就能看对错和解析。示例记录只留在当前页面。',
    target: answer.value ? '.study .options' : '[data-tour-submit]',
    interact: '[data-tour-submit]',
  },
  {
    title: answer.value?.result === false ? '位移和路程，差在哪？' : '看懂这道题的解析',
    text: '提交后，答案和解析会一起出现。注意最后 2 秒是往回走，算位移时要减去这 2 米。',
    target: '.study .result',
  },
  {
    title: '给这道题留个标记',
    text: marked.value
      ? '已标记。稍后到「收藏与存疑」就能单独练这道题。'
      : '值得再做就点「收藏」，还没想通就点「存疑」。点下一步会示范标记存疑。',
    target: '.study .guide-marks',
    interact: '.study .guide-marks',
  },
  {
    title: pictured.value ? '在原图上写推导' : '在草稿纸上写推导',
    text: pictured.value
      ? '点「题面批注」圈出负速度区域，再点「完成批注」。也可以点「下一步」看圈画示范。'
      : '试着在手写区写下 8 − 2。草稿和作答会一起存档，稍后可以回看。',
    target: pictured.value ? '.study .source-stem' : '.study .notepad .ink-area',
    interact: pictured.value ? '.study .source-stem' : '.study .notepad .ink-area',
  },
  {
    title: '回到整卷看第 4 题',
    text: '在「阅读模式」选择学习存档，就能对照原题回看作答和笔迹。浏览不会增加答题次数。',
    target: '.reading-list [data-pos="3"] .source-stem, .reading-list [data-pos="3"] .stem',
  },
  {
    title: '下次从这里复习',
    text:
      '刚才的题在「' +
      (question.value?.favorite ? '我的收藏' : '标记存疑') +
      '」里。完成引导后，点「练习全部」就能重练，也可以导入自己的试卷。',
    target: '.subrow',
  },
])
const current = computed(() => steps.value[step.value - 1])
const last = computed(() => step.value === steps.value.length)
function screen(n: number) {
  return n === 1 ? 'home' : n === 7 ? 'reading' : n === 8 ? 'review' : 'practice'
}
async function go(n: number) {
  if (moving.value || n < 1 || n > steps.value.length) return
  moving.value = true
  try {
    if (!guiding.value || screen(n) !== screen(step.value)) {
      if (!(await props.visit(screen(n)))) return stop()
      // A user can end the practice or remove a mark while the tour is paused.
      if (screen(n) === 'practice' && !answer.value) n = choice.value ? Math.min(n, 3) : 2
      if (n === 8 && !marked.value) return stop(true)
    }
    step.value = n
    guiding.value = true
  } finally {
    moving.value = false
  }
}
function stop(done = false) {
  guiding.value = false
  finished.value = done
  nextTick(() => resume.value?.focus({ preventScroll: true }))
}
function next() {
  if (moving.value) return
  if (last.value) return stop(true)
  // Walkthrough clicks and direct input use the same practice actions.
  if (step.value === 2 && !choice.value) return emit('act', 'choose')
  if (step.value === 3 && !answer.value) return emit('act', 'submit')
  if (step.value === 5 && !marked.value) return emit('act', 'mark')
  if (step.value === 6 && pictured.value) emit('act', 'illustrate')
  void go(step.value + 1)
}
watch([choice, answer, marked], ([pick, result, mark], [oldPick, oldResult, oldMark]) => {
  if (!guiding.value || moving.value) return
  if (
    (step.value === 2 && pick && pick !== oldPick) ||
    (step.value === 3 && result && !oldResult) ||
    (step.value === 5 && mark && !oldMark)
  )
    void go(step.value + 1)
})
const { frame, placement, arrow, side } = useTourSpotlight(
  card,
  computed(() => (guiding.value ? current.value : null)),
  {
    next,
    previous: () => go(step.value - 1),
    skip: () => stop(),
  },
)
</script>

<template>
  <aside class="demo-guide" :data-step="guiding ? step : 0" aria-label="新手引导">
    <div v-if="!guiding" class="demo-bar">
      <strong><Compass />示例体验</strong>
      <small>刷新即重置</small>
      <a v-if="finished" href="?demo=1">重看引导</a>
      <button v-else ref="resume" class="link" @click="go(step)">继续引导</button>
      <a href="?guide=1">保留示例卷</a>
      <a href="?import=1" class="primary">导入我的试卷 <ArrowRight /></a>
      <a href="./"><X />退出体验</a>
    </div>
    <Teleport to="body">
      <div v-if="guiding" class="tour-layer" :class="{ 'tour-library': step === 1 || last }">
        <div v-if="frame" class="tour-frame" :style="frame"></div>
        <section
          ref="card"
          class="tour-card"
          role="dialog"
          aria-labelledby="tour-title"
          aria-describedby="tour-description"
          tabindex="-1"
          :style="placement"
          :data-side="side"
        >
          <i v-if="side" class="tour-arrow" :style="arrow"></i>
          <div class="tour-top">
            <span><Compass /> 拾题指南</span>
            <span>{{ step }} / {{ steps.length }}</span>
            <button class="link tour-skip" @click="stop()">跳过引导</button>
          </div>
          <div :key="step" class="tour-copy" aria-live="polite" aria-atomic="true">
            <h2 id="tour-title">{{ current.title }}</h2>
            <p id="tour-description">{{ current.text }}</p>
          </div>
          <div class="tour-footer">
            <div class="tour-dots" aria-hidden="true">
              <i v-for="n in steps.length" :key="n" :class="{ past: n < step, here: n === step }"></i>
            </div>
            <button v-if="step > 1" class="link tour-back" :disabled="moving" @click="go(step - 1)">
              <ChevronLeft />上一步
            </button>
            <button class="primary tour-next" :disabled="moving" @click="next">
              {{ last ? '完成' : '下一步' }}<component :is="last ? Check : ChevronRight" />
            </button>
          </div>
        </section>
      </div>
    </Teleport>
  </aside>
</template>

<style scoped>
.demo-guide:not([data-step='0']) :deep(~ .read-tools),
.demo-guide:not([data-step='0']) :deep(~ .study.halves .pad-box) {
  position: static;
}
.demo-guide:not([data-step='0']) :deep(~ .study .options) {
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 110px), 1fr));
  gap: 8px;
}
.demo-bar,
.demo-bar strong,
.demo-bar a {
  display: flex;
  align-items: center;
  gap: 6px;
}
.demo-bar {
  background: var(--mint);
  color: var(--green);
  padding: 10px 16px;
  font-size: 13px;
  margin-bottom: 18px;
  border-radius: 12px;
  gap: 14px;
  flex-wrap: wrap;
}
.demo-bar a:not(.primary) {
  color: inherit;
}
.demo-bar a {
  text-decoration: none;
}
.demo-bar small {
  margin-right: auto;
  color: var(--muted);
}
.demo-bar svg,
.tour-layer svg {
  width: 16px;
  height: 16px;
}
.tour-layer {
  position: fixed;
  inset: 0;
  z-index: 1000;
  pointer-events: none;
  overflow: hidden;
  --accent: #91e8bd;
  --panel: #192822;
}
.tour-frame {
  position: absolute;
  border-radius: 12px;
  box-shadow:
    0 0 0 2px var(--accent),
    0 0 0 100vmax rgb(8 16 15 / 68%);
  transition:
    top 230ms ease,
    left 230ms ease,
    width 230ms ease,
    height 230ms ease;
}
.tour-card {
  pointer-events: auto;
  position: absolute;
  width: min(348px, calc(100% - 24px));
  background: var(--panel);
  color: #f9fffa;
  padding: 18px 21px 20px;
  border-radius: 16px;
  box-shadow:
    0 12px 42px #05140e40,
    0 0 0 1px #c5f2dc33;
  outline: none;
  isolation: isolate;
  font:
    14px/1.6 system-ui,
    'Microsoft YaHei',
    sans-serif;
}
.tour-arrow {
  position: absolute;
  z-index: -1;
  width: 14px;
  height: 14px;
  background: var(--panel);
  transform: translate(-50%, -50%) rotate(45deg);
}
[data-side='left'] .tour-arrow {
  left: 100%;
}
[data-side='right'] .tour-arrow {
  left: 0;
}
[data-side='top'] .tour-arrow {
  top: 100%;
}
[data-side='bottom'] .tour-arrow {
  top: 0;
}
.tour-top,
.tour-top span,
.tour-footer,
.tour-dots,
.tour-card button {
  display: flex;
  align-items: center;
}
.tour-top {
  gap: 10px;
  font-size: 12px;
  font-weight: 550;
  color: #c2d1ca;
  font-variant-numeric: tabular-nums;
}
.tour-top span:first-child {
  gap: 6px;
  color: var(--accent);
  font-weight: 650;
}
.tour-top span + span {
  border-left: 1px solid #d7fff331;
  padding-left: 10px;
  line-height: 1;
}
.tour-copy {
  animation: arrive 0.18s ease-out;
}
.tour-copy h2 {
  font-size: 20px;
  line-height: 1.4;
  color: #fff;
  margin: 10px 0 6px;
  letter-spacing: 0;
}
.tour-copy p {
  font-size: 14px;
  color: #d5e3db;
  margin: 0;
  line-height: 1.7;
}
.tour-footer {
  gap: 12px;
  margin-top: 19px;
}
.tour-dots {
  gap: 5px;
  margin-right: auto;
}
.tour-dots i {
  width: 5px;
  height: 5px;
  background: #53615c;
  border-radius: 6px;
  transition: width 0.18s ease;
}
.tour-dots .past {
  background: #93b1a1;
}
.tour-dots .here {
  width: 17px;
  background: var(--accent);
}
.tour-card .link,
.tour-card .primary {
  gap: 3px;
  font-size: 14px;
  cursor: pointer;
  border: 0;
  font-weight: 550;
  padding: 0 4px;
  min-height: 38px;
  color: #d8e6df;
  text-decoration: none;
  background: none;
  border-radius: 8px;
  box-shadow: none;
}
.tour-card .tour-skip {
  margin: -5px -5px -5px auto;
  font-size: 12px;
  color: #b9c9c1;
  min-height: 32px;
}
.tour-card .link:hover {
  color: #fff;
  background: #ffffff12;
}
.tour-card .tour-next {
  padding: 0 12px 0 15px;
  color: #123225;
  background: var(--accent);
  font-weight: 650;
}
.tour-card .tour-next:hover {
  background: #b3f7d4;
}
.tour-card button:focus-visible {
  outline: 2px solid white;
  outline-offset: 3px;
}
@keyframes arrive {
  from {
    opacity: 0.4;
    transform: translateY(4px);
  }
}
@media (max-width: 500px), (max-height: 560px) {
  .tour-card {
    padding: 13px 16px 15px;
  }
  .tour-copy h2 {
    margin: 6px 0 4px;
    font-size: 18px;
  }
  .tour-copy p {
    font-size: 13px;
  }
  .tour-footer {
    margin-top: 13px;
    gap: 8px;
  }
  .tour-dots {
    gap: 4px;
  }
  .demo-bar {
    gap: 10px;
    padding: 10px;
    font-size: 12px;
  }
  .demo-bar small {
    display: none;
  }
}
@media (max-height: 310px) {
  .tour-card {
    max-height: calc(100% - 24px);
    overflow: auto;
  }
}
/* On a phone in landscape, leave a column next to the question for the card. */
@media (min-width: 560px) and (max-height: 590px) {
  .tour-card {
    width: clamp(246px, 38vw, 300px);
  }
  .tour-library .tour-card {
    width: 470px;
    padding-block: 9px;
  }
  .demo-guide:is([data-step='1'], [data-step='8']) :deep(~ .shelf) {
    padding-bottom: 200px;
  }
  .tour-dots {
    display: none;
  }
  .tour-footer {
    justify-content: space-between;
  }
  .tour-next {
    margin-left: auto;
  }
  .demo-guide:not([data-step='0']) :deep(~ .study :is(.source-stem, .stem, .options, .result, .notepad)),
  .demo-guide[data-step='7'] :deep(~ .reading-list [data-pos='3'] :is(.source-stem, .stem)) {
    max-width: min(100vw - clamp(246px, 38vw, 300px) - 120px, 490px);
  }
  .demo-guide:not([data-step='0']) :deep(~ .study .options) {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
@media (max-width: 700px) and (max-height: 600px) {
  .demo-guide[data-step='4'] :deep(~ .study .result button) {
    display: none;
  }
  .demo-guide[data-step='4'] :deep(~ .study .result) {
    padding: 10px;
    line-height: 1.5;
  }
}
@media (prefers-reduced-motion: reduce) {
  .tour-frame,
  .tour-dots i {
    transition: none;
  }
  .tour-copy {
    animation: none;
  }
}
</style>
