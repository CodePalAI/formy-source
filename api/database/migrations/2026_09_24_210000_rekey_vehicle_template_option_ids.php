<?php

use App\Console\Commands\Formy\SeedLocalTemplatesCommand;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;

/**
 * Re-keys the select option ids of the seven vehicle templates in place.
 *
 * ## Why a migration and not a re-seed
 *
 * Those templates shipped with every select option carrying the id `"-"`,
 * because each option's Hebrew name slugified to nothing. The catalog has since
 * been corrected at source, but `SeedLocalTemplatesCommand` skips any slug that
 * already exists and only ever inserts, so re-running it changes nothing for
 * rows that are already there. Without this migration the corrected ids reach
 * new environments only, and production keeps serving `"-"` forever.
 *
 * That is not merely cosmetic. The writer repairs duplicate ids on every save,
 * so a form built from one of these templates gets an id the author never chose
 * — a different arbitrary one per field, every time — instead of the meaningful
 * id the catalog now carries.
 *
 * ## Why it rewrites ids rather than structures
 *
 * Replacing `structure` wholesale would discard any editorial change made to
 * these templates since they were seeded, which is the thing every other seed
 * migration here is careful to preserve. So this walks the stored structure and
 * replaces an option id only where it is exactly `"-"`, matching the option by
 * name against the corrected catalog. Anything edited, renamed or already fixed
 * is left alone, and running it twice is a no-op.
 *
 * Answers and logic record an option's name rather than its id, and no seeded
 * template uses a select `prefill` (which is the one place an id is stored),
 * so no stored data points at the ids being replaced.
 */
return new class () extends Migration {
    private const SLUGS = [
        'car-sale-agreement-form-template',
        'test-drive-booking-form-template',
        'trade-in-valuation-request-form-template',
        'vehicle-damage-report-form-template',
        'vehicle-handover-form-template',
        'vehicle-inspection-checklist-form-template',
        'vehicle-service-booking-form-template',
    ];

    public function up(): void
    {
        $corrected = $this->correctedIds();

        foreach (DB::table('templates')->whereIn('slug', self::SLUGS)->get(['id', 'structure']) as $row) {
            // Decoding to associative arrays turns `{}` into `[]` on the way
            // back out, which would silently reshape a key this migration has
            // no business touching. No seeded structure contains an empty
            // object today, verified against both the catalog and the live
            // rows, but this write is one-way and `down()` cannot undo a
            // flattened key. A row that could lose shape is left to the
            // write-time repair instead.
            if ($this->hasEmptyObject(json_decode((string) $row->structure))) {
                Log::warning('Skipped template re-key: structure contains an empty object', [
                    'template_id' => $row->id,
                ]);

                continue;
            }

            $structure = json_decode((string) $row->structure, true);

            if (!is_array($structure) || !isset($structure['properties']) || !is_array($structure['properties'])) {
                continue;
            }

            $changed = false;
            $structure['properties'] = $this->rekey($structure['properties'], $corrected, $changed);

            if ($changed) {
                DB::table('templates')->where('id', $row->id)->update(['structure' => json_encode($structure)]);
            }
        }
    }

    public function down(): void
    {
        // Restoring "-" would reinstate the defect, and the ids it replaced are
        // indistinguishable from one another by design.
    }

    /**
     * Whether a decoded structure holds an object with no properties anywhere
     * inside it. Such a key survives `json_decode($s)` as an empty stdClass but
     * comes back from an associative decode as `[]`.
     */
    private function hasEmptyObject(mixed $node): bool
    {
        if ($node instanceof \stdClass) {
            $properties = get_object_vars($node);

            if ($properties === []) {
                return true;
            }

            $node = $properties;
        }

        if (!is_array($node)) {
            return false;
        }

        foreach ($node as $child) {
            if ($this->hasEmptyObject($child)) {
                return true;
            }
        }

        return false;
    }

    /**
     * Corrected option ids from the catalog, keyed by property id and option name.
     *
     * @return array<string, array<string, string>>
     */
    private function correctedIds(): array
    {
        $map = [];

        $collect = function (array $properties) use (&$collect, &$map): void {
            foreach ($properties as $property) {
                if (!is_array($property)) {
                    continue;
                }

                $collect($property['repeater']['fields'] ?? []);

                $type = $property['type'] ?? null;
                $propertyId = $property['id'] ?? null;

                if (!in_array($type, ['select', 'multi_select'], true) || !is_string($propertyId)) {
                    continue;
                }

                foreach ($property[$type]['options'] ?? [] as $option) {
                    if (is_array($option) && isset($option['id'], $option['name']) && is_string($option['name'])) {
                        $map[$propertyId][$option['name']] = (string) $option['id'];
                    }
                }
            }
        };

        foreach (SeedLocalTemplatesCommand::catalog() as $template) {
            if (in_array($template['slug'] ?? null, self::SLUGS, true)) {
                $collect($template['structure']['properties'] ?? []);
            }
        }

        return $map;
    }

    /**
     * @param  array<int, mixed>  $properties
     * @param  array<string, array<string, string>>  $corrected
     */
    private function rekey(array $properties, array $corrected, bool &$changed): array
    {
        foreach ($properties as $index => $property) {
            if (!is_array($property)) {
                continue;
            }

            if (isset($property['repeater']['fields']) && is_array($property['repeater']['fields'])) {
                $properties[$index]['repeater']['fields'] = $this->rekey(
                    $property['repeater']['fields'],
                    $corrected,
                    $changed
                );
            }

            $type = $property['type'] ?? null;
            $propertyId = $property['id'] ?? null;

            if (!in_array($type, ['select', 'multi_select'], true) || !is_string($propertyId)) {
                continue;
            }

            foreach ($property[$type]['options'] ?? [] as $optionIndex => $option) {
                // Only "-" is replaced. An id that was edited, renamed or
                // already corrected is somebody's decision, not this defect.
                if (!is_array($option) || ($option['id'] ?? null) !== '-') {
                    continue;
                }

                $replacement = $corrected[$propertyId][$option['name'] ?? ''] ?? null;

                if ($replacement === null) {
                    continue;
                }

                $properties[$index][$type]['options'][$optionIndex]['id'] = $replacement;
                $changed = true;
            }
        }

        return $properties;
    }
};
