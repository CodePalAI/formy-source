<template>
  <!--
    The form the generator built, drawn the way a customer will meet it: on a
    phone. Not the editor and not interactive — nothing here takes focus — but
    real enough that "האם להוסיף חתימה?" is a question about this form rather
    than a hypothetical.

    The fields arrive one after another the first time the screen paints. That
    is the one authored moment on this screen: the loading scene said "building",
    and this is the build landing.
  -->
  <figure class="phone" :class="{ 'phone--pending': pending && !busy }" :style="{ '--form-accent': accent }">
    <figcaption class="sr-only">{{ t('forms.create.ai.review.preview_label') }}</figcaption>

    <div class="phone__bezel">
      <span class="phone__notch" aria-hidden="true" />

      <div class="phone__screen">
        <div class="phone__scroll">
          <div v-if="coverUrl" class="phone__cover" aria-hidden="true">
            <img :src="coverUrl" alt="" loading="lazy">
          </div>

          <div class="phone__body" :class="{ 'phone__body--covered': coverUrl }">
            <p class="phone__title">{{ title }}</p>
            <p class="phone__meta">
              <span>{{ t('forms.create.ai.review.preview_fields', { count: blocks.length }, blocks.length) }}</span>
              <span v-if="pending" class="phone__pending">{{ t('forms.create.ai.review.preview_pending_chip') }}</span>
            </p>

            <ul class="phone__fields">
              <li
                v-for="(block, position) in visibleBlocks"
                :key="block.id || `${block.name}-${position}`"
                class="phone__field"
                :style="{ '--i': Math.min(position, 10) }"
              >
                <p class="phone__label">
                  <span>{{ block.name || t('forms.create.ai.review.untitled_block') }}</span>
                  <template v-if="block.required">
                    <span class="phone__required" aria-hidden="true">*</span>
                    <span class="sr-only">{{ t('forms.create.ai.review.required_short') }}</span>
                  </template>
                </p>

                <!-- Choices short enough to read are drawn as choices. -->
                <div v-if="kindOf(block) === 'choices'" class="phone__choices" aria-hidden="true">
                  <span v-for="option in choicesOf(block)" :key="option" class="phone__choice">
                    <span class="phone__tick" :class="block.type === 'multi_select' ? 'phone__tick--square' : ''" />
                    <span class="truncate">{{ option }}</span>
                  </span>
                </div>

                <div v-else-if="kindOf(block) === 'rating'" class="phone__stars" aria-hidden="true">
                  <UIcon v-for="star in ratingOf(block)" :key="star" name="i-heroicons-star" class="h-5 w-5" />
                </div>

                <div v-else-if="kindOf(block) === 'scale'" class="phone__scale" aria-hidden="true">
                  <span v-for="step in scaleOf(block)" :key="step" class="phone__scale-step">{{ step }}</span>
                </div>

                <div v-else-if="kindOf(block) === 'checkbox'" class="phone__choice" aria-hidden="true">
                  <span class="phone__tick phone__tick--square" />
                </div>

                <div v-else-if="kindOf(block) === 'drop'" class="phone__drop" aria-hidden="true">
                  <UIcon :name="block.type === 'signature' ? 'i-heroicons-pencil' : 'i-heroicons-arrow-up-tray'" class="h-4 w-4" />
                  <span>{{ block.type === 'signature' ? t('forms.create.ai.review.preview_signature') : t('forms.create.ai.review.preview_upload') }}</span>
                </div>

                <div
                  v-else
                  class="phone__input"
                  :class="{ 'phone__input--tall': kindOf(block) === 'textarea' }"
                  aria-hidden="true"
                >
                  <span class="truncate">{{ block.placeholder || '' }}</span>
                  <UIcon v-if="inputIcon(block)" :name="inputIcon(block)" class="h-4 w-4 shrink-0" />
                </div>
              </li>
            </ul>

            <p v-if="hiddenCount > 0" class="phone__more">
              {{ t('forms.create.ai.review.more_blocks', { count: hiddenCount }, hiddenCount) }}
            </p>

            <span class="phone__submit" aria-hidden="true">
              {{ submitText }}
            </span>
          </div>
        </div>

        <Transition name="phone-busy">
          <div v-if="busy" class="phone__busy" aria-hidden="true">
            <span class="phone__spinner" />
            <span>{{ t('forms.create.ai.review.applying') }}</span>
          </div>
        </Transition>
        <!-- Always mounted, so the change of text is what gets announced. -->
        <p class="sr-only" role="status">{{ busy ? t('forms.create.ai.review.applying') : '' }}</p>
      </div>
    </div>
  </figure>
</template>

<script setup>
const props = defineProps({
  structure: { type: Object, required: true },
  /** A cover picked on this screen, shown before it is applied. */
  coverUrl: { type: String, default: '' },
  busy: { type: Boolean, default: false },
  /** The author changed something that only applies once they continue. */
  pending: { type: Boolean, default: false },
})

