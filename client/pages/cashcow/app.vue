<template>
  <div
    ref="root"
    class="mx-auto w-full max-w-[73rem]"
  >
    <CashCowAppHeader
      :store="app.store.value"
      :connection="app.connection.value"
    />

    <div
      class="px-5 pb-12 pt-8 sm:px-8"
      :aria-busy="app.phase.value === 'booting'"
    >
      <div
        v-if="app.phase.value === 'booting'"
        class="grid gap-x-12 gap-y-6 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)]"
        aria-hidden="true"
      >
        <div class="grid content-start gap-4">
          <USkeleton class="h-9 w-4/5 rounded-lg" />
          <USkeleton class="h-5 w-full rounded-md" />
          <USkeleton class="h-5 w-3/4 rounded-md" />
          <USkeleton class="mt-6 h-12 w-48 rounded-lg" />
        </div>
        <USkeleton class="hidden aspect-[16/11] w-full rounded-[14px] lg:block" />
      </div>
      <p
        v-if="app.phase.value === 'booting'"
        class="sr-only"
        role="status"
      >
        טוענים את פרטי החנות…
      </p>

      <CashCowStatusPanel
        v-else-if="app.phase.value === 'error'"
        :code="app.errorCode.value"
        @retry="app.boot()"
      />

      <CashCowStatusPanel
        v-else-if="app.appState.value && !app.appState.value.available"
        code="unavailable"
        @retry="app.refresh()"
      />

      <CashCowConnectView
        v-else-if="!app.isLinked.value"
        :store="app.store.value"
        :link="link"
      />

      <CashCowConnectedView
        v-else
        :app="app"
        :connection="app.connection.value"
      />
    </div>
  </div>
</template>

<script setup>
import CashCowAppHeader from '~/components/cashcow/CashCowAppHeader.vue'
import CashCowStatusPanel from '~/components/cashcow/CashCowStatusPanel.vue'
import CashCowConnectView from '~/components/cashcow/CashCowConnectView.vue'
import CashCowConnectedView from '~/components/cashcow/CashCowConnectedView.vue'
import { useCashCowApp } from '~/composables/cashcow/useCashCowApp'
import { useCashCowLink } from '~/composables/cashcow/useCashCowLink'
import { startHostHeightSync } from '~/lib/cashcow/host-height'

/*
 * Formy inside CashCow's store admin ("תוספות ← פורמי").
 *
 * CashCow opens this page in an iframe with `?signed_request=`; everything the
 * page does after that runs on the store session the request is traded for.
 * See docs/cashcow-integration-runbook.md.
 */
definePageMeta({
  layout: 'cashcow',
})

useHead({
  title: 'Formy לחנות',
})

const app = useCashCowApp()
const link = useCashCowLink(app)
const root = ref(null)
let stopHeightSync = () => {}

onMounted(() => {
  stopHeightSync = startHostHeightSync(root.value)
  app.boot()
})

onBeforeUnmount(() => stopHeightSync())
</script>
