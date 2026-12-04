<?php

namespace Tests\Feature\Templates;

use App\Console\Commands\Formy\SeedLocalTemplatesCommand;
use App\Http\Requests\Templates\FormTemplateRequest;
use App\Rules\PropertyValidators\SelectOptionsPropertyValidator;
use Illuminate\Support\Facades\Schema;

/**
 * Guards the seeded template catalog against the columns it is written into.
 *
 * ## Why this exists
 *
 * Three of the 49 templates in this catalog had a `short_description` longer
 * than the `varchar(255)` column holding it. Postgres rejected the insert, so
 * `2026_08_17_000000_seed_local_template_catalog` failed in production.
 * Laravel applies migrations in filename order and abandons the batch at the
 * first failure, so every migration ordered after it never ran — including the
 * one widening the `ai_form_completions.type` check constraint. Uploading a
 * document 500'd for three days and no deploy ever went red.
 *
 * ## Why the assertions here are conditional
 *
 * The suite runs on in-memory sqlite, which does not enforce `varchar` lengths
 * and does not even record them — Laravel's sqlite grammar emits a bare
 * `varchar`, so schema introspection reports no length to compare against.
 * A test that read the column width and asserted against it would therefore
 * pass vacuously here while proving nothing, which is worse than not having it:
 * it reads like coverage.
 *
 * So the width comparison runs only where the driver can answer the question,
 * and the real enforcement lives in CI's `Migrations (Postgres)` job, which
 * applies the whole batch — seed migration included — against the driver
 * production actually uses.
 */

/**
 * Declared character limits for a table's string columns, keyed by column name.
 *
 * Empty when the driver does not report lengths (sqlite). Columns declared
 * `text` are absent, having no limit to report.
 *
 * @return array<string, int>
 */
function declaredStringLimits(string $table): array
{
    $limits = [];

    foreach (Schema::getColumns($table) as $column) {
        // Restrict to string types deliberately. Matching a parenthesised
        // number against every column instead picks up `tinyint(1)` — a
        // boolean, never a string — which is enough to make the map non-empty
        // and turn the skip below into a pass that checks nothing.
        if (!in_array($column['type_name'] ?? '', ['varchar', 'char', 'bpchar', 'character varying'], true)) {
            continue;
        }

        if (preg_match('/\((\d+)\)/', (string) $column['type'], $matches) === 1) {
            $limits[$column['name']] = (int) $matches[1];
        }
    }

    return $limits;
}

it('seeds no template too long for the column it is stored in', function () {
    $limits = declaredStringLimits('templates');

    if ($limits === []) {
        $this->markTestSkipped(
            'Driver reports no column lengths (sqlite). Enforced by the Migrations (Postgres) CI job.'
        );
    }

    $violations = [];

    foreach (SeedLocalTemplatesCommand::catalog() as $template) {
        foreach ($limits as $column => $limit) {
            $value = $template[$column] ?? null;

            if (!is_string($value)) {
                continue;
            }

            // Characters, not bytes. Postgres and MySQL both count characters,
            // and this catalog is largely Hebrew at two bytes each, so a
            // byte-based check reports failures that do not exist.
            if (mb_strlen($value) > $limit) {
                $violations[] = sprintf(
                    '%s.%s is %d characters, limit is %d',
                    $template['slug'] ?? '(no slug)',
                    $column,
                    mb_strlen($value),
                    $limit
                );
            }
        }
    }

    expect($violations)->toBe([]);
});

it('accepts a short description as long as validation permits', function () {
    // The root cause, stated directly: FormTemplateRequest advertises
    // `max:1000` while the column was `varchar(255)`, so input the application
    // had already validated as good was rejected by the database. This holds on
    // sqlite too — the column is `text` now, and a `text` column is absent from
    // the limits map precisely because it has no ceiling to breach.
    preg_match('/max:(\d+)/', (string) (new FormTemplateRequest())->rules()['short_description'], $matches);

    $validationLimit = (int) $matches[1];

    expect($validationLimit)->toBeGreaterThan(0);

    $columnLimit = declaredStringLimits('templates')['short_description'] ?? PHP_INT_MAX;

    expect($columnLimit)->toBeGreaterThanOrEqual($validationLimit);
});


