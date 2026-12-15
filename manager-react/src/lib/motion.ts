export const prefersReducedMotion = () =>
  typeof window !== 'undefined' &&
  window.matchMedia('(prefers-reduced-motion: reduce)').matches

export const getScrollBehavior = (
  behavior: ScrollBehavior = 'smooth',
): ScrollBehavior => (prefersReducedMotion() ? 'auto' : behavior)
