<script setup lang="ts">
import InlineFigures from './InlineFigures.vue'
import type { Question } from './model.ts'
import InkPad from './InkPad.vue'
import type { Stroke, Margins } from './study.ts'
const emit = defineEmits<{ draw: [lines: Stroke[][]]; expand: [margins: Margins[]] }>()
import Fragment from './Fragment.vue'
defineProps<{
  q: Question
  file?: File
  editable?: boolean
  overlays?: Stroke[][]
  margins?: Margins[]
}>()
</script>
<template>
  <div v-if="q.regions?.length && q.originalId" class="source-stem">
    <small
      >{{ q.section || q.kind }} · 原题 {{ q.sourceNo }} · 第
      {{ [...new Set(q.regions.map((r) => r.page))].join('、') }} 页</small
    >
    <InkPad
      v-for="(r, i) in q.regions"
      :key="q.id + '-' + i"
      overlay
      :readonly="!editable"
      :lines="overlays?.[i]"
      :margins="margins?.[i]"
      @expand="
        (m) =>
          emit(
            'expand',
            q.regions!.map((_, j): Margins => (j === i ? m : margins?.[j] || [0, 0])),
          )
      "
      @draw="
        (lines) =>
          emit(
            'draw',
            q.regions!.map((_, j) => (j === i ? lines : overlays?.[j] || [])),
          )
      "
    >
      <Fragment :id="q.originalId" :area="r" :file="file" />
    </InkPad>
  </div>
  <div v-else class="pre stem"><InlineFigures :text="q.stem" :figures="q.figures" /></div>
</template>
<style scoped>
.source-stem {
  display: grid;
  gap: 6px;
  min-width: 0;
}
</style>