/**
 * Guards the seeded catalog against shipping select options that share an id.
 *
 * ## Why this exists
 *
 * Seven templates shipped with select options whose `id` was `"-"` for every
 * choice, because each option's Hebrew name slugified to nothing. That was
 * inert until duplicate option ids became a validation error, after which
 * opening any of those templates and pressing save returned a 422 naming a
 * field whose ids the editor does not display. One author retried forty times.
 * The seven were `car-sale-agreement`, `test-drive-booking`,
 * `trade-in-valuation-request`, `vehicle-damage-report`, `vehicle-handover`,
 * `vehicle-inspection-checklist` and `vehicle-service-booking`.
 *
 * Creating a form from a template is the conversion action every template page
 * funnels to, so a template that cannot be saved is a page that cannot convert.
 *
 * ## Why it runs the real validator
 *
 * Re-implementing the duplicate check would pin this test to a copy of the rule
 * rather than the rule, and the copy would keep passing after the real one
 * changed. `SelectOptionsPropertyValidator` is the class `FormPropertiesRule`
 * runs on save, called below with the same three arguments and the same context
 * shape.
 *
 * ## Why a missing id is deliberately not failed here
 *
 * Fifteen other seeded templates carry 88 options with no `id` key at all, and
 * the validator calls an id "always required". They are nonetheless fine: the
 * writer normalises a form before validating it and derives the id from the
 * option's name, so posting such a template returns 200 and stores
 * `{"name": "Email", "id": "Email"}`. That was measured against the real
 * create route, not inferred from reading the rule. Failing it here would
 * report an outage that does not exist.
 *
 * Duplicates are different in kind. Normalisation can invent *an* id, but not
 * the one the author meant, so the catalog is the right place to fix them and
 * the right place to keep them fixed.
 */
it('seeds no template whose select options share an id', function () {
    $validator = new SelectOptionsPropertyValidator();
    $violations = [];

    foreach (SeedLocalTemplatesCommand::catalog() as $template) {
        $properties = $template['structure']['properties'] ?? [];

        // Mirrors FormPropertiesRule: the whole property list travels with each
        // property so a validator can look across siblings. Seeding has no
        // workspace, and the option rules do not consult one.
        $context = ['properties' => $properties, 'workspace' => null];

        foreach ($properties as $index => $property) {
            if (!is_array($property)) {
                continue;
            }

            $duplicateMessage = trans('validation.form_properties.duplicate_id', [
                'name' => $property['name'] ?? '',
            ]);

            foreach ($validator->validate($property, $index, $context) as $field => $message) {
                if ($message !== $duplicateMessage) {
                    continue;
                }

                $violations[] = sprintf(
                    '%s / %s / %s',
                    $template['slug'] ?? '(no slug)',
                    $property['name'] ?? '(unnamed property)',
                    $field
                );
            }
        }
    }

    expect($violations)->toBe([]);
});

/**
 * Collects select prefills that name an option id no option carries.
 *
 * Walks repeater children too: a repeater's fields are properties in their own
 * right and hold their own prefills.
 *
 * @param  iterable<array<string, mixed>>  $templates
 * @return list<string>
 */
function orphanedSelectPrefills(iterable $templates): array
{
    $orphans = [];

    $walk = function (array $properties, string $slug) use (&$walk, &$orphans): void {
        foreach ($properties as $property) {
            if (!is_array($property)) {
                continue;
            }

            $walk($property['repeater']['fields'] ?? [], $slug);

            $type = $property['type'] ?? null;

            if (!in_array($type, ['select', 'multi_select'], true)) {
                continue;
            }

            $prefill = $property['prefill'] ?? null;

            if ($prefill === null || $prefill === '' || $prefill === []) {
                continue;
            }

            $ids = array_column($property[$type]['options'] ?? [], 'id');

            foreach (is_array($prefill) ? $prefill : [$prefill] as $value) {
                if (!in_array($value, $ids, true)) {
                    $orphans[] = sprintf(
                        '%s / %s: prefill %s matches no option id',
                        $slug,
                        $property['name'] ?? '(unnamed property)',
                        var_export($value, true)
                    );
                }
            }
        }
    };

    foreach ($templates as $template) {
        $walk($template['structure']['properties'] ?? [], $template['slug'] ?? '(no slug)');
    }

    return $orphans;
}

/**
 * A select's prefill stores the option's *id*, while answers and logic store
 * its name. Re-keying the seven vehicle templates' option ids was therefore
 * safe for answers and logic but would have silently emptied any default that
 * pointed at an old id — the field would simply render unset, with nothing
 * logged and nothing to see in the editor.
 *
 * No seeded template uses a select prefill today: the key `prefill` does not
 * appear in the catalog at all, only `prefill_today` on date fields. So this
 * guards the next edit rather than the current data, which is exactly the
 * situation where a test can pass while checking nothing. The case below feeds
 * the same function a template that *is* broken, so the pair proves the check
 * fires rather than merely that the catalog is quiet.
 */
it('seeds no select prefill naming an option that does not exist', function () {
    expect(orphanedSelectPrefills(SeedLocalTemplatesCommand::catalog()))->toBe([]);
});

it('reports an orphaned prefill, so the catalog case above is not vacuous', function () {
    $broken = [[
        'slug' => 'example-template',
        'structure' => ['properties' => [[
            'id' => 'outer',
            'name' => 'Outer repeater',
            'type' => 'repeater',
            'repeater' => ['fields' => [[
                'id' => 'gearbox',
                'name' => 'Gearbox',
                'type' => 'select',
                'prefill' => '-',
                'select' => ['options' => [
                    ['id' => 'gearbox-automatic', 'name' => 'אוטומטית'],
                    ['id' => 'gearbox-manual', 'name' => 'ידנית'],
                ]],
            ]]],
        ]]],
    ]];

    expect(orphanedSelectPrefills($broken))
        ->toBe(["example-template / Gearbox: prefill '-' matches no option id"]);
});
