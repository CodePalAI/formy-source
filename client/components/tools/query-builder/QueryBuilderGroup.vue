<template>
  <div
    class="flex flex-col gap-2"
    :class="[
      depth >= 1 ? 'rounded-lg border border-ink-200 bg-ink-50/70 p-2' : ''
    ]"
  >
    <!--
      A nested group is a bracket in the author's sentence. Upstream leaves the
      indentation to carry that on its own, which is the point most authors stop
      being able to read their own condition back, so it is stated once — and
      only once: the parent shows it on the first group, because the same
      sentence repeated under every sibling group reads as noise, not help.
    -->
    <p
      v-if="depth >= 1 && showHint"
      class="flex items-center gap-1 text-xs text-ink-600"
    >
      <UIcon
        name="i-heroicons-square-3-stack-3d"
        class="size-3 shrink-0"
      />
      {{ t('form_logic.builder.group_hint') }}
    </p>

    <!-- Rules and Groups -->
    <div
      v-if="children.length > 0"
      class="flex flex-col gap-1"
    >
      <template
        v-for="(child, index) in children"
        :key="index"
      >
        <!-- Rule -->
        <div
          v-if="isRule(child)"
          class="flex items-center gap-2"
        >
          <div class="flex-1">
            <QueryBuilderRule
              :config="config"
              :query="child"
              :index="index"
              :selected-operator="props.query.operatorIdentifier"
              :operator-options="operatorOptions"
              :where-text="whereText"
              @query-update="updateRule(index, $event)"
              @operator-update="updateOperator"
            >
              <template
                v-for="(_, slotName) in $slots"
                #[slotName]="slotProps"
              >
                <slot
                  :name="slotName"
                  v-bind="slotProps"
                />
              </template>
            </QueryBuilderRule>
          </div>

          <UDropdownMenu
            :items="getRuleMenuItems(index)"
            :content="{align: 'start', side: 'bottom'}"
            size="sm"
          >
            <UButton
              icon="i-heroicons-ellipsis-horizontal"
              size="sm"
              color="neutral"
              variant="ghost"
              class="flex-shrink-0"
              :aria-label="t('form_logic.builder.condition_actions')"
              :title="t('form_logic.builder.condition_actions')"
            />
          </UDropdownMenu>
        </div>

        <!-- Nested Group -->
        <div
          v-else-if="child.operatorIdentifier"
          class="flex min-w-0 items-start gap-2"
          :class="{ 'flex-wrap': config.compact }"
        >
          <!-- Group prefix - same logic as rules -->
          <div
            v-if="index === 0"
            class="w-17 flex-shrink-0 pt-3 text-end text-sm font-medium text-ink-600"
          >
            {{ whereText }}
          </div>

          <div
            v-else-if="index === 1"
            class="w-17 flex-shrink-0 pt-3 text-end"
          >
            <USelectMenu
              v-model="selectedOperator"
              :items="operatorOptions"
              value-key="value"
              class="w-full"
              size="sm"
              variant="outline"
              :search-input="false"
            />
          </div>

          <div
            v-else
            class="w-17 flex-shrink-0 pt-3 text-end text-sm font-medium text-ink-600"
          >
            {{ operatorLabel }}
          </div>

          <!-- Group content -->
          <div
            class="min-w-0 flex-1"
            :class="{ 'basis-full': config.compact }"
          >
            <QueryBuilderGroup
              :config="config"
              :query="child"
              :depth="depth + 1"
              :max-depth="maxDepth"
              :where-text="whereText"
              :show-hint="index === firstGroupIndex"
              @query-update="updateGroup(index, $event)"
            >
              <template
                v-for="(_, slotName) in $slots"
                #[slotName]="slotProps"
              >
                <slot
                  :name="slotName"
                  v-bind="slotProps"
                />
              </template>
            </QueryBuilderGroup>
          </div>

          <UDropdownMenu
            :items="getGroupMenuItems(index)"
            :content="{align: 'start', side: 'bottom'}"
            size="sm"
          >
            <UButton
              icon="i-heroicons-ellipsis-horizontal"
              size="sm"
              color="neutral"
              variant="ghost"
              class="mt-3 flex-shrink-0"
              :aria-label="t('form_logic.builder.group_actions')"
              :title="t('form_logic.builder.group_actions')"
            />
          </UDropdownMenu>
        </div>
      </template>
    </div>

    <!--
      An empty builder is where an author is most likely to be lost, and a lone
      button beneath a blank area reads as "is this broken?".
    -->
    <p
      v-else-if="depth === 0"
      class="text-xs text-ink-500"
    >
      {{ t('form_logic.builder.empty_hint') }}
    </p>

    <!--
      Upstream hides both add actions behind one dropdown, so the common case —
      "one more condition" — costs two clicks, and grouping (which most authors
      never need) is presented at the same weight. Split out, the frequent
      action is a single click and nesting stops being the first idea an author
      meets.
    -->
    <div class="flex w-full flex-wrap items-center gap-1">
      <UButton
        :label="t('form_logic.add_condition')"
        icon="i-heroicons-plus"
        size="sm"
        color="neutral"
        variant="ghost"
        class="text-ink-700"
        @click="addRule()"
      />
      <UButton
        v-if="canAddGroup"
        :label="t('form_logic.add_group')"
        icon="i-heroicons-square-3-stack-3d"
        size="sm"
        color="neutral"
        variant="ghost"
        class="text-ink-500"
        @click="addGroup"
      />
    </div>
  </div>
