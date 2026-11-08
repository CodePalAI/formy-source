<template>
  <figure class="rounded-2xl bg-ink-50 p-4">
    <div class="rounded-xl border border-ink-200 bg-white p-4">
      <p class="text-[0.9375rem] font-semibold text-ink-900">
        דנה כהן
        <span class="font-normal text-ink-600">· הזמנה <bdi dir="ltr">#1042</bdi> · <bdi dir="ltr">₪189</bdi></span>
      </p>
      <p class="mt-0.5 text-[0.8125rem] text-ink-600">
        הסכם השתתפות בסדנה · לחתימה
      </p>
      <CashCowOrderTrail
        class="mt-4"
        mode="sign"
        status="sent"
        :steps="steps"
        :now="now"
        label="לדוגמה: מה קרה עם ההזמנה של דנה"
      />
    </div>
    <figcaption class="mt-3 text-center text-[0.75rem] text-ink-500">
      לדוגמה: כך תראו כל הזמנה בלשונית "פעילות"
    </figcaption>
  </figure>
</template>

<script setup>
import CashCowOrderTrail from './CashCowOrderTrail.vue'

// A fixed afternoon, so the example reads the same every time.
const now = new Date(2026, 2, 3, 18, 0)
const at = (hours, minutes) => new Date(2026, 2, 3, hours, minutes).toISOString()

const steps = {
  received_at: at(14, 2),
  sent_at: at(14, 2),
  opened_at: at(14, 20),
  completed_at: at(14, 31),
  completed_on_store: false,
}
</script>
