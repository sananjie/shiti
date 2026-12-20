<script setup lang="ts">
import { ref, computed, watch, type Component } from 'vue'
import {
  Pin,
  List,
  PanelLeft,
  LayoutGrid,
  Eye,
  EyeOff,
  ArrowUpDown,
  ChevronRight,
  ChevronDown,
  ChevronLeft,
  MoreHorizontal,
  BookOpen,
} from 'lucide-vue-next'
import { preference, prefer } from './preferences.ts'
import type { Paper, Question, Session } from './model.ts'

type Card = {
  p: Paper
  qs: Question[]
  practiced: number
  notes: number
  errors: number
  done: number
  missing: number
  icon: Component
  color: string
  needsReview: boolean
}
const props = defineProps<{ cards: Card[]; available: Card[]; subjects: string[]; home: boolean }>()
const subject = defineModel<string>('subject', { required: true })
const history = defineModel<boolean>('history', { required: true })
const emit = defineEmits<{
  pin: [p: Paper]
  open: [name: string, p: Paper]
  start: [qs: Question[], name: string, mode?: Session['mode']]
}>()
// Keep the stored IDs stable when rearranging the three view controls.
const views = [
  { id: 1, title: '目录', icon: PanelLeft },
  { id: 0, title: '列表', icon: List },
  { id: 2, title: '卡片', icon: LayoutGrid },
]
const choice = Number(preference('layout', '0'))
const layout = ref(views.some((v) => v.id === choice) ? choice : 0)
const counts = computed(() =>
  props.subjects.map((name) => ({
    name,
    count: props.available.filter((c) => c.p.subject === name).length,
  })),
)
const sorts = [
  '试卷名称',
  '题目数量',
  '已练题数',
  '练习进度',
  '最近练习',
  '最近阅读',
  '最近导入',
  '最早导入',
  '错题数量',
  '批注数量',
]
const savedSort = sorts.indexOf(preference('order', '最近导入'))
const sort = ref(savedSort < 0 ? 6 : savedSort),
  desc = ref(preference('descending', '1') === '1'),
  page = ref(0)
