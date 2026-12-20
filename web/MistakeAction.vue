<script setup lang="ts">
import { ref } from 'vue'
import { db } from './db.ts'
import type { Question } from './model.ts'
import { autoCollect, switchCollection } from './mistakes.ts'
const props = defineProps<{ q: Question; included: boolean; settings?: boolean }>()
const emit = defineEmits<{ refresh: [message: string] }>()
const busy = ref(false)
async function toggle() {
  busy.value = true
  try {
    const next = !props.included
    if (!(await db.questions.update(props.q.id, { inMistakes: next }))) throw Error()
    emit('refresh', next ? '已加入错题本' : '已移出错题本，作答记录已保留')
  } catch {
    emit('refresh', '未能更新错题本，请重试')
  } finally {
    busy.value = false
  }
}
</script>
<template>
  <div class="row wrap">
    <small v-if="included">已收录到错题本</small>
    <button class="link" :disabled="busy" @click="toggle">
      {{ included ? '移出错题本' : '加入错题本' }}
    </button>
    <button v-if="settings" class="link" @click="switchCollection">
      {{ autoCollect ? '改为手动收录' : '改为自动收录' }}
    </button>
  </div>
</template>
