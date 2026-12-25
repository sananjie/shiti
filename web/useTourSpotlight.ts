import { nextTick, ref, watch, type Ref } from 'vue'

type Stage = { target: string; interact?: string; trigger?: string }
type Actions = { next: () => void; previous: () => void; skip: () => void }
const clamp = (n: number, low: number, high: number) => Math.max(low, Math.min(high, n))

// The frame follows live controls, including lazy PDF fragments and resized ink tools.
export function useTourSpotlight(
  card: Ref<HTMLElement | undefined>,
  stage: Ref<Stage | null>,
  actions: Actions,
) {
  const frame = ref<Record<string, string>>()
  const placement = ref<Record<string, string>>({ visibility: 'hidden' })
  const side = ref('')
  const arrow = ref<Record<string, string>>({})
  watch(
    [card, () => stage.value?.target],
    ([panel, selector], _, cleanup) => {
      if (!panel || !selector) {
        frame.value = undefined
        placement.value = { visibility: 'hidden' }
        return
      }
      const targets = [...document.querySelectorAll<HTMLElement>(selector)]
      const margin = 12,
        gap = 17,
        pad = 6
      let pending = 0
      function place(reveal: boolean) {
        const w = document.documentElement.clientWidth
        const h = window.innerHeight
        const { width, height } = panel!.getBoundingClientRect()
        const boxes = targets.map((t) => t.getBoundingClientRect()).filter((r) => r.width && r.height)
        if (!boxes.length) {
          frame.value = undefined
          side.value = ''
          placement.value = { left: (w - width) / 2 + 'px', top: (h - height) / 2 + 'px' }
          return
        }
        const left = Math.max(3, Math.min(...boxes.map((r) => r.left)) - pad)
        const right = Math.min(w - 3, Math.max(...boxes.map((r) => r.right)) + pad)
        let top = Math.min(...boxes.map((r) => r.top)) - pad
        let bottom = Math.max(...boxes.map((r) => r.bottom)) + pad
        const beside =
          right + gap + width <= w - margin ? 'right' : left - gap - width >= margin ? 'left' : ''
        const need = height + gap + margin
        if (
          reveal &&
          (top < margin || bottom > h - margin || (!beside && top < need && bottom > h - need))
        ) {
          const available = beside ? h : h - height - gap
          const y = clamp((available - (bottom - top)) / 2, margin, h / 3)
          const before = window.scrollY
          window.scrollTo(0, Math.max(0, before + top - y))
          const delta = window.scrollY - before
          top -= delta
          bottom -= delta
        }
        const cx = (left + right) / 2,
          cy = (top + bottom) / 2
        const below = bottom <= h - need || (top < need && cy < h / 2)
        side.value = beside || (below ? 'bottom' : 'top')
        const x = clamp(
          beside ? (beside === 'right' ? right + gap : left - gap - width) : cx - width / 2,
          margin,
          w - margin - width,
        )
        const y = clamp(
          beside ? cy - height / 2 : below ? bottom + gap : top - gap - height,
          margin,
          h - margin - height,
        )
        frame.value = {
          left: left + 'px',
          top: top + 'px',
          width: right - left + 'px',
          height: bottom - top + 'px',
        }
        placement.value = { left: x + 'px', top: y + 'px' }
        arrow.value = beside
          ? { top: clamp(cy - y, 22, height - 22) + 'px' }
          : { left: clamp(cx - x, 22, width - 22) + 'px' }
      }
      function update() {
        if (!pending)
          pending = window.requestAnimationFrame(() => {
            pending = 0
            place(false)
          })
      }
      function realign() {
        place(true)
      }

      // Only the highlighted action and guide controls accept input. Scrolling and
      // drawing inside the hole still use the browser's native touch handling.
      function allowed(el: Element) {
        const target = stage.value?.interact
        return panel!.contains(el) || (target && el.closest(target))
      }
      // Chrome can suppress the click immediately after a fast ink stroke.
      // Accept a tap released on the same Done button, never a drag away from it.
      function finishInk(e: TouchEvent) {
        const button = e.target instanceof Element && e.target.closest('[data-tour-done]')
        if (!button || !allowed(button) || e.touches.length || e.changedTouches.length !== 1) return
        const { clientX, clientY } = e.changedTouches[0]
        if (!button.contains(document.elementFromPoint(clientX, clientY))) return
        e.preventDefault()
        actions.next()
      }
      function guard(e: Event) {
        const el = e.target
        if (!(el instanceof Element) || panel!.contains(el)) return
        if (allowed(el)) {
          if (e.type === 'click' && el.closest('[data-tour-done]')) actions.next()
          return
        }
        e.preventDefault()
        e.stopPropagation()
        const trigger = stage.value?.trigger
        if (e.type === 'click' && trigger && el.closest(trigger)) actions.next()
      }
      function keys(e: KeyboardEvent) {
        if (e.altKey || e.ctrlKey || e.metaKey) return
        if (e.key === 'Escape') actions.skip()
        else if (e.key === 'ArrowRight' && panel!.contains(document.activeElement)) actions.next()
        else if (e.key === 'ArrowLeft' && panel!.contains(document.activeElement)) actions.previous()
        else if (e.key === 'Tab') {
          const buttons = [
            ...document.querySelectorAll<HTMLElement>(
              'button:not(:disabled),input:not(:disabled),select,a[href]',
            ),
          ].filter((el) => allowed(el) && el.getClientRects().length)
          if (!buttons.length) return
          const i = buttons.indexOf(document.activeElement as HTMLElement)
          const n =
            i < 0
              ? e.shiftKey
                ? buttons.length - 1
                : 0
              : (i + (e.shiftKey ? -1 : 1) + buttons.length) % buttons.length
          buttons[n].focus({ preventScroll: true })
        } else return
        e.preventDefault()
      }
      realign()
      // Wait for the initial hidden placement to be replaced before taking focus.
      nextTick(() => panel.focus({ preventScroll: true }))
      const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(realign) : null
      observer?.observe(panel)
      for (const node of targets) {
        observer?.observe(node)
        node.addEventListener('touchend', finishInk, { passive: false })
      }
      window.addEventListener('scroll', update, { passive: true })
      window.addEventListener('resize', realign)
      document.addEventListener('keydown', keys, true)
      const events = ['pointerdown', 'click', 'dblclick']
      for (const type of events) document.addEventListener(type, guard, true)
      cleanup(() => {
        if (pending) window.cancelAnimationFrame(pending)
        observer?.disconnect()
        for (const node of targets) node.removeEventListener('touchend', finishInk)
        window.removeEventListener('scroll', update)
        window.removeEventListener('resize', realign)
        document.removeEventListener('keydown', keys, true)
        for (const type of events) document.removeEventListener(type, guard, true)
      })
    },
    { flush: 'post' },
  )
  return { frame, placement, side, arrow }
}
