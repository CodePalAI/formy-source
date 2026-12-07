<template>
  <section
    :id="FORM_101_PACKET_ANCHOR"
    :aria-labelledby="headingId"
    class="scroll-mt-24 rounded-2xl border border-brand-100 bg-brand-50/40 p-5 text-start sm:p-8"
    data-testid="form-101-employer-packet"
  >
    <h2
      :id="headingId"
      class="text-xl font-bold tracking-tight text-balance text-neutral-900 sm:text-2xl"
    >
      {{ packet.heading }}
    </h2>
    <p class="mt-3 max-w-prose text-base leading-7 text-neutral-700">
      {{ packet.intro }}
    </p>

    <div
      :id="FORM_101_ROUTES_ANCHOR"
      class="mt-8 scroll-mt-24"
      data-testid="form-101-employer-routes"
    >
      <h3 class="text-lg font-bold text-neutral-900">
        {{ routes.heading }}
      </h3>
      <div
        class="mt-4 overflow-x-auto rounded-xl border border-brand-100 bg-white"
        tabindex="0"
        role="region"
        :aria-label="routes.caption"
      >
        <table class="w-full min-w-[34rem] border-collapse text-sm">
          <caption class="sr-only">
            {{ routes.caption }}
          </caption>
          <thead class="bg-brand-50/60 text-neutral-700">
            <tr>
              <th
                v-for="header in routes.headers"
                :key="header"
                scope="col"
                class="border-b border-brand-100 p-3 text-start font-semibold"
              >
                {{ header }}
              </th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="row in routes.rows"
              :key="row[0]"
              class="border-b border-brand-100 align-top last:border-b-0"
            >
              <th
                scope="row"
                class="p-3 text-start font-semibold text-neutral-900"
              >
                {{ row[0] }}
              </th>
              <td class="p-3 leading-6 text-neutral-700">
                {{ row[1] }}
              </td>
              <td class="p-3 leading-6 text-neutral-700">
                {{ row[2] }}
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <p class="mt-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm font-medium leading-6 text-amber-900">
        {{ routes.consequence }}
      </p>
      <p class="mt-3 text-sm leading-6 text-neutral-700">
        {{ routes.formyStatus }}
      </p>
      <h4 class="mt-5 text-base font-semibold text-neutral-900">
        {{ routes.checksTitle }}
      </h4>
      <ul class="mt-2 list-disc space-y-2 ps-5 text-sm leading-6 text-neutral-700 marker:text-brand-400">
        <li
          v-for="check in routes.checks"
          :key="check"
        >
          {{ check }}
        </li>
      </ul>
      <p class="mt-4 text-sm leading-6 text-neutral-700">
        {{ routes.freshness }}
      </p>
      <p class="mt-3 text-sm font-semibold text-neutral-800">
        {{ routes.sourcesLead }}
      </p>
      <ul class="mt-1 space-y-1 text-sm leading-6 text-neutral-600">
        <li
          v-for="source in routes.sources"
          :key="source.url"
        >
          <a
            :href="source.url"
            target="_blank"
            rel="noopener"
            class="font-medium text-brand-700 underline underline-offset-4 hover:text-brand-800"
          >{{ source.label }}</a>
          <span>, {{ source.note }}</span>
        </li>
      </ul>
    </div>

    <h3 class="mt-8 text-lg font-bold text-neutral-900">
      {{ packet.itemsHeading }}
    </h3>
    <ul class="mt-4 divide-y divide-brand-100 overflow-hidden rounded-xl border border-brand-100 bg-white/70">
      <li
        v-for="item in packet.items"
        :key="item.slug"
        class="relative flex flex-col gap-2 px-4 py-4 transition-colors hover:bg-white sm:flex-row sm:items-center sm:gap-6 sm:px-5"
      >
        <div class="min-w-0 flex-1">
          <TrackClick
            name="form101_employer_packet_clicked"
            :properties="{ template: item.slug }"
          >
            <NuxtLink
              :to="{ path: `/templates/${item.slug}`, state: { ref: FORM_101_PACKET_REF } }"
              class="font-semibold text-neutral-900 underline-offset-4 hover:text-brand-700 hover:underline focus-visible:!outline-none focus-visible:!shadow-none after:absolute after:inset-0 in-[li:first-child]:after:rounded-t-xl in-[li:last-child]:after:rounded-b-xl focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-(--color-focus-ring)"
            >
              {{ item.title }}
            </NuxtLink>
          </TrackClick>
          <p class="mt-1 text-sm leading-6 text-neutral-600">
            {{ item.description }}
          </p>
        </div>
        <div class="flex shrink-0 items-center justify-between gap-3 sm:justify-end">
          <span
            :class="[
              'inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold',
              item.signed
                ? 'border-brand-200 bg-brand-50 text-brand-800'
                : 'border-neutral-200 bg-white text-neutral-700',
            ]"
          >
            {{ item.signature }}
          </span>
          <UIcon
            name="i-heroicons-chevron-left-20-solid"
            class="h-5 w-5 shrink-0 text-brand-600 ltr:rotate-180"
            aria-hidden="true"
          />
        </div>
      </li>
    </ul>

    <div
      :id="FORM_101_SEND_ALL_ANCHOR"
      class="mt-8 scroll-mt-24"
      data-testid="form-101-send-all"
    >
      <h3 class="text-lg font-bold text-neutral-900">
        {{ sendAll.heading }}
      </h3>
      <p class="mt-3 max-w-prose text-base leading-7 text-neutral-700">
        {{ sendAll.lead }}
      </p>
      <dl class="mt-5 grid gap-4 sm:grid-cols-2">
        <div
          v-for="fact in sendAll.facts"
          :key="fact.term"
          class="rounded-xl border border-brand-100 bg-white p-4"
        >
          <dt class="text-sm font-semibold text-neutral-900">
            {{ fact.term }}
          </dt>
          <dd class="mt-1 text-sm leading-6 text-neutral-700">
            {{ fact.detail }}
          </dd>
        </div>
      </dl>
      <ul class="mt-5 space-y-2 text-sm leading-6 text-neutral-700">
        <li
          v-for="link in sendAll.links"
          :key="link.path"
        >
          {{ link.lead }}
          <NuxtLink
            :to="{ path: link.path, hash: link.hash, state: { ref: FORM_101_PACKET_REF } }"
            class="font-semibold text-brand-700 underline underline-offset-4 hover:text-brand-800"
          >
            {{ link.label }}
          </NuxtLink>
        </li>
      </ul>
    </div>

    <p class="mt-6 text-sm leading-6 text-neutral-600">
      {{ packet.boundary }}
      <NuxtLink
        :to="{ path: packet.allTemplates.path, state: { ref: FORM_101_PACKET_REF } }"
        class="font-semibold text-brand-700 underline underline-offset-4 hover:text-brand-800"
      >
        {{ packet.allTemplates.label }}
      </NuxtLink>
    </p>
  </section>
</template>

<script setup>
import TrackClick from '~/components/global/TrackClick.vue'
import {
  FORM_101_PACKET_ANCHOR,
  FORM_101_PACKET_REF,
  FORM_101_ROUTES_ANCHOR,
  FORM_101_SEND_ALL_ANCHOR,
  form101EmployerPacket as packet,
} from '~/data/seo/form-101-employer-packet.js'

const headingId = `${FORM_101_PACKET_ANCHOR}-heading`
const routes = packet.routes
const sendAll = packet.sendAll

// On an in-app link to `/templates/form-101#form-101-employer-packet` (or one
// of its two sub-anchors) the router tries to scroll before the template has
// loaded, so this section does not exist yet. Scroll once it mounts; a
// server-rendered load is unaffected.
const route = useRoute()
const OWN_ANCHORS = [FORM_101_PACKET_ANCHOR, FORM_101_ROUTES_ANCHOR, FORM_101_SEND_ALL_ANCHOR]
onMounted(() => {
  const target = OWN_ANCHORS.find(anchor => route.hash === `#${anchor}`)
  if (!target) return
  nextTick(() => document.getElementById(target)?.scrollIntoView({ block: 'start' }))
})
</script>