const expanded = ref('')
function toggleRow(id: string) {
  expanded.value = expanded.value === id ? '' : id
}
const size = 12
const sorted = computed(() => {
  return [...props.cards].sort((a, b) => {
    if (!!a.p.pinned !== !!b.p.pinned) return a.p.pinned ? -1 : 1
    const val = [
      a.p.title.localeCompare(b.p.title, 'zh', { numeric: true }),
      a.qs.length - b.qs.length,
      a.done - b.done,
      a.done / a.qs.length - b.done / b.qs.length,
      a.practiced - b.practiced,
      (a.p.lastRead || 0) - (b.p.lastRead || 0),
      a.p.added - b.p.added,
      a.p.added - b.p.added,
      a.errors - b.errors,
      a.notes - b.notes,
    ][sort.value]
    return (desc.value ? -val : val) || a.p.title.localeCompare(b.p.title, 'zh', { numeric: true })
  })
})
const shown = computed(() => sorted.value.slice(page.value * size, (page.value + 1) * size))
watch(shown, () => {
  expanded.value = ''
})
watch(layout, (v) => {
  expanded.value = ''
  prefer('layout', String(v))
  page.value = 0
})
watch(
  () => props.cards.map((c) => c.p.id).join(','),
  () => {
    page.value = 0
  },
)
watch([sort, desc], () => {
  prefer('order', sorts[sort.value])
  prefer('descending', desc.value ? '1' : '0')
  page.value = 0
})
function order(i: number) {
  desc.value = i === sort.value ? !desc.value : i !== 0
  sort.value = i
  page.value = 0
}
const top = ref<HTMLElement>()
function turn(d: number) {
  page.value += d
  top.value?.scrollIntoView?.({ block: 'start' })
}
</script>
<template>
  <section
    class="shelf"
    ref="top"
    :class="[['list-view', 'directory', 'tiles'][layout], { filtered: !!subject }]"
  >
    <div class="shelf-tools split wrap">
      <div class="row wrap">
        <div class="segments views" role="group" aria-label="试卷排版">
          <button
            v-for="v in views"
            :key="v.title"
            :class="{ active: layout === v.id }"
            :aria-pressed="layout === v.id"
            @click="layout = v.id"
          >
            <component :is="v.icon" />{{ v.title }}
          </button>
        </div>
        <select class="course-menu" v-model="subject" aria-label="筛选科目">
          <option value="">全部科目</option>
          <option v-for="s in subjects" :key="s">{{ s }}</option>
        </select>
        <select
          aria-label="试卷排序"
          :value="sort"
          @change="
            (e) => {
              sort = Number((e.target as HTMLSelectElement).value)
              desc = sort !== 0 && sort !== 7
            }
          "
        >
          <option v-for="(v, i) in sorts" :key="v" :value="i">{{ v }}</option>
        </select>
      </div>
      <div class="row wrap extras">
        <slot name="progress" />
        <button v-if="home" class="link" :aria-pressed="history" @click="history = !history">
          <Eye v-if="history" /><EyeOff v-else />{{ history ? '隐藏原考情况' : '显示原考情况' }}
        </button>
      </div>
    </div>
    <div class="shelf-body">
      <aside v-if="layout === 1" class="directory-links">
        <button
          v-for="g in [{ name: '', count: available.length }, ...counts]"
          :key="g.name"
          :aria-pressed="g.name === subject"
          @click="subject = g.name"
        >
          <span>{{ g.name || '全部科目' }}</span><small>{{ g.count }}</small>
        </button>
      </aside>
      <div v-if="cards.length" class="shelf-results">
        <div :class="layout === 2 ? 'grid' : 'paper-list'">
          <div v-if="layout === 1" class="columns sort-row">
            <button
              v-for="(name, i) in ['试卷', '题数', '已练', '进度']"
              :key="name"
              :aria-pressed="sort === i"
              @click="order(i)"
            >
              {{ name }}<span v-if="sort === i">{{ desc ? '↓' : '↑' }}</span
              ><ArrowUpDown v-else />
            </button>
            <span>操作</span>
          </div>
          <article
            class="paper"
            :class="{ columns: layout === 1, expanded: expanded === c.p.id }"
            v-for="c in shown"
            :key="c.p.id"
          >
            <div class="paper-top">
              <span v-if="layout !== 1" :class="['tile', c.color]"><component :is="c.icon" /></span>
              <div class="paper-name">
                <small class="paper-subject"
                  >{{ c.p.subject }}{{ c.notes ? ' · ' + c.notes + ' 条笔记/批注' : '' }}</small
                >
                <button v-if="c.p.pinned" class="link unpin" @click="emit('pin', c.p)" title="取消置顶">
                  <Pin :size="13" />置顶
                </button>
                <h3>
                  <button
                    v-if="layout === 0 && home"
                    class="paper-title"
                    :aria-label="c.p.title + ' 查看详情'"
                    @click="emit('open', 'review', c.p)"
                  >
                    <span>{{ c.p.title }}</span><ChevronRight />
                  </button>
                  <template v-else>{{ c.p.title }}</template>
                </h3>
                <small class="mobile-flag warning" v-if="home && c.needsReview && layout !== 2"
                  >待修正</small
                >
                <small v-if="layout === 1 && (history || c.missing)" class="pending-text">{{
                  history
                    ? '原错 ' + c.qs.filter((q) => q.history === '答错').length + ' 题'
                    : c.missing + ' 题待补答案'
                }}</small>
              </div>
              <button
                v-if="layout === 2"
                class="icon-btn"
                :aria-label="'管理 ' + c.p.title"
                @click="emit('open', 'edit', c.p)"
              >
                <MoreHorizontal />
              </button>
            </div>
            <template v-if="layout === 1">
              <span class="value">{{ c.qs.length }}</span>
              <span class="value">{{ c.done }}</span>
              <strong class="value rate">{{ Math.round((100 * c.done) / c.qs.length) }}%</strong>
              <button
                class="row-trigger"
                :aria-label="(expanded === c.p.id ? '收起' : '展开') + c.p.title + '的操作'"
                :aria-expanded="expanded === c.p.id"
                @click="toggleRow(c.p.id)"
              >
                <ChevronDown />
              </button>
            </template>
            <div v-else class="progress-cell">
              <div class="split micro">
                <span>已练 {{ c.done }} / {{ c.qs.length }} 题</span>
                <span v-if="history">原错 {{ c.qs.filter((q) => q.history === '答错').length }} 题</span>
                <span v-else-if="c.missing" class="pending-text">{{ c.missing }} 题待补答案</span>
                <span v-else>{{ Math.round((c.done / c.qs.length) * 100) }}%</span>
              </div>
              <div class="track"><div :style="{ width: (c.done / c.qs.length) * 100 + '%' }"></div></div>
            </div>
            <div class="paper-foot">
              <button
                v-if="home"
                class="link detail-link"
                :class="{ warning: c.needsReview }"
                @click="emit('open', 'review', c.p)"
              >
                {{ c.needsReview ? '待修正' : '查看详情' }}
              </button>
              <button class="btn" @click="emit('start', c.qs, c.p.title, '浏览')">
                <BookOpen />阅读模式
              </button>
              <button class="soft" @click="emit('start', c.qs, c.p.title)">
                <span>刷题模式</span> <ChevronRight />
              </button>
              <button
                v-if="layout !== 2"
                class="icon-btn"
                :aria-label="'管理 ' + c.p.title"
                @click="emit('open', 'edit', c.p)"
              >
                <MoreHorizontal />
              </button>
            </div>
          </article>
        </div>
        <div class="split pager" v-if="cards.length > size">
          <small
            >第 {{ page * size + 1 }}–{{ page * size + shown.length }} 套，共
            {{ cards.length }} 套</small
          >
          <div class="row">
            <button class="btn" aria-label="上一页" :disabled="!page" @click="turn(-1)">
              <ChevronLeft />
            </button>
            <small>{{ page + 1 }} / {{ Math.ceil(cards.length / size) }}</small>
            <button
              class="btn"
              aria-label="下一页"
              :disabled="page * size + size >= cards.length"
              @click="turn(1)"
            >
              <ChevronRight />
            </button>
          </div>
        </div>
      </div>
      <slot v-else name="empty" />
    </div>
  </section>
