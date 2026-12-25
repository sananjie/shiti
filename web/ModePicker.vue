<script setup lang="ts">
import { Lightbulb, ClipboardList, Check } from 'lucide-vue-next'
const minutes = defineModel<number>('minutes', { default: 0 })
const mode = defineModel<boolean>({ required: true })
</script>
<template>
  <div class="modes" role="group" aria-label="选择练习模式">
    <button :aria-pressed="!mode" @click="mode = false">
      <Lightbulb /><strong>即时反馈</strong><Check v-if="!mode" /><small
        >逐题提交，马上看答案与解析</small
      >
    </button>
    <button :aria-pressed="mode" @click="mode = true">
      <ClipboardList /><strong>沉浸刷题</strong><Check v-if="mode" /><small
        >自动存草稿，整卷交卷后判分</small
      >
    </button>
  </div>
  <div v-if="mode" class="split wrap">
    <label class="row"
      >整卷限时
      <select aria-label="整卷限时" v-model="minutes">
        <option :value="0">不限时</option>
        <option v-for="n in [5, 10, 15, 30, 45, 60, 90, 120, 150, 180]" :value="n" :key="n">
          {{ n }} 分钟
        </option>
      </select></label
    >
    <small v-if="minutes"
      >点「返回题库 → 暂停考试」可停表。直接关闭页面仍计时，超时后重新进入会自动交卷。</small
    >
  </div>
</template>
<style scoped>
.modes {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}
button {
  display: grid;
  grid-template-columns: auto 1fr auto;
  text-align: left;
  gap: 8px;
  padding: 16px;
  border: 1px solid var(--line);
  border-radius: var(--radius-lg);
  background: var(--surface-raised);
  color: var(--muted);
  align-content: start;
}
button[aria-pressed='true'] {
  color: var(--green);
  border-color: var(--green);
  background: var(--mint);
  box-shadow: inset 0 0 0 1px var(--green);
}
small {
  grid-column: 1/-1;
  line-height: 1.6;
}
strong {
  font-size: 16px;
}
@media (max-width: 530px) {
  .modes {
    grid-template-columns: 1fr;
  }
  button {
    padding: 12px;
  }
  small {
    grid-column: 2/-1;
  }
}
</style>
