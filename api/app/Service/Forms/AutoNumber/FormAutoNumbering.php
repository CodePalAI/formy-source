<?php

namespace App\Service\Forms\AutoNumber;

use App\Models\Forms\Form;
use App\Models\User;
use App\Service\Forms\FormDefinitionOperations;
use App\Service\Forms\FormVersionSnapshotter;
use App\Service\Plans\PlanPolicy;
use Illuminate\Http\Exceptions\HttpResponseException;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

/**
 * The owner's side of a running-number series: what the next response will
 * receive, what a change would produce, and applying one.
 *
 * A change is one transaction. The prefix and padding are part of the form's
 * definition and the counter is not, but both are written under the form's
 * definition lock, which is also the lock a response takes before it is
 * numbered. So a response is numbered entirely before the change or entirely
 * after it, never with the new prefix and the old counter or the reverse. The
 * write touches those two keys and the counter only: nothing else the editor
 * holds is saved by it.
 */
final class FormAutoNumbering
{
    public function __construct(
        private readonly FormDefinitionOperations $definitions,
        private readonly FormVersionSnapshotter $snapshots,
    ) {
    }

    /** What the next response receives under the live formats. */
    public function state(Form $form): array
    {
        $fields = AutoNumberSeries::fields($form->properties ?? []);

        return $this->describe($form, $fields, $this->liveNext($form, $fields));
    }

    /**
     * What the series would issue with these formats and this next number,
     * and whether a response already holds it. Changes nothing.
     *
     * @param  array<string, array{prefix:?string, min_digits:?int}>  $overrides
     */
    public function preview(Form $form, ?int $next, array $overrides): array
    {
        $live = AutoNumberSeries::fields($form->properties ?? []);
        $this->assertOverridesTarget($live, $overrides);
        $fields = $this->withOverrides($live, $overrides);
        $requested = $next ?? $this->liveNext($form, $live);
        $takenByField = $fields === [] ? [] : AutoNumberSeries::takenByField($form, $fields);
        $nextFree = AutoNumberSeries::firstFree(AutoNumberSeries::union($takenByField), $requested);

        return [
            'next' => $requested,
            'fields' => $this->values($fields, $requested),
            'conflict' => $this->conflict($fields, $takenByField, $requested),
            'next_free' => $nextFree,
            'next_free_values' => $this->values($fields, $nextFree),
            'shared' => count($fields) > 1,
        ];
    }

    /**
     * Applies new formats and/or a new next number.
     *
     * @param  array<string, array{prefix:?string, min_digits:?int}>  $overrides
     */
    public function apply(User $actor, Form $form, int $expectedRevision, ?int $next, array $overrides): array
    {
        return $this->definitions->locked($actor, $form, $expectedRevision, function (Form $locked) use ($actor, $next, $overrides): array {
            PlanPolicy::assertCanUseGeneratedIds($locked->workspace);
            $live = AutoNumberSeries::fields($locked->properties ?? []);
            if ($live === []) {
                throw ValidationException::withMessages([
                    'fields' => trans('messages.auto_number.no_field'),
                ]);
            }
            $this->assertOverridesTarget($live, $overrides);
            $fields = $this->withOverrides($live, $overrides);
            $requested = $next ?? $this->liveNext($locked, $live);
            $takenByField = AutoNumberSeries::takenByField($locked, $fields);
            $conflict = $this->conflict($fields, $takenByField, $requested);
            if ($conflict !== null) {
                $nextFree = AutoNumberSeries::firstFree(AutoNumberSeries::union($takenByField), $requested);
                throw new HttpResponseException(response()->json([
                    'type' => 'error',
                    'code' => 'auto_number_taken',
                    'message' => trans('messages.auto_number.taken', ['value' => $conflict['value']]),
                    'errors' => ['next' => [trans('messages.auto_number.taken', ['value' => $conflict['value']])]],
                    'conflict' => $conflict,
                    'next_free' => $nextFree,
                    'next_free_values' => $this->values($fields, $nextFree),
                ], 422));
            }

            if (AutoNumberSeries::fingerprint($fields) !== AutoNumberSeries::fingerprint($live)) {
                $before = clone $locked;
                $locked->properties = $this->applyFormats($locked->properties ?? [], $overrides);
                $this->snapshots->snapshot($before, $actor->id);
                if (!$locked->save()) {
                    throw new \RuntimeException('The running-number format did not persist.');
                }
            }

            $state = [
                'fp' => AutoNumberSeries::fingerprint($fields),
                'free_from' => AutoNumberSeries::freeFrom(AutoNumberSeries::union($takenByField)),
            ];
            DB::table('forms')->where('id', $locked->id)->update([
                'auto_increment_sequence' => $requested - 1,
                'auto_increment_state' => json_encode($state),
            ]);
            $locked->forceFill(['auto_increment_sequence' => $requested - 1, 'auto_increment_state' => $state]);
            $locked->syncOriginalAttributes(['auto_increment_sequence', 'auto_increment_state']);

            return $this->describe($locked, $fields, $requested);
        });
    }

