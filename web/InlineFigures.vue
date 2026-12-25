<script setup lang="ts">
import { computed } from 'vue'
import { isFigure, type Figures } from './model.ts'
const props = defineProps<{ text: string; figures?: Figures }>()
const parts = computed(() =>
  props.text.split(/(〔图\d+〕)/g).map((text) => {
    const figure = props.figures?.[text]
    // Also check imported drafts and backups. Never load a remote URL from a question.
    if (isFigure(figure))
      return { text, src: figure.src, width: figure.em ? figure.em + 'em' : undefined }
    return { text }
  }),
)
</script>

<template>
  <template v-if="!figures">{{ text }}</template>
  <template v-for="(part, i) in parts" v-else :key="i">
    <img
      v-if="part.src"
      :src="part.src"
      :alt="part.text"
      :style="{ width: part.width }"
      loading="lazy"
    />
    <template v-else>{{ part.text }}</template>
  </template>
</template>

<style scoped>
img {
  display: inline-block;
  max-width: 100%;
  height: auto;
  vertical-align: middle;
  background: white;
  margin: 0.12em 0.1em;
  border-radius: 3px;
}
</style>
