<template>
  <aside
    v-if="mention"
    class="rounded-lg border border-ink-100 bg-white p-5 sm:p-6"
    :aria-labelledby="headingId"
    data-testid="signing-report-mention"
  >
    <p
      :id="headingId"
      class="text-sm font-semibold text-ink-900"
    >
      {{ mention.title }}
    </p>
    <p class="mt-2 max-w-[68ch] text-base leading-7 text-ink-700">
      {{ mention.text }}
    </p>
    <NuxtLink
      :to="mention.to"
      class="mt-3 inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-brand-700 underline decoration-brand-200 underline-offset-4 hover:decoration-brand-700"
    >
      לדוח המלא, עם השיטה והנתונים
      <UIcon
        name="i-lucide-arrow-left"
        class="size-4"
        aria-hidden="true"
      />
    </NuxtLink>
  </aside>
</template>

<script setup>
// A link to the newest published signing report from a page about signing
// (features, guides, blog posts, templates), with one of its findings as a
// self-contained sentence. Renders nothing until a report is published
// (data/reports/index.js), so the pages that carry it need no change when it
// is; the publishing commit lights every one of them at once.
import { computed, useId } from 'vue'
import { publishedReports } from '~/data/reports/index.js'
import { periodWithPrefix, reportFindings, reportPath } from '~/lib/reports/signing-report.js'

const props = defineProps({
  // The findings to prefer, in order (lib/reports/signing-report.js ids);
  // the first published one is quoted, else the report's own lead.
  prefer: { type: Array, default: () => [] },
})

const headingId = `report-mention-${useId()}`

const mention = computed(() => {
  const report = [...publishedReports()].sort((a, b) => b.dataset.period.to_exclusive.localeCompare(a.dataset.period.to_exclusive))[0]
  if (!report) return null
  const findings = reportFindings(report.dataset)
  const finding = props.prefer.map((id) => findings.find((item) => item.id === id)).find(Boolean)
    ?? findings.find((item) => item.id !== 'finding-signatures')
    ?? findings[0]
  return {
    title: `מהנתונים של Formy ${periodWithPrefix('ל', report.dataset.period)}`,
    text: finding.text,
    to: `${reportPath(report.dataset.slug)}#${finding.id}`,
  }
})
</script>
