---
version: 1
slug: "elds-components-cardcompaymentoptions-vue-3d488d25"
primary_target: "client/components/open/forms/fields/components/CardcomPaymentOptions.vue"
related_targets: ["client/components/open/forms/fields/components/FieldOptions.vue","client/components/payments/CardcomConnectDialog.vue","client/components/open/forms/payments/CardcomPaymentSummary.vue","client/lib/forms/payments/cardcom-block.js"]
---

# Cardcom payment block panel (תשלום בקארדקום)

Scope: the payment block's settings inside the form editor (FieldOptions), shown
for a block that pays through the business's own Cardcom terminal, plus the
connect dialog it opens and the summary card the block renders on the form.
Operate mode, inside Formy's established editor world. Not a new world, no
concept round. The dormant Stripe panel is a different surface and stays as is.

## Direction contract

THESIS: A non-technical Israeli business owner (a studio, a clinic, a workshop)
sets what the client pays and through which terminal, then trusts that the
amount is right and that card details never touch Formy. Success is reading one
true sentence at the top: "הלקוח ישלם ⟨₪180⟩ בדף המאובטח של קארדקום, אחרי
השליחה." Refuse a wall of payment jargon, refuse a price nobody typed or a tax
document nobody chose, and refuse any claim of a Cardcom partnership.

OWN-WORLD: The incumbent field-settings vocabulary: Rubik, ink text, white
panel, hairline cool borders, Nuxt UI inputs at the panel's density, brand blue
only for the primary action and focus. Amounts, terminal numbers and formulas
set LTR-isolated in bdi with tabular figures; Hebrew field names isolated inside
them.

STORY: Status card first (the outcome, or "נשארו: …" naming what is missing in
a fixed order), then the conflicts that block a save with a one-tap way to the
setting, then connection, amount (fixed / per option / from a calculated
field), installments, charge description, payment document, and a collapsed
"פרטים שיועברו לדף התשלום". A single usable terminal is chosen for the owner.

COMMIT MODEL: Edits are part of the editor's draft and saved with the form;
the server re-validates every rule (CardcomPaymentBlockValidator,
PaymentFormConflicts) and refuses a save in the same words the panel uses.
Connecting or updating a terminal happens in its own dialog, saved and checked
with Cardcom immediately, without leaving the editor (the settings modal would
rewrite the URL and prompt about unsaved changes).

STATES: payments off, plan required (upgrade + partner CTA for admins while the
partner link exists), loading connections, load failed with retry, nothing
connected (admin: connect + partner CTA; member: ask an admin), one or several
terminals, test terminal (staff only, "לא גובה כסף"), connection invalid
(update or recheck), connection still being checked, chosen connection removed,
incomplete, conflicts, ready (polite live announcement on change only), no
choice question / no calculated field in the form, invalid typed prices tied to
their message, long names truncated.

ON THE FORM: the block renders a summary, never a card input: label, the amount
large in tabular figures, product name when set, "אפשר לחלק עד N תשלומים", and a
lock line saying the payment happens on Cardcom's secure page after submitting.
The amount line keeps its height while answers are pending; nothing renders
when nothing is owed or the block is hidden; the owner's preview says when the
price is not set yet.

MOTION: Only to show a state change, with the motion tokens (--dur-fast, --dur,
--ease-out): press feedback and the prefill chevron; nothing on typing; reduced
motion respected.

Constraints: 44px touch targets on small screens, labelled inputs, errors tied
by aria-describedby, Hebrew-first copy (editor copy hardcoded Hebrew like the
rest of the payments UI; respondent copy through i18n with English), keyboard
and screen-reader complete. Credentials never appear in this panel. Plan gating
through the shared feature gates.
