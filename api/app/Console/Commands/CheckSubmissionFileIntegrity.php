<?php

namespace App\Console\Commands;

use App\Mail\SubmissionFileIntegrityAlert;
use App\Service\Storage\SubmissionFileIntegrityScanner;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Mail;

/**
 * Scheduled read-only audit of submission file references.
 *
 * Uploaded files silently failed to reach permanent storage for a month
 * without anyone noticing: submissions were saved and acknowledged, the
 * storage error was reported but never triaged, and the loss only surfaced
 * when a user tried to open an attachment. Nothing was watching the one
 * property that actually matters — that a file a submission claims to have
 * can still be served.
 *
 * This closes that gap independently of the cause. A bad deploy, an expired
 * bucket lifecycle rule, a permissions change or a future refactor all show
 * up here as drift within a day, whether or not they raise an exception.
 */
class CheckSubmissionFileIntegrity extends Command
{
    protected $signature = 'submissions:check-files
        {--form= : Restrict the scan to a single form id}
        {--chunk=500 : Submissions processed per batch}
        {--no-alert : Report to output only, without emailing the admins}';

    protected $description = 'Verify that every file referenced by a submission is present in permanent storage';

    public function handle(SubmissionFileIntegrityScanner $scanner): int
    {
        $checked = 0;
        $problems = [];

        $scanner->scan(function (array $finding) use (&$checked, &$problems) {
            $checked++;
            if ($finding['state'] !== SubmissionFileIntegrityScanner::STATE_OK) {
                $problems[] = $finding;
            }
        }, $this->option('form') ? (int) $this->option('form') : null, max(1, (int) $this->option('chunk')));

        if (empty($problems)) {
            $this->info("Checked {$checked} submission file reference(s); all present in permanent storage.");

            return self::SUCCESS;
        }

        foreach ($problems as $problem) {
            $this->warn(sprintf(
                '[%s] form %d / submission %d: %s',
                $problem['state'],
                $problem['form_id'],
                $problem['submission_id'],
                $problem['name'],
            ));
        }

        $summary = sprintf(
            '%d of %d submission file reference(s) are missing from permanent storage',
            count($problems),
            $checked,
        );

        // Reported as an application error too, so the failure is visible to
        // whichever channel is being watched rather than only in mail.
        Log::error('Submission file integrity check failed', [
            'checked' => $checked,
            'problems' => count($problems),
            'sample' => array_slice($problems, 0, 20),
        ]);

        if (!$this->option('no-alert')) {
            $this->alertAdmins($summary, $problems, $checked);
        }

        $this->error($summary . '.');

        return self::FAILURE;
    }

    /**
     * @param  list<array<string, mixed>>  $problems
     */
    private function alertAdmins(string $summary, array $problems, int $checked): void
    {
        $recipients = array_values(array_filter(array_map(
            'trim',
            (array) config('opnform.admin_emails', []),
        )));

        if (empty($recipients)) {
            $this->warn('No ADMIN_EMAILS configured; skipping the integrity alert email.');

            return;
        }

        Mail::to($recipients)->send(new SubmissionFileIntegrityAlert($summary, $problems, $checked));
    }
}
