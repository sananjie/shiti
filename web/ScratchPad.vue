<script setup lang="ts">
import { ref, watch } from 'vue'
import { Maximize2, Minimize2 } from 'lucide-vue-next'
import InkPad from './InkPad.vue'
import { prefer, preference } from './preferences.ts'
import type { Trace } from './study.ts'
import type { Writing } from './db.ts'
const props = defineProps<{ trace?: Trace }>()
const emit = defineEmits<{ write: [p: Writing] }>()
const tabs = { text: '文字', ink: '手写', note: '批注' }
const tab = ref(preference('padTab', 'ink'))
const full = ref(false)
watch(tab, (v) => prefer('padTab', v))
function hasContent(k: keyof typeof tabs) {
  return k === 'ink' ? !!props.trace?.ink?.length : !!props.trace?.[k]?.trim()
}
</script>
<template>
  <section class="notepad stack" :class="{ full }" @keydown.esc="full = false">
    <div class="split wrap">
      <strong>草稿纸</strong>
      <div class="row">
        <div class="segments">
          <button
            v-for="(name, k) in tabs"
            :key="k"
            :aria-pressed="tab === k"
            :class="{ active: tab === k, filled: hasContent(k) }"
            @click="tab = k"
            :title="name + (hasContent(k) ? ' · 已有内容' : '')"
          >
            {{ name }}
          </button>
        </div>
        <button class="icon-btn" @click="full = !full" :aria-label="full ? '退出全屏' : '展开草稿纸'">
          <Minimize2 v-if="full" /><Maximize2 v-else />
        </button>
      </div>
    </div>
    <InkPad
      v-show="tab === 'ink'"
      :lines="trace?.ink"
      :paper="trace?.paper"
      @draw="
        (ink) =>
          emit('write', {
            ink,
            paper: trace?.paper || (preference('padPaper', '点阵') as Trace['paper']),
          })
      "
      @surface="(paper) => emit('write', { paper })"
    />
    <textarea
      v-show="tab === 'text'"
      rows="10"
      :value="trace?.text"
      aria-label="本题草稿纸"
      @input="emit('write', { text: ($event.target as HTMLTextAreaElement).value })"
    ></textarea>
    <label class="field" v-show="tab === 'note'"
      >本轮批注<textarea
        rows="6"
        :value="trace?.note"
        @input="emit('write', { note: ($event.target as HTMLTextAreaElement).value })"
        placeholder="标记思路或易错点…"
      ></textarea>
    </label>
  </section>
</template>
<style scoped>
.notepad {
  min-width: 0;
  gap: 10px;
}
.notepad.full {
  position: fixed;
  inset: 0;
  background: var(--surface, #fff);
  z-index: 90;
  padding: 20px max(5vw, calc((100vw - 1050px) / 2));
  overflow: auto;
  display: flex;
  flex-direction: column;
}
:global(html:has(.notepad.full)) {
  overflow: hidden;
}
:global([data-palette='夜间'] .notepad.full) {
  background: #192924;
}
:global([data-palette='纸张'] .notepad.full) {
  background: #fffaf0;
}
.full :deep(.ink-area) {
  max-width: min(100%, 90dvh);
  width: 100%;
  margin: auto;
}
.full textarea {
  flex: 1;
}
.notepad textarea {
  width: 100%;
  resize: vertical;
}
.segments button {
  padding: 5px 10px;
  font-size: 13px;
}
.segments .filled::after {
  content: '';
  width: 5px;
  height: 5px;
  background: var(--green);
  border-radius: 50%;
}
</style>
