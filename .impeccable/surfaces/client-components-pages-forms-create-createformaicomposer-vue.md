---
version: 1
slug: "client-components-pages-forms-create-createformaicomposer-vue"
primary_target: "client/components/pages/forms/create/CreateFormAiComposer.vue"
related_targets: ["client/components/pages/forms/create/AiStyleSwitch.vue","client/components/pages/forms/create/AiGenerationOverlay.vue","client/lib/forms/presentation-intent.js","client/lib/forms/create-style.js","api/app/Service/AI/Prompts/Form/PresentationIntent.php"]
---

# AI form composer

Mode: Compose. One author describes a form in their own words, optionally
attaches a document, and hands it to Formy. The page is the light, quiet
counterpart to the dark generation wait (`AiGenerationOverlay.vue`): the
composer shell gently recedes (`is-launching`) as the overlay takes the screen,
so the two read as one motion rather than a page swap. Build path: code-led,
no comp, no raster assets. The brief came from another agent session, so the
interactive interview was skipped and the stated requirements were taken as the
direction.

## Direction contract

THESIS: One prompt box that answers every question the author has before they
press send: what to write (placeholder and idea chips), what they may attach,
and how respondents will fill the result in.

FILLING EXPERIENCE: The style switch is docked inside the prompt shell, under
the toolbar, not hidden in "more options". Two native radios in a sliding
segmented track: רציף (classic, marked as the default) and שלב-אחר-שלב
(focused), each with a small glyph (a page of fields vs. stacked cards) and a
one-line caption for the selected or hovered/focused option. It fits 320px by
moving the default badge into the caption below a 27rem container width.

DEFAULT: Every visit starts on רציף. There is no stored style memory anywhere;
the retired `formy:create-form-style[:v2]` keys are deleted on mount. A manual
choice lives only in page memory for the same draft. A resumed run keeps the
style it was accepted with.

EXPLICIT INTENT: Typing "שאלה אחת בכל פעם", "כמו טייפפורם", "one question at a
time", "Typeform-style" or the Arabic equivalents flips the switch to focused
and shows a `role=status` note. A manual choice always wins over detection.
"שלב", "steps", multi-page and page breaks stay classic. The server repeats
the check before accepting the job (`PresentationIntent`) unless the author
chose the style themselves, so the generator builds focused from the start and
never prunes a classic form into one.

QUALITY FLOOR: AA contrast on every text tone (ink-500 or darker on ink-50),
visible focus on the shell, radios, chips and toggles, coarse-pointer targets
of 2.5rem, safe-area gutters, enough bottom padding to scroll clear of the
floating help launcher, and no motion under `prefers-reduced-motion`.
