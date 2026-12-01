<?php

namespace App\Service\Forms;

use App\Models\Forms\Form;
use App\Service\Forms\AutoNumber\AutoNumberSeries;
use Illuminate\Support\Facades\DB;

class FormAutoIncrementSequence
{
    /**
     * The number the next completed response receives. Every auto-number field
     * of the form writes this one number in its own format
     * (AutoNumberFormat::forField).
     *
     * The number is never one a stored response already holds under the
     * current formats: after the owner moves the counter back to start a new
     * series, or changes a prefix, the series steps past every taken value.
     */
    public static function allocateNext(Form $form): int
    {
        return (int) DB::transaction(function () use ($form) {
            $lockedForm = Form::query()
                ->whereKey($form->id)
                ->lockForUpdate()
                ->firstOrFail();

            $candidate = (int) $lockedForm->auto_increment_sequence + 1;
            $fields = AutoNumberSeries::fields($lockedForm->properties ?? []);
            [$next, $state] = $fields === []
                ? [$candidate, null]
                : AutoNumberSeries::resolveNext($lockedForm, $fields, $candidate, $lockedForm->auto_increment_state);

            $update = ['auto_increment_sequence' => $next];
            if ($state !== null && $state !== $lockedForm->auto_increment_state) {
                $update['auto_increment_state'] = json_encode($state);
            }
            DB::table('forms')
                ->where('id', $lockedForm->id)
                ->update($update);

            return $next;
        });
    }
}