</template>

<script setup>
import QueryBuilderRule from './QueryBuilderRule.vue'

const props = defineProps({
  config: {
    type: Object,
    required: true
  },
  query: {
    type: Object,
    required: true
  },
  depth: {
    type: Number,
    default: 0
  },
  whereText: {
    type: String,
    default: ''
  },
  /**
   * How deep a new group may be nested. One level of brackets expresses every
   * condition an author can still read back to themselves; deeper trees are
   * where this panel stops being verifiable by eye. Trees that are already
   * deeper keep rendering and stay editable — only new nesting is capped.
   */
  maxDepth: {
    type: Number,
    default: 1
  },
  /** Only the first nested group explains what a group is; see the template. */
  showHint: {
    type: Boolean,
    default: false
  }
})

const emit = defineEmits(['query-update'])

const { t } = useI18n()

const selectedOperator = computed({
  get: () => props.query.operatorIdentifier,
  set: (operatorIdentifier) => {
    emit('query-update', {
      ...props.query,
      operatorIdentifier
    })
  }
})

const children = computed(() => {
  return props.query.children || []
})

const operatorOptions = computed(() => {
  return props.config.operators.map(op => ({
    label: op.name,
    value: op.identifier
  }))
})

const operatorLabel = computed(() => {
  return operatorOptions.value.find(op => op.value === selectedOperator.value)?.label
    ?? operatorOptions.value[0]?.label
    ?? ''
})

/**
 * A group is a bracket, and there is nothing to bracket until two conditions
 * exist. Offering it beside "add condition" from the empty state puts a concept
 * most authors never need in front of the one action they came for, and asks
 * them to rule it out before they can start.
 */
const canAddGroup = computed(() => props.depth < props.maxDepth && children.value.length >= 2)

const firstGroupIndex = computed(() => children.value.findIndex((child) => !isRule(child) && child?.operatorIdentifier))

function isRule(child) {
  return Boolean(child) && Object.prototype.hasOwnProperty.call(child, 'identifier')
}

function addRule(ruleIdentifier = null) {
  if (!props.config.rules || props.config.rules.length === 0) {
    console.warn('No rules configured for query builder')
    return
  }

  // Default to first available field if no identifier provided
  const defaultIdentifier = ruleIdentifier || (props.config.rules.length > 0 ? props.config.rules[0].identifier : '')
  const ruleDefinition = props.config.rules.find(r => r.identifier === defaultIdentifier)

  const newRule = {
    identifier: defaultIdentifier,
    value: ruleDefinition?.initialValue || null
  }

  const newChildren = [...children.value, newRule]

  emit('query-update', {
    ...props.query,
    children: newChildren
  })
}

function updateRule(index, newRuleData) {
  const newChildren = [...children.value]
  newChildren[index] = newRuleData

  emit('query-update', {
    ...props.query,
    children: newChildren
  })
}

