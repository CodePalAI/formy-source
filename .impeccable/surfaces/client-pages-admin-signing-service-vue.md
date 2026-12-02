---
version: 1
slug: "client-pages-admin-signing-service-vue"
primary_target: "client/pages/admin/signing-service.vue"
related_targets: ["client/components/backoffice/signing/","client/lib/signing/admin-signing-service.js","client/i18n/lang/he.json","client/i18n/lang/en.json"]
---

# Admin protected-evidence (signing) service console

Mode: Operate. Scope: `/admin/signing-service`, the operator console for the
protected signing-evidence service plane.
Audience: technical global admins and designated emergency contacts operating a
legal-grade evidence service, often during an incident.
The user asked for a full revamp ("looks awful, full of placeholders") and
delegated the structural choice ("most best-practice, prod-grade, long-term
robust option"). Build path: code-led; no image generation.

## Direction contract

THESIS: A control room that states its own condition. The page opens by saying,
in one sentence, whether the service is taking protected signatures and why
not, then lists exactly what needs this operator. It refuses the category
default of a wall of equal cards with raw codes, dashes and placeholder-labels.

OWN-WORLD: Inherit Formy backoffice: Rubik, white/cool-neutral surfaces, blue
actions and location state, semantic status colors paired with words, Nuxt UI
v3 controls, LTR monospace only for identifiers and timestamps. Same sticky
record map + mobile disclosure as the form record. Flat tinted containment for
state, no shadows as importance.

STORY: Verdict and facts strip → "Needs you" queue with inline actions →
service control that adapts to state (pause when running, a recovery checklist
ending in resume when paused) → reference sections: requests, holds, control
changes, public notices, regulator notice, audit, security keys.

SIGNATURE: The state-adaptive control panel whose recovery checklist derives
each step's done/undone from server data.

TRUTH: Every figure comes from the API; unknown is said in words, never "—" as
a value. Labels are labels, not placeholders. Protected actions say they will
ask for the security key. The regulator draft is prepared on demand, because
preparing one writes an audit record.

RISK: Density during an incident; mitigated by the queue and state-adaptive
control sitting above all reference material.
