---
version: 1
slug: "omponents-summary-numericstatssummary-vue-69dda3a6"
primary_target: "client/components/open/forms/components/summary/NumericStatsSummary.vue"
related_targets: ["client/components/open/forms/components/summary/NumericBreakdown.vue","client/components/open/forms/components/FormSummary.vue"]
---

# Summary totals and breakdown (סיכום)

Scope: the numeric cards of a form's Summary tab (number fields, calculated
fields, scale and slider) and their "פילוח לפי" breakdown. Operate mode inside
the established dashboard world; free on every plan.

## Direction contract

THESIS: A treasurer picks "the last six months" and reads the total at once,
then splits it by payment kind, apartment or month, without exporting to Excel.
Refuse the hero-metric template (giant number, accent, identical stat tiles):
the total leads as a precise readout and the rest is a quiet data line.

OWN-WORLD: The incumbent summary card (white card, hairline header, field icon),
Rubik, ink ramp, brand blue reserved for interaction. Numbers LTR-isolated with
tabular figures, thousands separators and the field's own decimals and unit.

STORY: Total (or average for judgement scales, total time for durations), then
average · minimum · maximum · answers on one line, then the breakdown control
and, when chosen, a real table: group, total (or average), answers, share.

STATES: card empty, breakdown loading (skeleton rows), error with retry, empty
range, top 10 plus "אחרים", "(ריק)", total row, multi-select note, capped-data
note ("מחושב על 10,000 התגובות האחרונות מתוך …"), months in calendar order.

MOTION: Share bars change width only when the data changes; nothing on load;
reduced motion respected.

Constraints: real <table> with caption and headers; 44px targets; phone layout
folds the share column under the group; Hebrew-first copy with English; the
chosen breakdown remembered per form and field in this browser. Date filtering
is in the viewer's time zone (Israel for Israeli owners).
