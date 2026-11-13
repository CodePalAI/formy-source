export default defineAppConfig({
    icon: {
        cssLayer: 'base',
    },
    ui: {
        colors: {
            primary: 'brand',
            secondary: 'accent',
            success: 'green',
            error: 'red',
            warning: 'amber',
            info: 'brand',
            neutral: 'neutral',
            form: 'form'
        },
        
        tabs: {
            slots: {
                root: 'space-y-0',
                list: 'h-auto rounded-xl border border-ink-200/80 bg-surface-sunken p-1 shadow-[inset_0_1px_2px_rgba(15,23,42,0.06)]',
                indicator: 'rounded-lg bg-white ring-1 ring-ink-200/80 shadow-sm admin-dark:bg-neutral-800',
                trigger: 'h-[34px] rounded-lg px-3 text-sm font-medium text-ink-600 t-fast data-[state=active]:text-brand-700 admin-dark:data-[state=active]:text-white'
            }
        },

        buttonGroup: {
            base: 'relative isolate inline-flex items-stretch overflow-hidden rounded-xl border border-ink-200/80 bg-surface-sunken p-1 shadow-[inset_0_1px_2px_rgba(15,23,42,0.05)] dark:border-notion-input-borderDark dark:bg-notion-dark-light'
        },

        /*
         * Nuxt UI's checkbox is 16px square. WCAG 2.2 SC 2.5.8 (AA) asks for a
         * 24px target unless nothing else sits within 24px of it, and on the
         * dashboard card the box sits beside the form title and its menu, so
         * the spacing exception does not apply either — axe reports it at
         * serious impact on a 390px viewport.
         *
         * Set here rather than at the call sites because all twenty-one of them
         * have the same problem, including the one in the signing ceremony, and
         * because "how big is a tick box" is a decision the design system
         * should own. 24px also brings it into line with the 20px `size-5` of
         * `v-checkbox.theme.js`, which respondents meet on public forms.
         *
         * The icon is scaled with it; leaving it at the default draws a small
         * tick floating in a large box. Both carry `!` because tailwind-variants
         * applies the `size` variant after the base slot, so an unqualified
         * `size-6` here loses to the component's own `size-4`.
         */
        checkbox: {
            slots: {
                base: 'size-6!',
                icon: 'size-5!',
            }
        },

        button: {
            slots: {
                base: 'rounded-lg font-semibold t-fast focus-visible:ring-2 focus-visible:ring-brand-500/60 focus-visible:ring-offset-2 disabled:opacity-60 disabled:cursor-not-allowed',
                label: 'truncate',
                leadingIcon: 'shrink-0',
                trailingIcon: 'shrink-0'
            },
            variants: {
                buttonGroup: {
                    horizontal: 'relative not-only:first:rounded-e-none not-only:last:rounded-s-none not-last:not-first:rounded-none focus-visible:z-[1] not-first:before:absolute not-first:before:inset-y-2 not-first:before:start-0 not-first:before:w-px not-first:before:bg-ink-300/70',
                    vertical: 'relative not-only:first:rounded-b-none not-only:last:rounded-t-none not-last:not-first:rounded-none focus-visible:z-[1] not-first:before:absolute not-first:before:inset-x-2 not-first:before:top-0 not-first:before:h-px not-first:before:bg-ink-300/70'
                }
            },
            /*
             * A solid warning button is white on Nuxt UI's amber 500, about
             * 2.15:1. It takes the solid warning badge's amber 700 instead
             * (about 5:1), darkening on hover; in dark, the darkest amber on
             * amber 300. Other colours keep Nuxt UI's fills.
             */
            compoundVariants: [
                {
                    color: 'warning',
                    variant: 'solid',
                    class: 'bg-amber-700 text-white hover:bg-amber-800 active:bg-amber-800 disabled:bg-amber-700 aria-disabled:bg-amber-700 focus-visible:outline-amber-700 dark:bg-amber-300 dark:text-amber-950 dark:hover:bg-amber-200 dark:active:bg-amber-200 dark:disabled:bg-amber-300 dark:aria-disabled:bg-amber-300 dark:focus-visible:outline-amber-300'
                },
            ],
        },

        /*
         * Nuxt UI paints a coloured alert's text in the colour's 500 stop over
         * a tenth of the same colour, and dims the description a further tenth:
         * amber and green about 1.9:1 on white, red 3.1:1, the brand blue
         * 3.8:1, and red and blue about 3.6:1 on a dark form's card. Each
         * colour keeps its tinted wash and reads its text from the 900 stop
         * (200 in dark) and its icon from the 700 stop (300 in dark), with the
         * description at full opacity: at least 4.9:1 for text and 3.9:1 for
         * the icon on every surface the app puts an alert on, the users and
         * email consoles' own tokens included. Solid alerts take the 700 fill
         * under white (300 under the 950 stop in dark); primary keeps its brand
         * fill, which white already clears. Neutral passes as it is.
         *
         * Set once here, so no alert has to fix its own colours.
         */
        alert: {
            compoundVariants: [
                { color: 'warning', variant: ['soft', 'subtle', 'outline'], class: { root: 'text-amber-900 dark:text-amber-200', icon: 'text-amber-700 dark:text-amber-300', description: 'opacity-100' } },
                { color: 'error', variant: ['soft', 'subtle', 'outline'], class: { root: 'text-red-900 dark:text-red-200', icon: 'text-red-700 dark:text-red-300', description: 'opacity-100' } },
                { color: 'success', variant: ['soft', 'subtle', 'outline'], class: { root: 'text-green-900 dark:text-green-200', icon: 'text-green-700 dark:text-green-300', description: 'opacity-100' } },
                { color: ['primary', 'info'], variant: ['soft', 'subtle', 'outline'], class: { root: 'text-brand-900 dark:text-brand-200', icon: 'text-brand-700 dark:text-brand-300', description: 'opacity-100' } },
                { color: 'secondary', variant: ['soft', 'subtle', 'outline'], class: { root: 'text-cyan-900 dark:text-cyan-200', icon: 'text-cyan-700 dark:text-cyan-300', description: 'opacity-100' } },
                { color: 'warning', variant: 'solid', class: { root: 'bg-amber-700 text-white dark:bg-amber-300 dark:text-amber-950', description: 'opacity-100' } },
                { color: 'error', variant: 'solid', class: { root: 'bg-red-700 text-white dark:bg-red-300 dark:text-red-950', description: 'opacity-100' } },
                { color: 'success', variant: 'solid', class: { root: 'bg-green-700 text-white dark:bg-green-300 dark:text-green-950', description: 'opacity-100' } },
                { color: 'secondary', variant: 'solid', class: { root: 'bg-cyan-700 text-white dark:bg-cyan-300 dark:text-cyan-950', description: 'opacity-100' } },
                { color: ['primary', 'info'], variant: 'solid', class: { description: 'opacity-100' } },
            ],
        },

        input: {
            slots: {
                // `formy-field-root`: the icons follow the field's direction (css/app.css).
                root: 'w-full formy-field-root',
                base: 'w-full rounded-lg border border-ink-200/90 bg-white/92 text-ink-800 shadow-xs t-fast placeholder:text-ink-500 hover:border-ink-300 focus:border-brand-300 focus:ring-4 focus:ring-brand-200/50 admin-dark:bg-neutral-950 admin-dark:focus:border-brand-400 admin-dark:focus:ring-brand-400/20',
                leadingIcon: 'text-ink-500',
                trailingIcon: 'text-ink-500'
            }
        },

        textarea: {
            slots: {
                root: 'w-full formy-field-root',
                base: 'w-full rounded-lg border border-ink-200/90 bg-white/92 text-ink-800 shadow-xs t-fast placeholder:text-ink-500 hover:border-ink-300 focus:border-brand-300 focus:ring-4 focus:ring-brand-200/50 admin-dark:bg-neutral-950 admin-dark:focus:border-brand-400 admin-dark:focus:ring-brand-400/20'
            }
        },

        select: {
            slots: {
                root: 'w-full',
                base: 'w-full rounded-lg border border-ink-200/90 bg-white/92 text-ink-800 shadow-xs t-fast hover:border-ink-300 focus:border-brand-300 focus:ring-4 focus:ring-brand-200/50 admin-dark:bg-neutral-950 admin-dark:focus:border-brand-400 admin-dark:focus:ring-brand-400/20',
                leadingIcon: 'text-ink-500',
                trailingIcon: 'text-ink-500'
            }
        },

        card: {
            slots: {
                root: 'surface-panel rounded-xl',
                header: 'px-5 py-4 border-b border-ink-100/90',
                body: 'px-5 py-4',
                footer: 'px-5 py-4 border-t border-ink-100/90'
            }
        },

        modal: {
            slots: {
                overlay: 'bg-ink-900/40 backdrop-blur-[2px] admin-dark:bg-neutral-950/70',
                content: 'surface-panel rounded-2xl border border-ink-200/90 shadow-pop'
            }
        },

        badge: {
            slots: {
                base: 'rounded-md px-2.5 py-1 text-[11px] font-semibold tracking-wide'
            },
            compoundVariants: [
                { color: 'success', variant: ['outline', 'soft', 'subtle'], class: 'text-green-800 dark:text-green-300' },
                { color: 'warning', variant: ['outline', 'soft', 'subtle'], class: 'text-amber-800 dark:text-amber-300' },
                { color: 'error', variant: ['outline', 'soft', 'subtle'], class: 'text-red-800 dark:text-red-300' },
                { color: 'secondary', variant: ['outline', 'soft', 'subtle'], class: 'text-cyan-800 dark:text-cyan-300' },
                { color: 'success', variant: 'solid', class: 'bg-green-700 text-white dark:bg-green-300 dark:text-neutral-950' },
                { color: 'warning', variant: 'solid', class: 'bg-amber-700 text-white dark:bg-amber-300 dark:text-neutral-950' },
                { color: 'error', variant: 'solid', class: 'bg-red-700 text-white dark:bg-red-300 dark:text-neutral-950' },
                { color: 'secondary', variant: 'solid', class: 'bg-cyan-700 text-white dark:bg-cyan-300 dark:text-neutral-950' },
            ],
        },

        /*
         * Nuxt UI v3 paints the switch track with `bg-primary` / `bg-accented`,
         * which resolve through `--ui-primary` and `--ui-bg-accented`. This app
         * defines its own token scales and only maps `--ui-border*`, so both
         * utilities computed to `transparent`: every toggle in the product —
         * including the one that turns an integration off — rendered as an
         * invisible 36x20 gap with a floating white thumb, and "on" looked
         * exactly like "off".
         *
         * Painted from the app's own scales instead of restoring Nuxt UI's
         * variables, so the control matches the buttons beside it. The
         * unchecked track is ink-300 rather than a hairline fill: at 20px tall
         * the track is the only thing carrying the off state, and ink-200 on
         * white is too faint to read as a control at all.
         *
         * `!` for the same reason the checkbox above carries it: tailwind-merge
         * resolves the component's own `data-[state=checked]:bg-primary` after
         * this slot and drops an unqualified override.
         */
        switch: {
            slots: {
                base: [
                    'border-2 border-transparent t-fast',
                    'data-[state=unchecked]:bg-ink-300!',
                    'data-[state=checked]:bg-brand-500!',
                    'hover:data-[state=unchecked]:bg-ink-400!',
                    'hover:data-[state=checked]:bg-brand-600!',
                    'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500',
                    'disabled:opacity-50 disabled:cursor-not-allowed'
                ].join(' '),
                thumb: 'bg-white shadow-sm ring-0'
            }
        },

        dropdownMenu: {
            slots: {
                content: 'surface-panel-soft rounded-xl border border-ink-200/90 shadow-lg',
                item: 'rounded-md px-2.5 py-2 text-sm text-ink-700 t-fast data-[highlighted]:bg-brand-50/80 data-[highlighted]:text-brand-700 admin-dark:data-[highlighted]:bg-neutral-800 admin-dark:data-[highlighted]:text-white'
            }
        },

        keyboard: {
            defaultVariant: 'subtle',
        },

        icons: {
            arrowLeft: 'i-heroicons-arrow-left',
            arrowRight: 'i-heroicons-arrow-right', 
            check: 'i-heroicons-check',
            chevronDoubleLeft: 'i-heroicons-chevron-double-left',
            chevronDoubleRight: 'i-heroicons-chevron-double-right',
            chevronDown: 'i-heroicons-chevron-down',
            chevronLeft: 'i-heroicons-chevron-left',
            chevronRight: 'i-heroicons-chevron-right',
            chevronUp: 'i-heroicons-chevron-up',
            close: 'i-heroicons-x-mark',
            ellipsis: 'i-heroicons-ellipsis-horizontal',
            external: 'i-heroicons-arrow-up-right',
            folder: 'i-heroicons-folder',
            folderOpen: 'i-heroicons-folder-open',
            loading: 'i-heroicons-arrow-path',
            minus: 'i-heroicons-minus',
            plus: 'i-heroicons-plus',
            search: 'i-heroicons-magnifying-glass'
        },

        table: {
            slots: {
                root: 'overflow-auto rounded-xl border border-ink-200/90 bg-white/92 shadow-sm admin-dark:border-neutral-800 admin-dark:bg-neutral-900',
                thead: 'bg-surface-sunken/90',
                th: 'px-4 py-3 text-xs font-semibold uppercase tracking-wide text-ink-500',
                tr: 'border-b border-ink-100/90 last:border-b-0',
                td: 'p-4 text-sm text-muted whitespace-normal [&:has([role=checkbox])]:pe-0'
            },
        }
    }
})