const { t } = useI18n()

/** Past this the phone stops being a glance and becomes a scroll nobody takes. */
const VISIBLE_LIMIT = 14
const CHOICE_LIMIT = 4

const blocks = computed(() => (props.structure?.properties ?? [])
  .filter(block => !String(block?.type || '').startsWith('nf-') && !block?.hidden))

const visibleBlocks = computed(() => blocks.value.slice(0, VISIBLE_LIMIT))
const hiddenCount = computed(() => Math.max(0, blocks.value.length - VISIBLE_LIMIT))

const title = computed(() => props.structure?.title || t('forms.create.ai.review.untitled_block'))
const submitText = computed(() => props.structure?.submit_button_text || t('forms.create.ai.review.preview_submit'))

/** The form's own colour when the generator chose one; Formy blue otherwise. */
const accent = computed(() => {
  const color = props.structure?.color
  return typeof color === 'string' && /^#[0-9a-f]{3,8}$/i.test(color) ? color : 'var(--color-brand-500)'
})

function choicesOf(block) {
  const options = block?.[block.type]?.options ?? []
  return options.map(option => option?.name ?? option?.id).filter(Boolean).slice(0, CHOICE_LIMIT)
}

function kindOf(block) {
  switch (block?.type) {
    case 'select':
    case 'multi_select':
      return choicesOf(block).length > 0 && (block?.[block.type]?.options?.length ?? 0) <= CHOICE_LIMIT
        ? 'choices'
        : 'input'
    case 'rating':
      return 'rating'
    case 'scale':
      return 'scale'
    case 'checkbox':
      return 'checkbox'
    case 'signature':
    case 'files':
      return 'drop'
    case 'text':
      return block?.multi_lines ? 'textarea' : 'input'
    default:
      return 'input'
  }
}

function ratingOf(block) {
  return Math.min(Math.max(Number(block?.rating_max_value) || 5, 3), 7)
}

function scaleOf(block) {
  const min = Number.isFinite(Number(block?.scale_min_value)) ? Number(block.scale_min_value) : 1
  const max = Number.isFinite(Number(block?.scale_max_value)) ? Number(block.scale_max_value) : 5
  const count = Math.min(Math.max(max - min + 1, 2), 7)
  return Array.from({ length: count }, (_, i) => min + i)
}

function inputIcon(block) {
  const icons = {
    email: 'i-heroicons-envelope',
    phone_number: 'i-heroicons-phone',
    date: 'i-heroicons-calendar-days',
    url: 'i-heroicons-link',
    number: 'i-heroicons-hashtag',
    select: 'i-heroicons-chevron-down',
    multi_select: 'i-heroicons-chevron-down',
  }
  return icons[block?.type] || ''
}
</script>

<style scoped>
.phone {
  --phone-w: 19.5rem;
  --phone-h: 38rem;
  margin: 0;
  inline-size: min(var(--phone-w), 100%);
  position: relative;
}

.phone__bezel {
  position: relative;
  block-size: var(--phone-h);
  padding: 0.625rem;
  border-radius: 2.75rem;
  background: linear-gradient(160deg, var(--color-ink-800), var(--color-ink-950));
  box-shadow:
    0 40px 80px -24px rgb(30 51 111 / 0.45),
    0 18px 36px -18px rgb(15 23 42 / 0.35),
    inset 0 0 0 1px rgb(255 255 255 / 0.08);
}

.phone__notch {
  position: absolute;
  inset-block-start: 1.125rem;
  inset-inline-start: 50%;
  translate: 50% 0;
  z-index: 3;
  inline-size: 5.5rem;
  block-size: 1.375rem;
  border-radius: 999px;
  background: var(--color-ink-950);
}

[dir='ltr'] .phone__notch {
  translate: -50% 0;
}

.phone__screen {
  position: relative;
  block-size: 100%;
  overflow: hidden;
  border-radius: 2.25rem;
  background: var(--color-surface-muted);
}

.phone__scroll {
  block-size: 100%;
  overflow-y: auto;
  overscroll-behavior: contain;
  scrollbar-width: none;
}

.phone__scroll::-webkit-scrollbar {
  display: none;
}

.phone__cover {
  block-size: 8.5rem;
  background: var(--color-surface-sunken);
}

.phone__cover img {
  inline-size: 100%;
  block-size: 100%;
  object-fit: cover;
}

.phone__body {
  padding: 3.25rem 1.125rem 1.5rem;
}

.phone__body--covered {
  padding-block-start: 1.25rem;
}

.phone__title {
  font-size: var(--text-md);
  font-weight: 600;
  line-height: 1.3;
  color: var(--color-ink-900);
  text-wrap: balance;
}

.phone__meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.5rem;
  margin-block-start: 0.25rem;
  font-size: var(--text-xs);
  color: var(--color-ink-500);
}

