export const useSharedNavigation = () => {
  const support = useSupport()
  const { t } = useI18n()

  const isSelfHosted = useFeatureFlagRef('self_hosted')

  // Default button configuration
  const defaultButtonProps = {
    variant: 'ghost',
    activeVariant: 'soft', 
    color: 'neutral',
    block: true,
    prefetchOn: 'interaction',
    noPrefetch: true,
  }

  // Helper function to apply defaults to navigation items
  const createNavItem = (item) => {
    const baseItem = {
      ...defaultButtonProps,
      ...item
    }

    const customClasses = ['group']

    // Idle rows are quiet: ink text, one step lighter icons. Hover lifts the
    // row onto a white surface instead of darkening it — on the light rail a
    // white pill reads as "raised", while a gray fill just reads as "dirty".
    if (baseItem.variant === 'ghost' && baseItem.color === 'neutral') {
      if (!baseItem.active) {
        customClasses.push('text-ink-600 hover:bg-white/80 hover:text-ink-900 hover:shadow-xs')
      }
      baseItem.ui = {
        ...baseItem.ui,
        leadingIcon: baseItem.active
          ? 'text-brand-600'
          : 'text-ink-400 group-hover:text-ink-600'
      }
    }

    // The active row is the only elevated element in the navigation: a solid
    // white pill with a hairline ring, a soft shadow and a brand accent bar on
    // the reading edge (`start-0`, so RTL and LTR both hug the right side).
    // Elevation + a single brand cue beats a flat tint at this size.
    if (baseItem.active && baseItem.activeVariant === 'soft' && baseItem.color === 'neutral') {
      customClasses.push('relative bg-white text-ink-900 font-semibold shadow-[0_1px_2px_rgba(15,23,42,0.06)] ring-1 ring-ink-200/80 hover:bg-white before:absolute before:inset-y-2 before:start-0 before:w-[3px] before:rounded-full before:bg-brand-500')
    }
    
    // For primary color buttons, ensure good contrast
    if (baseItem.color === 'primary') {
      if (baseItem.variant === 'ghost') {
        customClasses.push('hover:bg-primary-100/80')
      }
      if (baseItem.active && baseItem.activeVariant === 'soft') {
        customClasses.push('data-[active=true]:bg-primary-100/90')
      }
    }
    
    return {
      ...baseItem,
      class: customClasses.length > 0 ? customClasses.join(' ') : undefined
    }
  }

  const sharedNavigationSections = computed(() => {
    const helpItems = isSelfHosted.value ? [] : [createNavItem({
      label: t('dashboard.sidebar.contact_support'),
      icon: 'i-heroicons-chat-bubble-left-right',
      onClick: () => support.open()
    })]

    return helpItems.length > 0
      ? [{ name: t('dashboard.sidebar.sections.help'), items: helpItems }]
      : []
  })

  return {
    sharedNavigationSections,
    createNavItem,
    defaultButtonProps
  }
} 