</template>
<style scoped>
.unpin {
  display: inline-flex;
  font-size: 12px;
  padding: 0 5px;
  gap: 2px;
  color: var(--green);
  position: relative;
  z-index: 1;
}
.shelf-tools select[aria-label='试卷排序'] {
  width: auto;
  flex: none;
}
.shelf {
  scroll-margin-top: 18px;
}
.shelf-tools {
  margin-bottom: 18px;
}
.shelf-tools select {
  font-size: 14px;
  padding: 8px 12px;
  max-width: min(230px, 80vw);
  color: var(--green);
  font-weight: 550;
}
.views button {
  gap: 5px;
  padding: 8px 12px;
}
.views svg {
  width: 16px;
  height: 16px;
}
.extras {
  gap: 18px;
}
.filters button {
  padding: 7px 10px;
  max-width: 180px;
  overflow-wrap: anywhere;
}
.paper-title {
  justify-content: flex-start;
  text-align: left;
  font: inherit;
  letter-spacing: inherit;
  gap: 3px;
  max-width: 100%;
}
.paper-title span {
  min-width: 0;
  overflow-wrap: anywhere;
}
.paper-title:hover {
  color: var(--green);
}
.paper-title svg,
.row-trigger,
.paper-top .mobile-flag {
  display: none;
}
.shelf-results,
.paper-name,
.paper-top {
  min-width: 0;
}
.paper-name small {
  overflow-wrap: anywhere;
  margin: 0;
}
.paper-top {
  gap: 11px;
  margin: 0;
}
.paper-top h3 {
  font-size: 16px;
}
.progress-cell .track {
  margin: 6px 0 0;
}
.tiles .paper {
  padding: 16px 18px;
  gap: 12px;
  border-radius: var(--radius-lg);
}
.tiles .grid {
  gap: 12px;
}
.tiles .progress-cell {
  margin-top: auto;
}
.tile {
  width: 36px;
  height: 36px;
  border-radius: var(--radius);
}
.tile svg {
  width: 18px;
  height: 18px;
}
.paper-list {
  border: 1px solid var(--line);
  border-radius: var(--radius-lg);
  background: var(--surface);
  overflow: hidden;
}
.paper-list .paper {
  border: none;
  box-shadow: none;
  border-radius: 0;
  display: grid;
  align-items: center;
  padding: 11px 16px;
  gap: 14px;
  grid-template-columns: minmax(0, 1fr) minmax(156px, 20%) auto;
}
.paper-list .paper:hover {
  background: var(--surface-subtle);
}
.paper-list .paper + .paper,
.sort-row + .paper {
  border-top: 1px solid var(--line);
}
.paper-list .paper-foot {
  gap: 9px;
  justify-content: end;
}
.paper-list .paper-foot button {
  flex: 0 0 auto;
  font-size: 13px;
  min-height: 34px;
  padding: 7px 12px;
}
.paper-list .paper-foot .detail-link {
  padding: 6px;
}
.paper-list .paper-foot .icon-btn {
  padding: 0;
}
.pager {
  margin-top: 14px;
}
.pager button {
  padding: 7px 10px;
  min-height: 34px;
}
.directory .shelf-body {
  display: grid;
  grid-template-columns: clamp(144px, 18%, 210px) minmax(0, 1fr);
  gap: 16px;
  align-items: start;
}
.directory-links {
  display: grid;
  gap: 4px;
  position: sticky;
  top: 12px;
  max-height: 73dvh;
  overflow: auto;
}
.directory-links button {
  padding: 10px 12px;
  justify-content: space-between;
  text-align: left;
  overflow-wrap: anywhere;
  border-radius: var(--radius);
  color: var(--muted);
}
.directory-links button[aria-pressed='true'],
.directory-links button:hover {
  background: var(--mint);
  color: var(--green);
}
.directory-links button[aria-pressed='true'] {
  box-shadow: inset 2.5px 0 0 var(--green);
  font-weight: 600;
}
.directory .paper-list .columns {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 50px 50px 54px 285px;
  align-items: center;
  gap: 9px;
  padding: 10px 16px;
}
.sort-row {
  background: var(--surface-subtle);
  color: var(--muted);
  font-weight: 550;
}
.sort-row button,
.value,
.sort-row > span {
  font-size: 13px;
  gap: 4px;
  text-align: center;
  font-variant-numeric: tabular-nums;
}
.sort-row button:first-child {
  justify-content: start;
}
.sort-row button[aria-pressed='true'],
.rate {
  color: var(--green);
}
.sort-row svg {
  width: 13px;
}
.directory .course-menu,
.directory .paper-foot .btn svg,
.directory .paper-foot .soft svg {
  display: none;
}
@media (max-width: 990px) {
  .paper-list .paper {
    padding: 12px;
    gap: 12px;
  }
  .paper-list .paper-foot {
    gap: 5px;
  }
  .paper-list .paper-foot button {
    padding: 6px 9px;
  }
  .paper-list .paper-foot .btn svg,
  .paper-list .paper-foot .soft svg {
    display: none;
  }
  .directory .shelf-body {
    gap: 10px;
  }
  .directory .paper-list .columns {
    grid-template-columns: minmax(0, 1fr) 43px 43px 48px 262px;
    gap: 6px;
    padding: 11px;
  }
  .directory-links button {
    padding: 10px;
    font-size: 13px;
  }
  .directory .paper-top h3 {
    font-size: 14px;
  }
}
@media (max-width: 830px) {
  .directory .shelf-body {
    display: block;
  }
  .directory-links {
    display: none;
  }
  .directory .course-menu {
    display: block;
  }
  .directory .paper-list .columns {
    grid-template-columns: minmax(0, 1fr) 46px 46px 52px 22px;
    gap: 8px;
    padding: 10px 14px;
    position: relative;
  }
  .directory .paper-list .sort-row {
    padding-block: 6px;
  }
  .sort-row button {
    min-height: 32px;
  }
  .sort-row > span,
  .directory .paper-list .paper-foot {
    display: none;
  }
  .directory .paper-top h3 {
    font-size: 15px;
  }
  .directory .paper-top .mobile-flag {
    display: block;
  }
  .directory .paper.expanded {
    background: var(--mint);
  }
  .directory .paper-list .expanded .paper-foot {
    display: flex;
    grid-column: 1/-1;
    gap: 8px;
    position: relative;
    z-index: 1;
    padding: 4px 0 2px;
  }
  .directory .paper-foot .detail-link {
    margin-right: auto;
  }
  .row-trigger {
    display: flex;
    height: 30px;
    color: var(--muted);
  }
  .row-trigger::after {
    content: '';
    position: absolute;
    inset: 0;
  }
  .row-trigger:focus-visible {
    outline: none;
  }
  .row-trigger:focus-visible::after {
    outline: 2px solid var(--green);
    outline-offset: -3px;
    border-radius: 6px;
  }
  .row-trigger[aria-expanded='true'] svg {
    transform: rotate(180deg);
    color: var(--green);
  }
  .directory.filtered .paper-subject {
    display: none;
  }
}
@media (max-width: 710px) {
  .shelf-tools {
    margin-bottom: 12px;
    gap: 8px;
  }
  .shelf-tools > div:first-child {
    gap: 8px;
    width: 100%;
  }
  .shelf-tools .course-menu {
    flex: 1;
    min-width: 90px;
    max-width: none;
  }
  .shelf-tools select {
    font-size: 13px;
    padding: 8px;
  }
  .views button {
    font-size: 13px;
    gap: 4px;
    padding: 7px 9px;
  }
  .extras:not(:empty) {
    width: 100%;
    justify-content: space-between;
  }
  .extras :deep(.link) {
    font-size: 13px;
    min-height: 32px;
    gap: 5px;
  }
  .list-view .paper-list .paper {
    grid-template-columns: 34px minmax(0, 1fr) auto;
    grid-template-rows: auto auto;
    gap: 4px 10px;
    padding: 13px 12px;
  }
  .list-view .paper-top {
    display: contents;
  }
  .list-view .tile {
    grid-column: 1;
    grid-row: 1/3;
    width: 34px;
    height: 34px;
  }
  .list-view .paper-name {
    grid-column: 2;
    grid-row: 1;
  }
  .list-view .progress-cell {
    grid-column: 2;
    grid-row: 2;
    min-width: 0;
  }
  .list-view .paper-foot {
    grid-column: 3;
    grid-row: 1/3;
  }
  .list-view .progress-cell .micro {
    flex-wrap: wrap;
    font-size: 12px;
    line-height: 1.45;
    gap: 2px 5px;
    font-variant-numeric: tabular-nums;
  }
  .list-view .progress-cell .track {
    margin-top: 5px;
    height: 4px;
  }
  .list-view.filtered .paper-subject,
  .list-view .paper-foot .detail-link {
    display: none;
  }
  .list-view .paper-top .mobile-flag {
    display: block;
  }
  .paper-title svg {
    display: block;
    width: 14px;
    height: 14px;
    color: var(--muted);
  }
  .paper-top h3 {
    font-size: 15px;
  }
  .paper-name small {
    font-size: 12px;
  }
  .list-view .paper-foot .icon-btn {
    width: 30px;
  }
  .list-view .paper-foot button {
    min-height: 36px;
  }
}
@media (max-width: 470px) {
  .views svg {
    display: none;
  }
  .directory .paper-list .columns {
    grid-template-columns: minmax(0, 1fr) 42px 42px 48px 18px;
    gap: 5px;
    padding: 9px 11px;
  }
  .sort-row button {
    gap: 2px;
  }
  .sort-row button,
  .value {
    font-size: 12px;
  }
  .list-view .paper-foot button {
    padding: 6px 8px;
  }
  .list-view .paper-foot .icon-btn {
    padding: 0;
  }
  .paper-top h3,
  .directory .paper-top h3 {
    font-size: 14px;
  }
}
@media (max-width: 425px) {
  .list-view .paper-list .paper {
    grid-template-columns: minmax(0, 1fr) auto;
    column-gap: 8px;
  }
  .list-view .tile {
    display: none;
  }
  .list-view .paper-name,
  .list-view .progress-cell {
    grid-column: 1;
  }
  .list-view .paper-foot {
    grid-column: 2;
  }
  .list-view .paper-list .paper-foot button:not(.icon-btn) {
    padding-inline: 5px;
    font-size: 12px;
  }
}
@media (max-width: 355px) {
  .directory .paper-list .columns {
    padding-inline: 8px;
    gap: 3px;
    grid-template-columns: minmax(0, 1fr) 38px 38px 40px 16px;
  }
  .sort-row button svg {
    width: 10px;
  }
  .directory .paper-list .expanded .paper-foot {
    gap: 4px;
  }
  .directory .paper-foot button {
    padding-inline: 6px;
  }
  .views button {
    padding-inline: 6px;
  }
  .list-view .paper-list .paper {
    padding-inline: 8px;
  }
}
</style>
