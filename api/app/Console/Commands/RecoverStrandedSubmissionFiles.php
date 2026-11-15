<?php

namespace App\Console\Commands;

use App\Service\Storage\FileUploadPathService;
use App\Service\Storage\SubmissionFileIntegrityScanner;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\Storage;

/**
 * Recovers submission files that were left behind in temporary storage.
 *
 * `StoreFormSubmissionJob` used to record an uploaded file's name even when the
 * move out of `tmp/` failed, so those submissions point at permanent storage
 * keys that were never written while the payload sits untouched under `tmp/`.
 * The move failure itself is fixed, but existing submissions stay broken until
 * their files are put where the download route looks for them.
 *
 * Safe to re-run: it only acts on names that are missing from permanent storage
 * and still present in `tmp/`, so repeated runs converge to zero recoveries.
 */
class RecoverStrandedSubmissionFiles extends Command
{
    protected $signature = 'submissions:recover-files
        {--form= : Restrict the scan to a single form id}
        {--chunk=500 : Submissions processed per batch}
        {--dry-run : Report what would be recovered without writing anything}';

    protected $description = 'Move submission files stranded in temporary storage into permanent storage';

    public function handle(SubmissionFileIntegrityScanner $scanner): int
    {
        $dryRun = (bool) $this->option('dry-run');
        $formId = $this->option('form') ? (int) $this->option('form') : null;
        $recovered = 0;
        $failed = 0;
        $missing = 0;

        $scanner->scan(function (array $finding) use ($dryRun, &$recovered, &$failed, &$missing) {
            $label = "form {$finding['form_id']} / submission {$finding['submission_id']}: {$finding['name']}";

            if ($finding['state'] === SubmissionFileIntegrityScanner::STATE_MISSING) {
                $missing++;
                $this->warn("{$label} not found in temporary storage");

                return;
            }

            if ($finding['state'] !== SubmissionFileIntegrityScanner::STATE_RECOVERABLE) {
                return;
            }

            if ($dryRun) {
                $recovered++;
                $this->line($label);

                return;
            }

            $destination = FileUploadPathService::getFileUploadPath($finding['form_id'], $finding['name']);
            if (Storage::copy($finding['source'], $destination)) {
                $recovered++;
                $this->line($label);

                return;
            }

            $failed++;
            $this->error("{$label} could not be copied into permanent storage");
        }, $formId, max(1, (int) $this->option('chunk')));

        $this->info($dryRun
            ? "Dry run: {$recovered} file(s) recoverable, {$missing} unrecoverable."
            : "Recovered {$recovered} file(s); {$failed} copy failure(s); {$missing} could not be found in temporary storage.");

        return $failed > 0 ? self::FAILURE : self::SUCCESS;
    }
}
