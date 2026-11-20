<?php

namespace App\Service\Forms;

use App\Models\Forms\Form;

/**
 * Formy — capture a restorable snapshot of a form before it is written.
 *
 * Extracted from `FormController` so the bulk text replace path produces the
 * exact same history as a manual edit. A bulk change across hundreds of forms
 * is the moment version history matters most, and "undo" that behaves
 * differently depending on which code path made the change is not undo.
 */
class FormVersionSnapshotter
{
    /**
     * Versions retained per form. Twenty is what the editor has always kept;
     * it is stated here once so both call sites cannot drift apart.
     */
    public const KEEP_VERSIONS = 20;

    public static function fields(Form $form): array
    {
        return array_values(array_diff(
            [...$form->getFillable(), 'document_template'],
            ['workspace_id', 'creator_id'],
        ));
    }

    public static function restoreAttributes(Form $form, array $snapshot): array
    {
        return collect($snapshot)->only(self::fields($form))->all() + ['document_template' => null];
    }

    /**
     * @param string|null $batchId Marks this snapshot as part of one bulk run,
     *                             so the whole run can be reversed together.
     *                             Null for an ordinary single-form edit.
     */
    public function snapshot(Form $form, ?int $userId, ?string $batchId = null): void
    {
        $form->versions()->create([
            'creator_id' => $userId,
            'snapshot' => $form->only(self::fields($form)),
            'batch_id' => $batchId,
            'definition_revision' => $form->definition_revision,
        ]);

        $keepIds = $form->versions()->limit(self::KEEP_VERSIONS)->pluck('id');
        $form->versions()->whereNotIn('id', $keepIds)->delete();
    }
}
