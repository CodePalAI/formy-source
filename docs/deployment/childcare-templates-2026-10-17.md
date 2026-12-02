# Childcare templates and hub 2026-10-17 (SEO #28): deploy runbook

SEO #28 adds three templates and one template hub:

- `/templates/childcare-registration-form-template`
- `/templates/childcare-health-and-allergy-form-template`
- `/templates/childcare-photo-consent-form-template`
- `/templates/industries/childcare_forms` (the `childcare_forms` industry)

**No migration and no database write ship with them.** The three templates are
Formy-owned files from the start (`client/data/templates/content/<slug>.json`
with `"origin": "formy"` and `"replaced": "local_only"`). This runbook says why
no `templates` row is needed, and gives read-only checks for before and after
the deploy. Production has no shell and no ECS exec, so every check uses the
public site and API.

## Why there is no row, and nothing to seed

A template reaches production in two places: the page and "Use this template"
read the content file, and the API reads the rest. For an **owned** template
the API reads the same file, bundled in the API image under
`resources/data/templates` (`TemplateContentFiles`, `/api/healthcheck` reports
`"template_content": "bundled"`):

| Reader | What it does with an owned slug | Code |
| --- | --- | --- |
| `GET /api/templates/<slug>` | Serves the file's record. `id` is the system row's id, or `null` when there is no row | `TemplateController::show()`, `servedOwnedTemplate()` |
| `GET /api/templates` | Adds every listed owned template; one no row lists joins the end, in gallery order | `TemplateController::withOwnedTemplates()` |
| MCP `formy_list_templates` (operation `templates.read`) | Calls the two routes above | `api/resources/mcp/operations/forms.php` |
| `GET /api/sitemap-urls` | Lists the slug, dated by `revamped_at` | `SitemapController` |
| Template attribution of a new form | Public while the file lists it | `TemplateSourceAttribution::isPublic()` |
| Template generation (admin AI) | Scores related templates by the file; offers `childcare_forms` from `api/resources/data/forms/templates/industries.json` | `GenerateTemplateJob`, `GenerateTemplateMetadataPrompt` |
| "Use this template" | Builds the form from the content file, without the API | `fetchTemplateDetail()` in `client/composables/query/useTemplates.js` |

The two commands that write `templates` rows don't apply:

- `formy:seed-local-templates` inserts rows only for *local* templates (a
  `fallback` record) and never for an owned slug.
- `formy:apply-template-content` (the D1 and D2 runbooks) only rewrites rows
  that already exist.

So there is no row to create, and creating one would only add stale copy in
columns nothing reads.

Production already serves owned templates that have no row. Checked on
2026-10-17 at production version `9db1b6fae`:

- `GET /api/templates/vendor-registration-form-template` returns `id: null` and
  `provenance.origin: "formy"`.
- `business-event-registration-form-template` does the same.

`api/tests/Feature/Templates/ChildcareTemplatesServedFromFilesTest.php` checks
the three new files the same way, with no row in the database: show, list,
sitemap, attribution, the seed command's dry run, and the taxonomy.

## Before the push (read-only, any time)

```bash
B=https://formy.co.il
curl -s $B/api/healthcheck | jq -r .template_content            # bundled
for s in childcare-registration-form-template childcare-health-and-allergy-form-template childcare-photo-consent-form-template; do
  printf '%s %s\n' "$s" "$(curl -s -o /dev/null -w '%{http_code}' $B/api/templates/$s)"   # 404 before the deploy
done
curl -s -o /dev/null -w '%{http_code}\n' $B/templates/industries/childcare_forms               # 404 before the deploy
curl -s $B/api/templates/vendor-registration-form-template | jq -c '{id, provenance}'           # an owned template with no row: id null
```

## After the deploy (read-only)

1. **API** (as soon as the new API tasks serve):

   ```bash
   for s in childcare-registration-form-template childcare-health-and-allergy-form-template childcare-photo-consent-form-template; do
     curl -s $B/api/templates/$s | jq -c '{slug, id, provenance, industries, n: (.structure.properties | length)}'
   done
   ```

   Expect, for each one:
   - `id: null`
   - `provenance: {"origin":"formy","replaced":"local_only","revamped_at":"2026-10-17"}`
   - `industries` containing `childcare_forms`
   - property counts 22, 16 and 21

2. **Catalog and sitemap URLs:**

   ```bash
   curl -s $B/api/templates | jq -r '.[].slug' | grep -c '^childcare-'          # 3
   curl -s $B/api/sitemap-urls | jq -r '.[].loc' | grep -c '/templates/childcare-'   # 3
   ```

   Exactly the three new slugs. The daily-report and incident-record templates
   (`childcare-daily-parent-report-…`, `childcare-incident-record-…`) are
   *local* templates with no production row, so the API lists neither (a
   follow-up, below). The site still renders and lists them from their files.

3. **Pages** (template pages are not cached; the gallery is cached for up to 1 hour):

   ```bash
   for p in templates/childcare-registration-form-template templates/childcare-health-and-allergy-form-template templates/childcare-photo-consent-form-template templates/industries/childcare_forms; do
     printf '%s %s\n' "$p" "$(curl -s -o /dev/null -w '%{http_code}' $B/$p)"   # 200
   done
   curl -s $B/templates/industries/childcare_forms | grep -o 'href="/templates/[a-z0-9-]*"' | sort -u | grep -c childcare   # the hub links the template pages
   curl -s $B/sitemap.xml | grep -c 'childcare'                                                 # 4 URLs
   ```

4. **"Use this template"** (a signed-in browser): open
   `/forms/create?template=childcare-photo-consent-form-template`. The editor
   should open with the template's 21 blocks. Do the same for the other two.
   The guest path is `/forms/create/guest?template=<slug>`.

5. **The deploy floor.** `deploy-prod.yml` now expects at least 41
   `template industry URLs` in the sitemap (61 industries minus the 20 pruned
   ones). A sitemap without the new hub fails that smoke check.

## Rollback

There is no database state to roll back. To withdraw a page:

1. Ship a follow-up through preflight. For a template, set
   `"publicly_listed": false` in its content file: the API and sitemap stop
   listing it, and the page answers 404.
2. Or redirect it, as `client/data/templates/README.md` describes for a
   withdrawn template.

The hub is withdrawn by adding `childcare_forms` to
`PRUNED_TEMPLATE_INDUSTRY_SLUGS`, together with the matching deploy floor.

Don't use `migrate:rollback`: nothing in this change is a migration.

## Follow-up found on the way (not part of this change)

`child-pickup-authorization-form-template`, `childcare-daily-parent-report-form-template` and
`childcare-incident-record-form-template` are local templates (a `fallback` record) with no
production row: `GET /api/templates/<slug>` answers 404 for all three (checked 2026-10-17), so the
API list and the MCP template tool don't show them, although their pages and "Use this template"
work from the files. The template-videos team owns those files. Making them owned (preferred:
no row, no drift) or seeding them with `formy:seed-local-templates --only=…` would close the gap.