function removeRule(index) {
  const newChildren = [...children.value]
  newChildren.splice(index, 1)

  emit('query-update', {
    ...props.query,
    children: newChildren
  })
}

function addGroup() {
  // Create an initial rule for the new group (same as addRule logic)
  const defaultIdentifier = props.config.rules.length > 0 ? props.config.rules[0].identifier : ''
  const ruleDefinition = props.config.rules.find(r => r.identifier === defaultIdentifier)

  const initialRule = {
    identifier: defaultIdentifier,
    value: ruleDefinition?.initialValue || null
  }

  const newGroup = {
    operatorIdentifier: props.config.operators[0]?.identifier || 'and',
    children: [initialRule] // Start with one empty rule
  }

  const newChildren = [...children.value, newGroup]

  emit('query-update', {
    ...props.query,
    children: newChildren
  })
}

function updateGroup(index, newGroupData) {
  const newChildren = [...children.value]
  newChildren[index] = newGroupData

  emit('query-update', {
    ...props.query,
    children: newChildren
  })
}

function updateOperator(newOperator) {
  emit('query-update', {
    ...props.query,
    operatorIdentifier: newOperator
  })
}

/**
 * Destructive last and never adjacent to the item an author actually meant to
 * click; upstream puts "remove" first, directly under the cursor.
 */
function getRuleMenuItems(index) {
  const items = [
    {
      label: t('form_logic.builder.duplicate'),
      icon: 'i-heroicons-document-duplicate',
      onClick: () => duplicateRule(index)
    }
  ]

  if (canAddGroup.value) {
    items.push({
      label: t('form_logic.builder.turn_into_group'),
      icon: 'i-heroicons-square-3-stack-3d',
      onClick: () => turnIntoGroup(index)
    })
  }

  items.push({
    label: t('form_logic.builder.remove'),
    icon: 'i-heroicons-trash',
    color: 'error',
    onClick: () => removeRule(index)
  })

  return [items]
}

function getGroupMenuItems(index) {
  const group = children.value[index]
  const canTurnIntoRule = group.children && group.children.length === 1

  const items = [
    {
      label: t('form_logic.builder.duplicate'),
      icon: 'i-heroicons-document-duplicate',
      onClick: () => duplicateGroup(index)
    }
  ]

  if (canTurnIntoRule) {
    items.push({
      label: t('form_logic.builder.turn_into_condition'),
      icon: 'i-heroicons-arrows-pointing-in',
      onClick: () => turnIntoRule(index)
    })
  }

  items.push({
    label: t('form_logic.builder.remove'),
    icon: 'i-heroicons-trash',
    color: 'error',
    onClick: () => removeRule(index)
  })

  return [items]
}

function duplicateRule(index) {
  const ruleToDuplicate = children.value[index]
  const newChildren = [...children.value]
  // Deep clone, like `duplicateGroup` already did: a shallow copy hands the
  // duplicate the *same* nested `value` object as the original, which is one
  // refactor away from edits to the copy landing on both.
  newChildren.splice(index + 1, 0, JSON.parse(JSON.stringify(ruleToDuplicate)))

  emit('query-update', {
    ...props.query,
    children: newChildren
  })
}

function duplicateGroup(index) {
  const groupToDuplicate = children.value[index]
  const newChildren = [...children.value]
  // Deep clone the group to avoid reference issues
  const duplicatedGroup = JSON.parse(JSON.stringify(groupToDuplicate))
  newChildren.splice(index + 1, 0, duplicatedGroup)

  emit('query-update', {
    ...props.query,
    children: newChildren
  })
}

function turnIntoGroup(index) {
  const rule = children.value[index]
  const newGroup = {
    operatorIdentifier: props.config.operators[0]?.identifier || 'and',
    children: [{ ...rule }]
  }

  const newChildren = [...children.value]
  newChildren[index] = newGroup

  emit('query-update', {
    ...props.query,
    children: newChildren
  })
}

function turnIntoRule(index) {
  const group = children.value[index]
  const rule = group.children[0] // We know there's exactly one rule

  const newChildren = [...children.value]
  newChildren[index] = { ...rule }

  emit('query-update', {
    ...props.query,
    children: newChildren
  })
}
</script>
