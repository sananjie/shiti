import { ref } from 'vue'
import { preference, prefer } from './preferences.ts'

export const autoCollect = ref(preference('mistakes') !== 'manual')
export function switchCollection() {
  autoCollect.value = !autoCollect.value
  prefer('mistakes', autoCollect.value ? 'auto' : 'manual')
}
