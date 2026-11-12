<template>
  <div 
    v-if="shouldDisplayBadges" 
    class="flex items-center flex-wrap gap-1"
  >
    <!-- Draft Badge -->
    <UTooltip v-if="form.visibility === 'draft'" text="לא נגיש לציבור">
      <UBadge
        color="warning"
        variant="subtle"
        icon="i-heroicons-pencil-square"
        :size="size"
      >
        טיוטה
      </UBadge>
    </UTooltip>
    
    <!-- Closed Badge -->
    <UTooltip v-else-if="form.visibility === 'closed'" text="לא מקבל תגובות חדשות">
      <UBadge
        color="neutral"
        variant="subtle"
        icon="i-heroicons-lock-closed"
        :size="size"
      >
        סגור
      </UBadge>
    </UTooltip>
    
    <!-- Time Limited Badge -->
     <template v-else-if="form.closes_at">
      <UTooltip v-if="!form.is_closed" :text="`ייסגר בתאריך ${closesDate}`">
        <UBadge
          color="warning"
          variant="subtle"
          icon="i-heroicons-clock"
          :size="size"
        >
          מוגבל בזמן
        </UBadge>
      </UTooltip>
      <UTooltip v-else :text="`נסגר בתאריך ${closesDate}`">
        <UBadge
          color="neutral"
          variant="subtle"
          icon="i-heroicons-clock"
          :size="size"
        >
          סגור
        </UBadge>
      </UTooltip>
  </template>
    
    <!-- Submission Limited Badge -->
    <template v-else-if="form.max_submissions_count > 0">
      <UTooltip 
        v-if="!form.max_number_of_submissions_reached"
        :text="`מוגבל ל-${form.max_submissions_count} תגובות`"
      >
        <UBadge
          color="warning"
          variant="subtle"
          icon="i-heroicons-chart-bar"
          :size="size"
        >
          מוגבל במספר תגובות
        </UBadge>
      </UTooltip>
      <UTooltip 
        v-else
        :text="`הגעתם למקסימום של ${form.max_submissions_count} תגובות`"
      >
        <UBadge
          color="neutral"
          variant="subtle"
          icon="i-heroicons-lock-closed"
          :size="size"
        >
          הושגה המגבלה
        </UBadge>
      </UTooltip>
    </template>
    
    <!-- Tags Badges -->
    <UBadge
      v-if="withTags"
      v-for="tag in form.tags"
      :key="tag"
      color="neutral"
      variant="outline"
      class="capitalize"
      :size="size"
    >
      {{ tag }}
    </UBadge>
  </div>
</template>

<script setup>
import { parseTimestamp } from '~/lib/timestamps.js'
import { computed } from 'vue'

const props = defineProps({
  form: {
    type: Object,
    required: true
  },
  size: {
    type: String,
    default: 'md',
    validator: (value) => ['xs', 'sm', 'md', 'lg'].includes(value)
  },
  withTags: {
    type: Boolean,
    default: true
  }
})

const closesDate = computed(() => {
  if (props.form && props.form.closes_at) {
    try {
      const dateObj = parseTimestamp(props.form.closes_at)
      if (!dateObj) return null
      return dateObj.getFullYear() + '-' +
        String(dateObj.getMonth() + 1).padStart(2, '0') + '-' +
        String(dateObj.getDate()).padStart(2, '0') + ' ' +
        String(dateObj.getHours()).padStart(2, '0') + ':' +
        String(dateObj.getMinutes()).padStart(2, '0')
    } catch (e) {
      console.error(e)
      return null
    }
  }
  return null
})

// Conditional to determine if badges should be displayed
const shouldDisplayBadges = computed(() => {
  return ['draft', 'closed'].includes(props.form.visibility) || 
         (props.form.tags && props.form.tags.length > 0) || 
         props.form.closes_at || 
         (props.form.max_submissions_count > 0)
})
</script> 