<script setup lang="ts">
import type { Trace } from './study.ts'
import type { Question } from './model.ts'
import QuestionStem from './QuestionStem.vue'
import InkPad from './InkPad.vue'
defineProps<{ trace?: Trace; q: Question; show: string[]; title?: string; pair?: boolean }>()
</script>
<template>
  <div class="trace-content" v-if="pair || trace">
    <strong v-if="title">{{ title }}</strong>
    <QuestionStem
      v-if="pair && q.regions"
      :q="q"
      :overlays="show.includes('题面笔迹') ? trace?.overlays : undefined"
      :margins="show.includes('题面笔迹') ? trace?.margins : undefined"
    />
    <small v-if="!trace">本题未留记录</small>
    <template v-else>
      <div v-if="trace.given && (show.includes('作答') || show.includes('对错'))" class="row wrap">
        <span class="pre" v-if="show.includes('作答')"
          >{{ trace.result === undefined ? '未提交' : '作答' }} · {{ trace.given }}</span
        >
        <span
          v-if="show.includes('对错') && trace.result !== undefined"
          class="chip"
          :class="{ warning: trace.result === false }"
          >{{ trace.result === null ? '待核对' : trace.result ? '答对' : '答错' }}</span
        >
        <small v-if="show.includes('对错') && trace.key !== undefined && trace.key !== q.answer"
          >原判分已保留，当前参考答案有变动</small
        >
      </div>
      <div class="trace-note pre" v-if="show.includes('文字批注') && trace.note">
        <small>批注</small>{{ trace.note }}
      </div>
      <div class="pre" v-if="show.includes('文字草稿') && trace.text">
        <small>草稿</small>{{ trace.text }}
      </div>
      <InkPad
        v-if="show.includes('手写草稿') && trace.ink?.length"
        readonly
        :lines="trace.ink"
        :paper="trace.paper"
      />
    </template>
  </div>
</template>
<style scoped>
.trace-content {
  display: grid;
  gap: 10px;
  align-content: start;
  overflow-wrap: anywhere;
  min-width: 0;
}
.trace-content:empty {
  display: none;
}
.trace-content strong {
  font-size: 14px;
  color: var(--green);
}
.pre small {
  margin-right: 12px;
}
.trace-note {
  padding: 9px 12px;
  border-left: 3px solid var(--green);
  background: var(--mint);
}
</style>
