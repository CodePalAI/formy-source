<template>
  <NuxtLink
    :to="to"
    class="lp-primary-btn group inline-flex min-h-11 max-w-full items-center justify-center gap-2 whitespace-nowrap rounded-full bg-brand-gradient-strong px-6 py-3 text-base font-semibold text-white shadow-glow-brand t-default hover:shadow-lg hover:brightness-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-brand-500 sm:px-7 sm:py-3.5"
  >
    <span class="lp-primary-btn-sheen" aria-hidden="true" />
    <span class="relative truncate">{{ label }}</span>
    <LandingIcon
      name="arrowLeft"
      class="relative h-[18px] w-[18px] t-fast group-hover:-translate-x-1"
      stroke-width="2.2"
    />
  </NuxtLink>
</template>

<script setup>
defineProps({
  to: { type: [String, Object], required: true },
  label: { type: String, required: true },
})
</script>

<style scoped>
.lp-primary-btn {
  position: relative;
  overflow: hidden;
  isolation: isolate;
}

/* One slow diagonal light sweep across the button, ~every 6s. It is the only
 * looping motion above the fold, so it draws the eye to the primary action
 * without competing with the in-card assembly demo next to it. Composited
 * (transform only) and killed by the global reduced-motion guard. */
.lp-primary-btn-sheen {
  position: absolute;
  inset-block: -60%;
  inset-inline-start: -40%;
  width: 35%;
  background: linear-gradient(
    100deg,
    rgba(255, 255, 255, 0) 0%,
    rgba(255, 255, 255, 0.42) 50%,
    rgba(255, 255, 255, 0) 100%
  );
  transform: translateX(0) rotate(12deg);
  animation: lp-primary-sheen 6s cubic-bezier(0.4, 0, 0.2, 1) 1.6s infinite;
  pointer-events: none;
}

@keyframes lp-primary-sheen {
  0%, 62% { transform: translateX(0) rotate(12deg); }
  86%, 100% { transform: translateX(-420%) rotate(12deg); }
}

[dir='ltr'] .lp-primary-btn-sheen {
  animation-name: lp-primary-sheen-ltr;
}

@keyframes lp-primary-sheen-ltr {
  0%, 62% { transform: translateX(0) rotate(-12deg); }
  86%, 100% { transform: translateX(420%) rotate(-12deg); }
}

@media (prefers-reduced-motion: reduce) {
  .lp-primary-btn-sheen { display: none; }
}

@media (min-width: 1024px) and (max-height: 860px) {
  .lp-primary-btn {
    gap: 0.4rem;
    padding: 0.7rem 1.35rem;
    font-size: 0.9rem;
  }

  .lp-primary-btn :deep(svg) {
    width: 1rem;
    height: 1rem;
  }
}
</style>
