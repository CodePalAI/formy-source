<template>
  <div
    v-if="user.active_license"
    class="rounded-xl border border-ink-100 bg-white p-5 sm:p-6"
  >
    <div class="w-auto flex flex-col items-center">
      <img
        src="/img/appsumo/as-taco-white-bg.png"
        class="max-w-[60px]"
        width="60"
        height="60"
        loading="lazy"
        alt=""
      >

      <img
        src="/img/appsumo/as-Select-dark.png"
        class="max-w-[150px]"
        width="150"
        height="13"
        loading="lazy"
        alt="AppSumo Select"
      >
    </div>
    <p class="mt-6">
      {{ $t('vendor.appsumo.billing.active_license', { tier: licenseTier }) }}
    </p>
    <ul class="list-disc ps-5 mt-4">
      <li>
        {{ $t('vendor.appsumo.billing.form_quantity') }}:
        <span class="font-semibold">{{ tierFeatures.form_quantity }}</span>
      </li>
      <li>
        {{ $t('vendor.appsumo.billing.custom_domains') }}:
        <span class="font-semibold">{{ tierFeatures.domain_names }}</span>
      </li>
      <li>
        {{ $t('vendor.appsumo.billing.file_upload_size') }}:
        <span class="font-semibold">{{ tierFeatures.file_upload_size }}</span>
      </li>
      <li>
        {{ $t('vendor.appsumo.billing.users_limit') }}:
        <span class="font-semibold">{{ tierFeatures.users }}</span>
      </li>
    </ul>
    <div class="w-max">
      <UButton
        variant="outline"
        color="neutral"
        class="mt-4 min-h-11"
        href="https://appsumo.com/account/products/"
        target="_blank"
        rel="noopener noreferrer"
        :label="$t('vendor.appsumo.billing.manage')"
      />
    </div>
  </div>
</template>

<script>
import { computed } from "vue"

export default {
  name: "AppSumoBilling",

  setup() {
          return {
        user: computed(() => useAuth().user().data.value),
      }
  },

  data() {
    return {}
  },

  computed: {
    licenseTier() {
      return this.user?.active_license?.meta?.tier
    },
    tierFeatures() {
      if (!this.licenseTier) return {}
      const unlimited = this.$t('vendor.appsumo.billing.unlimited')

      return {
        1: {
          form_quantity: unlimited,
          file_upload_size: "25MB",
          domain_names: "5",
          users: 1
        },
        2: {
          form_quantity: unlimited,
          file_upload_size: "50MB",
          domain_names: "25",
          users: 5
        },
        3: {
          form_quantity: unlimited,
          file_upload_size: "75MB",
          domain_names: unlimited,
          users: 20
        },
      }[this.licenseTier]
    },
  },

  watch: {},

  mounted() {},

  created() {},

  unmounted() {},

  methods: {},
}
</script>
