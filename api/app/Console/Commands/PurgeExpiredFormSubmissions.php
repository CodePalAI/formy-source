<?php

namespace App\Console\Commands;

use App\Jobs\Form\PurgeExpiredFormSubmissions as PurgeExpiredFormSubmissionsJob;
use App\Models\Forms\Form;
use App\Service\Forms\SubmissionRetentionService;
use Illuminate\Console\Command;
use Throwable;

/**
 * Hourly sweep that queues a purge job per form with retention configured.
 *
 * `--dry-run` reports what would be deleted without deleting anything, which is
 * the safe way to answer "what will this window actually remove?" before an
 * owner commits to it.
 */
class PurgeExpiredFormSubmissions extends Command
{
    protected $signature = 'forms:purge-expired-submissions
        {--form= : Only process a specific form ID}
        {--dry-run : Count expired submissions without deleting them}';

    protected $description = 'Permanently delete form submissions past their configured retention period';

    public function handle(SubmissionRetentionService $retentionService): int
    {
        // Soft-deleted forms are included deliberately: a form in the trash
        // still holds its responses, and retention is exactly the obligation
        // that does not pause because the owner archived the form.
        $query = Form::withTrashed()
            ->whereNotNull('submission_retention_value')
            ->whereNotNull('submission_retention_unit');

        if ($formId = $this->option('form')) {
            $query->whereKey($formId);
        }

        $dryRun = (bool) $this->option('dry-run');
        $processedForms = 0;
        $expiredSubmissions = 0;
        $exemptSubmissions = 0;
        $failedForms = 0;

        $query->lazyById(100)->each(function (Form $form) use (
            $retentionService,
            $dryRun,
            &$processedForms,
            &$expiredSubmissions,
            &$exemptSubmissions,
            &$failedForms
        ) {
            $processedForms++;

            try {
                if (!$dryRun) {
                    PurgeExpiredFormSubmissionsJob::dispatch($form->id);
                    $this->line("Form {$form->id}: purge job dispatched.");

                    return;
                }

                $count = $retentionService->countExpired($form);
                $exempt = $retentionService->countExempt($form);

                $expiredSubmissions += $count;
                $exemptSubmissions += $exempt;

                if ($count > 0) {
                    $this->line("Form {$form->id}: would delete {$count} expired submission(s).");
                }

                if ($exempt > 0) {
                    $this->line("Form {$form->id}: {$exempt} expired submission(s) protected (signed or invoiced).");
                }
            } catch (Throwable $exception) {
                // One form's failure must not abandon the rest of the sweep;
                // the next hourly run retries it.
                $failedForms++;
                report($exception);
                $this->error("Form {$form->id}: purge failed; remaining forms will still be processed.");
            }
        });

        $summary = $dryRun
            ? "{$expiredSubmissions} submission(s) would be deleted, {$exemptSubmissions} protected"
            : 'purge jobs dispatched';
        $this->info("Processed {$processedForms} form(s); {$summary}; {$failedForms} form(s) failed.");

        return $failedForms === 0 ? Command::SUCCESS : Command::FAILURE;
    }
}