    /**
     * The next number under the live formats: the counter's next value, moved
     * past any number a response already holds.
     *
     * @param  list<array{id:string, prefix:?string, min_digits:?int}>  $fields
     */
    private function liveNext(Form $form, array $fields): int
    {
        $candidate = (int) $form->auto_increment_sequence + 1;
        if ($fields === []) {
            return $candidate;
        }

        return AutoNumberSeries::resolveNext($form, $fields, $candidate, $form->auto_increment_state)[0];
    }

    /**
     * @param  list<array{id:string, name:string, prefix:?string, min_digits:?int}>  $fields
     */
    private function describe(Form $form, array $fields, int $next): array
    {
        return [
            'available' => PlanPolicy::workspaceHasFeature($form->workspace, 'generated_ids'),
            'next' => $next,
            'fields' => array_map(fn (array $field) => [
                'id' => $field['id'],
                'name' => $field['name'],
                'prefix' => $field['prefix'],
                'min_digits' => $field['min_digits'],
                'next_value' => AutoNumberFormat::format($field['prefix'], $field['min_digits'], $next),
            ], $fields),
            'shared' => count($fields) > 1,
            'definition_revision' => $form->definition_revision,
            'etag' => $form->definitionEtag(),
        ];
    }

    /**
     * @param  list<array{id:string, prefix:?string, min_digits:?int}>  $fields
     * @return list<array{id:string, value:string}>
     */
    private function values(array $fields, int $number): array
    {
        return array_map(fn (array $field) => [
            'id' => $field['id'],
            'value' => AutoNumberFormat::format($field['prefix'], $field['min_digits'], $number),
        ], $fields);
    }

    /**
     * @param  list<array{id:string, prefix:?string, min_digits:?int}>  $fields
     * @param  array<string, array<int, true>>  $takenByField
     * @return array{field_id:string, value:string}|null
     */
    private function conflict(array $fields, array $takenByField, int $number): ?array
    {
        foreach ($fields as $field) {
            if (isset($takenByField[$field['id']][$number])) {
                return [
                    'field_id' => $field['id'],
                    'value' => AutoNumberFormat::format($field['prefix'], $field['min_digits'], $number),
                ];
            }
        }

        return null;
    }

    /**
     * @param  list<array{id:string, name:string, prefix:?string, min_digits:?int}>  $fields
     * @param  array<string, array{prefix:?string, min_digits:?int}>  $overrides
     * @return list<array{id:string, name:string, prefix:?string, min_digits:?int}>
     */
    private function withOverrides(array $fields, array $overrides): array
    {
        return array_map(function (array $field) use ($overrides) {
            if (!array_key_exists($field['id'], $overrides)) {
                return $field;
            }

            return [
                ...$field,
                'prefix' => AutoNumberFormat::normalizePrefix($overrides[$field['id']]['prefix'] ?? null),
                'min_digits' => AutoNumberFormat::normalizeMinDigits($overrides[$field['id']]['min_digits'] ?? null),
            ];
        }, $fields);
    }

    /**
     * Only the two format keys of the overridden fields change; a key that
     * goes empty is removed rather than stored as null.
     *
     * @param  array<int, mixed>  $properties
     * @param  array<string, array{prefix:?string, min_digits:?int}>  $overrides
     * @return array<int, mixed>
     */
    private function applyFormats(array $properties, array $overrides): array
    {
        foreach ($properties as $index => $property) {
            $id = is_array($property) ? ($property['id'] ?? null) : null;
            if (!is_string($id) || !array_key_exists($id, $overrides)) {
                continue;
            }
            $prefix = AutoNumberFormat::normalizePrefix($overrides[$id]['prefix'] ?? null);
            $minDigits = AutoNumberFormat::normalizeMinDigits($overrides[$id]['min_digits'] ?? null);
            unset($property['auto_increment_prefix'], $property['auto_increment_min_digits']);
            if ($prefix !== null) {
                $property['auto_increment_prefix'] = $prefix;
            }
            if ($minDigits !== null) {
                $property['auto_increment_min_digits'] = $minDigits;
            }
            $properties[$index] = $property;
        }

        return $properties;
    }

    /**
     * @param  list<array{id:string}>  $fields
     * @param  array<string, array{prefix:?string, min_digits:?int}>  $overrides
     */
    private function assertOverridesTarget(array $fields, array $overrides): void
    {
        $ids = array_column($fields, 'id');
        foreach (array_keys($overrides) as $id) {
            if (!in_array($id, $ids, true)) {
                throw ValidationException::withMessages([
                    'fields' => trans('messages.auto_number.unknown_field'),
                ]);
            }
        }
    }
}
