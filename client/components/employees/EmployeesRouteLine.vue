<template>
  <ol
    class="emp-route"
    :data-orientation="orientation"
    :data-size="size"
    :aria-label="ariaLabel || summaryText"
  >
    <li
      v-for="(station, i) in stations"
      :key="station.id ?? station.index"
      class="emp-route__stop"
      :data-linked="isLinked(i) ? 'true' : null"
      :data-last="i === stations.length - 1 ? 'true' : null"
      :title="orientation === 'horizontal' ? stationLabel(station) : null"
    >
      <span class="emp-route__mark">
        <EmployeesStation
          :index="station.index"
          :state="station.state"
          :size="stationSize"
          :current="currentId != null && station.id === currentId"
        />
      </span>
      <span
        v-if="orientation === 'horizontal' || !$slots.station"
        class="sr-only"
      >{{ stationLabel(station) }}</span>
      <div
        v-if="orientation === 'vertical' && $slots.station"
        class="emp-route__body"
      >
        <slot
          name="station"
          :station="station"
          :position="i"
          :label="stationLabel(station)"
        />
      </div>
    </li>
  </ol>
</template>

<script setup>
/**
 * A hire's route: their documents as index-numbered stations on one track.
 * The same geometry runs through the console (a compact horizontal line in
 * each register row), the employee file (a vertical spine) and the hire's
 * portal (the vertical checklist). Track segments between two finished
 * stations turn green, so progress reads along the line without a bar.
 *
 * Vertical mode renders each station's content from the `station` slot;
 * horizontal mode names every station for screen readers itself.
 */
import { computed } from 'vue'
import EmployeesStation from '~/components/employees/EmployeesStation.vue'
import { isItemDone, routeProgress } from '~/lib/employees/status'

const props = defineProps({
  stations: { type: Array, default: () => [] },
  orientation: { type: String, default: 'horizontal' },
  size: { type: String, default: null },
  currentId: { type: [Number, String], default: null },
  ariaLabel: { type: String, default: null },
})

const { t } = useI18n()

const stationSize = computed(() => props.size ?? (props.orientation === 'horizontal' ? 'sm' : 'md'))

const progress = computed(() => routeProgress(props.stations))
const summaryText = computed(() => `${t('employees.route.label')}: ${t('employees.route.summary', progress.value)}`)

const isLinked = (i) => {
  const here = props.stations[i]
  const next = props.stations[i + 1]
  return Boolean(here && next && isItemDone(here.state) && isItemDone(next.state))
}

const stationLabel = (station) => t('employees.route.station', {
  index: station.index,
  name: station.name ?? '',
  state: t(`employees.item_state.${station.state ?? 'missing'}`),
})
</script>

<style scoped>
.emp-route {
  --route-gap: 6px;
  --route-track: var(--color-ink-200);
  --route-track-done: var(--color-state-done);
  display: flex;
  margin: 0;
  padding: 0;
  list-style: none;
}

.emp-route[data-orientation='horizontal'] {
  flex-direction: row;
  align-items: center;
  gap: var(--route-gap);
}

.emp-route[data-orientation='horizontal'] .emp-route__stop {
  position: relative;
  display: inline-flex;
}

/* The track between two stations: 2px, drawn from the station's inline end
 * to the next one, so it follows the reading direction in RTL and LTR. */
.emp-route[data-orientation='horizontal'] .emp-route__stop:not([data-last])::after {
  content: '';
  position: absolute;
  inset-block-start: calc(50% - 1px);
  inset-inline-start: 100%;
  inline-size: var(--route-gap);
  block-size: 2px;
  background: var(--route-track);
  transition: background-color var(--dur-slow) var(--ease-out);
}

.emp-route[data-orientation='horizontal'] .emp-route__stop[data-linked]::after {
  background: var(--route-track-done);
}

.emp-route[data-orientation='vertical'] {
  flex-direction: column;
}

.emp-route[data-orientation='vertical'] .emp-route__stop {
  position: relative;
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  column-gap: 14px;
  align-items: start;
}

.emp-route[data-orientation='vertical'][data-size='lg'] .emp-route__stop {
  column-gap: 16px;
}

.emp-route[data-orientation='vertical'] .emp-route__mark {
  position: relative;
  display: flex;
  justify-content: center;
  align-self: stretch;
  padding-block: var(--route-mark-pad, 14px);
}

/* The vertical track runs from below this station's mark to the next row. */
.emp-route[data-orientation='vertical'] .emp-route__stop:not([data-last]) .emp-route__mark::after {
  content: '';
  position: absolute;
  inset-block-start: calc(var(--route-mark-pad, 14px) + var(--route-mark-size, 30px) + 4px);
  inset-block-end: calc(-1 * var(--route-mark-pad, 14px) + 4px);
  inset-inline-start: calc(50% - 1px);
  inline-size: 2px;
  border-radius: var(--radius-full);
  background: var(--route-track);
  transition: background-color var(--dur-slow) var(--ease-out);
}

.emp-route[data-orientation='vertical'] .emp-route__stop[data-linked] .emp-route__mark::after {
  background: var(--route-track-done);
}

.emp-route[data-orientation='vertical'][data-size='sm'] {
  --route-mark-size: 26px;
}

.emp-route[data-orientation='vertical'][data-size='lg'] {
  --route-mark-size: 40px;
}

.emp-route__body {
  min-inline-size: 0;
}

@media (prefers-contrast: more) {
  .emp-route {
    --route-track: var(--color-ink-500);
  }
}
</style>