.phone__pending {
  padding: 0.0625rem 0.5rem;
  border: 1px dashed var(--color-brand-400);
  border-radius: 999px;
  font-weight: 500;
  color: var(--color-brand-700);
}

.phone__screen {
  transition: box-shadow 240ms var(--ease-out);
}

.phone--pending .phone__screen {
  box-shadow: inset 0 0 0 2px var(--color-brand-300);
}

.phone__fields {
  margin-block-start: 1.25rem;
  display: grid;
  gap: 1rem;
}

.phone__field {
  animation: phone-field-in 520ms var(--ease-out) both;
  animation-delay: calc(260ms + var(--i) * 70ms);
}

.phone__label {
  display: flex;
  gap: 0.25rem;
  font-size: var(--text-sm);
  font-weight: 500;
  line-height: 1.35;
  color: var(--color-ink-800);
}

.phone__required {
  color: var(--form-accent);
}

.phone__input,
.phone__drop {
  margin-block-start: 0.4375rem;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
  block-size: 2.5rem;
  padding-inline: 0.75rem;
  border: 1px solid var(--color-ink-200);
  border-radius: 0.5rem;
  background: var(--color-surface);
  font-size: var(--text-xs);
  color: var(--color-ink-500);
}

.phone__input--tall {
  block-size: 4.5rem;
  align-items: flex-start;
  padding-block-start: 0.625rem;
}

.phone__drop {
  justify-content: center;
  block-size: 3.5rem;
  border-style: dashed;
  border-color: var(--color-ink-300);
  color: var(--color-ink-500);
}

.phone__choices {
  margin-block-start: 0.4375rem;
  display: grid;
  gap: 0.375rem;
}

.phone__choice {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  min-block-size: 2.25rem;
  padding-inline: 0.75rem;
  border: 1px solid var(--color-ink-200);
  border-radius: 0.5rem;
  background: var(--color-surface);
  font-size: var(--text-xs);
  color: var(--color-ink-700);
}

.phone__field > .phone__choice {
  margin-block-start: 0.4375rem;
  inline-size: fit-content;
  min-block-size: 0;
  padding: 0;
  border: 0;
  background: none;
}

.phone__tick {
  inline-size: 0.875rem;
  block-size: 0.875rem;
  flex-shrink: 0;
  border: 1.5px solid var(--color-ink-300);
  border-radius: 999px;
}

.phone__tick--square {
  border-radius: 0.25rem;
}

.phone__stars {
  margin-block-start: 0.375rem;
  display: flex;
  gap: 0.25rem;
  color: var(--color-ink-300);
}

.phone__scale {
  margin-block-start: 0.4375rem;
  display: flex;
  gap: 0.3125rem;
}

.phone__scale-step {
  flex: 1;
  display: grid;
  place-items: center;
  block-size: 2.25rem;
  border: 1px solid var(--color-ink-200);
  border-radius: 0.5rem;
  background: var(--color-surface);
  font-size: var(--text-xs);
  font-variant-numeric: tabular-nums;
  color: var(--color-ink-600);
}

.phone__more {
  margin-block-start: 1rem;
  font-size: var(--text-xs);
  color: var(--color-ink-500);
}

.phone__submit {
  margin-block-start: 1.5rem;
  display: grid;
  place-items: center;
  block-size: 2.75rem;
  border-radius: 0.75rem;
  background: var(--form-accent);
  font-size: var(--text-sm);
  font-weight: 600;
  color: var(--color-surface);
  animation: phone-field-in 520ms var(--ease-out) both;
  animation-delay: 900ms;
}

.phone__busy {
  position: absolute;
  inset: 0;
  z-index: 2;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 0.75rem;
  background: rgb(248 251 255 / 0.72);
  backdrop-filter: blur(3px);
  font-size: var(--text-sm);
  font-weight: 500;
  color: var(--color-brand-700);
}

.phone__spinner {
  inline-size: 1.75rem;
  block-size: 1.75rem;
  border-radius: 999px;
  border: 2.5px solid var(--color-brand-100);
  border-block-start-color: var(--color-brand-500);
  animation: phone-spin 900ms linear infinite;
}

.phone-busy-enter-active,
.phone-busy-leave-active {
  transition: opacity 220ms var(--ease-out);
}

.phone-busy-enter-from,
.phone-busy-leave-to {
  opacity: 0;
}

@keyframes phone-field-in {
  from {
    opacity: 0;
    transform: translateY(10px);
    filter: blur(3px);
  }
}

@keyframes phone-spin {
  to {
    rotate: 360deg;
  }
}

@media (max-width: 1023px) {
  .phone {
    --phone-w: 17.5rem;
    --phone-h: 30rem;
  }
}

@media (prefers-reduced-motion: reduce) {
  .phone__field,
  .phone__submit {
    animation: none;
  }
}
</style>
