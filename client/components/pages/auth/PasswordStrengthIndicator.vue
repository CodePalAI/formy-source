<template>
  <div class="auth-strength" :data-level="levelLabel">
    <div
      class="auth-strength-meter"
      role="progressbar"
      :aria-label="t('auth.register.password_strength')"
      :aria-valuenow="strengthPercentage"
      :aria-valuetext="strengthText"
      aria-valuemin="0"
      aria-valuemax="100"
    >
      <span
        v-for="segment in passwordRulesConfig.length"
        :key="segment"
        class="auth-strength-segment"
        :data-filled="segment <= metCount ? '' : null"
      />
    </div>

    <div class="auth-strength-row">
      <span class="auth-strength-word">
        {{ t('auth.register.password_strength') }}: {{ strengthText }}
      </span>
      <ul class="auth-strength-rules">
        <li
          v-for="rule in passwordRulesConfig"
          :key="rule.key"
          :class="passwordRules[rule.key] ? 'is-met' : null"
        >
          <UIcon
            :name="passwordRules[rule.key] ? 'i-heroicons-check-circle-20-solid' : 'i-heroicons-minus-circle'"
            class="size-3.5 shrink-0"
            aria-hidden="true"
          />
          <span>{{ rule.message }}</span>
        </li>
      </ul>
    </div>
  </div>
</template>

<script setup>
const { t } = useI18n()

// Props
const props = defineProps({
  password: {
    type: String,
    default: ''
  }
})

// Only length + letter/digit are enforced by the API; the special character
// is scored but never blocks sign-up, so it is labelled as optional rather
// than presented as a requirement.
const passwordRulesConfig = [
  {
    key: 'minLength',
    message: t('auth.register.password_rules.length'),
    validator: (password) => password.length >= 8
  },
  {
    key: 'hasLetter',
    message: t('auth.register.password_rules.letter'),
    validator: (password) => /\p{L}/u.test(password)
  },
  {
    key: 'hasNumber',
    message: t('auth.register.password_rules.number'),
    validator: (password) => /[0-9]/.test(password)
  },
  {
    key: 'hasSpecial',
    message: t('auth.register.password_rules.special'),
    validator: (password) => /[@$!%*#?&\-_+=.,:;<>^()[\]{}|~]/.test(password)
  }
]

const passwordRules = computed(() => {
  const password = props.password || ''
  const rules = {}

  passwordRulesConfig.forEach(rule => {
    rules[rule.key] = rule.validator(password)
  })

  return rules
})

const metCount = computed(() => Object.values(passwordRules.value).filter(Boolean).length)

const meetsRequirements = computed(() => {
  const rules = passwordRules.value
  return rules.minLength && rules.hasLetter && rules.hasNumber
})

// Each met rule fills a segment, so progress shows while it is being made, but
// a password the API would refuse (too short, or missing a letter or a digit)
// never reads better than "weak", however many segments it has filled. The
// meter is advice, not a gate, so its colours (scoped below, per level) stay a
// step quieter than a real validation error.
const levelLabel = computed(() => {
  if (!metCount.value) return 'very_weak'
  if (!meetsRequirements.value) return 'weak'
  return metCount.value === passwordRulesConfig.length ? 'strong' : 'good'
})

const strengthPercentage = computed(() => (metCount.value / passwordRulesConfig.length) * 100)
const strengthText = computed(() => t(`auth.register.password_strength_levels.${levelLabel.value}`))
</script>

<style scoped>
.auth-strength {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
  margin-top: 0.625rem;
}

.auth-strength-meter {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 0.25rem;
}

.auth-strength-segment {
  height: 0.25rem;
  border-radius: 9999px;
  background-color: var(--color-ink-100);
  transition: background-color 200ms ease;
}

.auth-strength-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.25rem 0.75rem;
  font-size: var(--text-xs);
  line-height: 1rem;
}

.auth-strength {
  --strength-ink: var(--color-red-700);
  --strength-fill: var(--color-red-500);
}

.auth-strength[data-level="good"] {
  --strength-ink: var(--color-brand-700);
  --strength-fill: var(--color-brand-500);
}

.auth-strength[data-level="strong"] {
  --strength-ink: var(--color-green-700);
  --strength-fill: var(--color-green-600);
}

.auth-strength-segment[data-filled] {
  background-color: var(--strength-fill);
}

.auth-strength-word {
  font-weight: 600;
  color: var(--strength-ink);
}

.auth-strength-rules {
  display: flex;
  flex-wrap: wrap;
  gap: 0.25rem 0.625rem;
  color: var(--color-ink-500);
}

.auth-strength-rules li {
  display: inline-flex;
  align-items: center;
  gap: 0.25rem;
}

.auth-strength-rules li.is-met {
  color: var(--color-ink-700);
}

.auth-strength-rules li.is-met :deep(svg),
.auth-strength-rules li.is-met :deep(.iconify) {
  color: var(--color-green-600);
}

@media (prefers-reduced-motion: reduce) {
  .auth-strength-segment {
    transition: none;
  }
}
</style>
