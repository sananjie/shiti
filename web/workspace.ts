// Only an explicit URL opts in to an independent workspace. A failed open never
// replaces the original database or silently switches to an empty one.
const requested =
  typeof window === 'undefined' ? null : new URLSearchParams(window.location.search).get('storage')
export const workspace = requested === 'files' || requested === 'temporary' ? requested : 'original'
export const workspaceName = { original: '原题库', files: '备用题库', temporary: '临时练习' }[workspace]
