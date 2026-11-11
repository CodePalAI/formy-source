<?php

namespace App\Console\Commands;

use App\Models\Forms\Form;
use App\Service\Forms\Submissions\SubmissionSignatureMaintenance;
use Illuminate\Console\Command;

/**
 * Backfills the `is_signed` flag on historical form submissions.
 *
 * The signed-submission plan meter relies on `form_submissions.is_signed`,
 * which is written at save time for new submissions. This idempotent command
 * walks every form that declares at least one `signature`-type property and
 * flags the submissions whose stored data carries a non-empty signature.
 *
 * Only promotes historical evidence; an absent current signature field is
 * never proof that a response was unsigned. Retention timestamps stay intact.
 */
class BackfillSignedSubmissions extends Command
{
    protected $signature = 'submissions:backfill-signed {--chunk=500 : Submissions processed per batch}';

    protected $description = 'Backfill the is_signed flag on historical form submissions for the signed-submission plan meter';

    public function handle(SubmissionSignatureMaintenance $maintenance): int
    {
        $chunkSize = min(500, max(1, (int) $this->option('chunk')));
        $formsScanned = 0;
        $rowsUpdated = 0;

        Form::query()
            ->whereNotNull('properties')
            ->chunkById(100, function ($forms) use ($maintenance, $chunkSize, &$formsScanned, &$rowsUpdated) {
                foreach ($forms as $form) {
                    $hasSignatureField = collect(array_merge($form->properties ?? [], $form->removed_properties ?? []))
                        ->contains(fn ($property) => ($property['type'] ?? null) === 'signature');

                    if (! $hasSignatureField) {
                        continue;
                    }

                    $formsScanned++;

                    $form->submissions()
                        ->select('id')
                        ->chunkById($chunkSize, function ($submissions) use ($maintenance, $form, &$rowsUpdated) {
                            foreach ($submissions as $submission) {
                                if ($maintenance->backfillSigned($form, $submission->id)) {
                                    $rowsUpdated++;
                                }
                            }
                        });
                }
            });

        $this->info("Scanned {$formsScanned} form(s) with signature fields; updated {$rowsUpdated} submission(s).");

        return self::SUCCESS;
    }
}
