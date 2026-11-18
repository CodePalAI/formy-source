<?php

namespace App\Jobs\Form\Concerns;

use Illuminate\Support\Facades\Log;

/**
 * Reporting for the language guard that runs over every generation.
 *
 * Shared by the two generation jobs because they are the only place the copy
 * can be reported from: the guard and the prompts run inside unit tests that
 * boot no application, so there is no log to write to down there.
 */
trait ReportsGeneratedCopyLanguage
{
    use ReportsAiFailureContext;

    /**
     * The model was told to write Hebrew and did not. The guard already put the
     * product's own Hebrew default back in place, so this is not worth failing
     * a generation over - but it is worth seeing, because it is the same defect
     * that used to lose the whole form.
     *
     * @param array<int, string> $paths Blueprint paths that were dropped.
     */
    private function reportDroppedCopy(array $paths): void
    {
        if ($paths === []) {
            return;
        }

        Log::warning('Dropped untranslated generated copy that has a Hebrew default', [
            'completion_id' => $this->completion->id,
            'paths' => $paths,
        ]);
    }

    /**
     * The model left copy in English that the product cannot substitute for.
     *
     * Kept rather than dropped, because the alternative - the one this replaced
     * - was to fail the generation, and a Latin-script proper noun is
     * indistinguishable from a translation miss when all you have is the
     * string. So the form ships and this says what it shipped with.
     *
     * Worth watching rather than acting on case by case: a steady trickle is
     * brand names behaving exactly as intended, and a step change is the model
     * having started answering in the wrong language.
     *
     * @param array<int, string> $paths Blueprint paths that stayed English.
     */
    private function reportUntranslatedCopy(array $paths): void
    {
        if ($paths === []) {
            return;
        }

        Log::info('Kept untranslated generated copy that has no Hebrew default', [
            'completion_id' => $this->completion->id,
            'paths' => $paths,
        ]);
    }
}
