<?php

namespace App\Console\Commands\Formy;

use App\Models\AdminAuditLog;
use App\Models\Forms\Form;
use App\Models\Forms\FormSubmission;
use App\Service\Audit\AuditLogger;
use App\Service\Moderation\HostedContentScanner;
use Illuminate\Console\Command;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Mail;

/**
 * Recurring sweep of the content Formy hosts.
 *
 * Clause 1.9.א of the Isracard "עמידה בהנחיות אבטחת מידע בחוות שרתים"
 * declaration commits Formy to *ongoing* monitoring of the forms it hosts, to
 * confirm they also comply. The `/report-abuse` route is reactive by
 * definition and does not satisfy that on its own — it only ever sees what a
 * visitor bothered to report.
 *
 * Two passes, in descending order of how much they are worth:
 *
 *  1. **Storage sweep.** Re-checks recently stored submissions for anything
 *     that validates as a payment card number. This is the pass that matters,
 *     because it upgrades the clause 1.6 attestation from "we reject card
 *     numbers at the door" to "we verify, every week, that none is present" —
 *     and it is the only thing that would notice a PAN arriving through a path
 *     the submission-time rule does not cover (an import, a future endpoint).
 *     A non-zero result here is a genuine incident.
 *
 *  2. **Definition sweep.** Reads form titles, field labels and help text —
 *     never answers — looking for forms built to collect card details, and for
 *     the restricted trades clause 1.7 lists.
 *
 * Nothing here suspends anything. Findings are recorded and mailed to the
 * moderation mailbox for a human to judge. The restricted-trade hits in
 * particular are noisy by nature: a smoking-cessation survey and a tobacco
 * shop look identical to a keyword.
 *
 * The run is recorded in the audit log **whether or not it finds anything**.
 * "We looked on this date and the result was clean" is the evidence the
 * declaration actually calls for; only recording hits would leave no proof the
 * monitoring ever ran.
 */
class ScanHostedContentCommand extends Command
{
    protected $signature = 'formy:scan-hosted-content
                            {--days=8 : How far back to sweep stored submissions}
                            {--chunk=200 : Rows loaded per batch}
                            {--no-mail : Record findings without sending the digest}';

    protected $description = 'Sweep hosted forms and recent submissions for card data and prohibited content';

    public function handle(): int
    {
        $days = max(1, (int) $this->option('days'));
        $chunk = max(50, (int) $this->option('chunk'));
        $since = Carbon::now()->subDays($days);

        $cardInSubmissions = $this->sweepSubmissions($since, $chunk);
        [$cardForms, $tradeForms] = $this->sweepFormDefinitions($chunk);

        $summary = sprintf(
            'Hosted content sweep: %d submission(s) holding card data, %d form(s) soliciting card data, %d form(s) matching restricted trades (since %s).',
            count($cardInSubmissions),
            count($cardForms),
            count($tradeForms),
            $since->toDateString(),
        );

        $this->line($summary);

        // A stored PAN means the submission-time block was bypassed or absent.
        // That is a control failure, not a moderation queue item, so the run
        // itself is marked failed to make it visible rather than merely logged.
        $status = count($cardInSubmissions) > 0
            ? AdminAuditLog::STATUS_FAILURE
            : AdminAuditLog::STATUS_SUCCESS;

        AuditLogger::record('security.hosted_content_scan', [
            'category' => AdminAuditLog::CATEGORY_SECURITY,
            'status' => $status,
            'summary' => $summary,
            'meta' => [
                'window_days' => $days,
                // Identifiers only. The offending value is deliberately never
                // recorded: writing a PAN into the audit log to prove we do not
                // store PANs would be self-defeating.
                'submissions_with_card_data' => $cardInSubmissions,
                'forms_soliciting_card_data' => $cardForms,
                'forms_matching_restricted_trades' => $tradeForms,
            ],
        ]);

        if (count($cardInSubmissions) > 0) {
            Log::error('Hosted content sweep found stored card data.', [
                'submission_ids' => $cardInSubmissions,
            ]);
        }

        $findings = count($cardInSubmissions) + count($cardForms) + count($tradeForms);

        if ($findings > 0 && !$this->option('no-mail')) {
            $this->notify($summary, $cardInSubmissions, $cardForms, $tradeForms);
        }

        return self::SUCCESS;
    }

    /**
     * @return array<int, int> submission ids holding something PAN-shaped
     */
    private function sweepSubmissions(Carbon $since, int $chunk): array
    {
        $found = [];
        // Generated fields are excluded from the submission-time scan, so they
        // are excluded here too — this sweep exists to verify that control, and
        // one that measures something wider reports findings the control was
        // never meant to produce. Resolved per chunk rather than per submission
        // so a busy form is looked up once.
        $generatedFieldsByForm = [];

        FormSubmission::query()
            ->where('created_at', '>=', $since)
            ->select(['id', 'form_id', 'data'])
            ->chunkById($chunk, function ($submissions) use (&$found, &$generatedFieldsByForm) {
                $missing = $submissions
                    ->pluck('form_id')
                    ->unique()
                    ->reject(fn ($formId) => array_key_exists($formId, $generatedFieldsByForm))
                    ->all();

                if ($missing !== []) {
                    foreach (Form::withTrashed()->whereIn('id', $missing)->get(['id', 'properties']) as $form) {
                        $generatedFieldsByForm[$form->id] = HostedContentScanner::generatedFieldIds($form->properties);
                    }
                    // A submission whose form is gone for good still gets an
                    // entry, so it is looked up once rather than every chunk.
                    foreach ($missing as $formId) {
                        $generatedFieldsByForm[$formId] ??= [];
                    }
                }

                foreach ($submissions as $submission) {
                    $generated = $generatedFieldsByForm[$submission->form_id] ?? [];

                    if (HostedContentScanner::submissionHoldsCardNumber($submission->data, $generated)) {
                        $found[] = (int) $submission->id;
                    }
                }
            });

        return $found;
    }

    /**
     * @return array{0: array<int, array<string, mixed>>, 1: array<int, array<string, mixed>>}
     */
    private function sweepFormDefinitions(int $chunk): array
    {
        $cardForms = [];
        $tradeForms = [];

        Form::query()
            // Drafts and closed forms are not reachable by a respondent, so
            // they are not "hosted content" in the sense the clause means.
            ->where('visibility', 'public')
            ->select(['id', 'title', 'slug', 'workspace_id', 'creator_id', 'properties'])
            ->chunkById($chunk, function ($forms) use (&$cardForms, &$tradeForms) {
                foreach ($forms as $form) {
                    $text = HostedContentScanner::describeForm($form->title, $form->properties);

                    $cardHits = HostedContentScanner::matchTerms(
                        $text,
                        HostedContentScanner::cardCollectionTerms()
                    );
                    if ($cardHits !== []) {
                        $cardForms[] = $this->finding($form, $cardHits);
                    }

                    $tradeHits = HostedContentScanner::matchTerms(
                        $text,
                        HostedContentScanner::restrictedTradeTerms()
                    );
                    if ($tradeHits !== []) {
                        $tradeForms[] = $this->finding($form, $tradeHits);
                    }
                }
            });

        return [$cardForms, $tradeForms];
    }

    /**
     * @param  array<int, string>  $terms
     * @return array<string, mixed>
     */
    private function finding(Form $form, array $terms): array
    {
        return [
            'form_id' => (int) $form->id,
            'title' => (string) $form->title,
            'slug' => (string) $form->slug,
            'workspace_id' => $form->workspace_id !== null ? (int) $form->workspace_id : null,
            'creator_id' => $form->creator_id !== null ? (int) $form->creator_id : null,
            'terms' => $terms,
        ];
    }

    /**
     * @param  array<int, int>  $cardInSubmissions
     * @param  array<int, array<string, mixed>>  $cardForms
     * @param  array<int, array<string, mixed>>  $tradeForms
     */
    private function notify(string $summary, array $cardInSubmissions, array $cardForms, array $tradeForms): void
    {
        $recipients = $this->resolveRecipients();

        if ($recipients === []) {
            Log::warning('Hosted content sweep found items but no moderation recipient is configured.');
            return;
        }

        $body = $summary . "\n\n";

        if ($cardInSubmissions !== []) {
            $body .= "STORED CARD DATA — investigate immediately.\n";
            $body .= "Submission ids: " . implode(', ', $cardInSubmissions) . "\n\n";
        }

        $body .= $this->section('Forms soliciting card data (high confidence)', $cardForms);
        $body .= $this->section('Forms matching restricted trades (advisory, expect false positives)', $tradeForms);
        $body .= "No account has been suspended. These are review items.\n";

        Mail::raw($body, function ($message) use ($recipients) {
            $message->to($recipients)->subject('Formy — hosted content sweep findings');
        });
    }

    /**
     * @param  array<int, array<string, mixed>>  $findings
     */
    private function section(string $heading, array $findings): string
    {
        if ($findings === []) {
            return "{$heading}: none.\n\n";
        }

        $lines = array_map(fn (array $finding) => $this->formatFinding($finding), $findings);

        return "{$heading}:\n" . implode("\n", $lines) . "\n\n";
    }

    /**
     * @param  array<string, mixed>  $finding
     */
    private function formatFinding(array $finding): string
    {
        $slug = (string) $finding['slug'];
        $title = trim((string) ($finding['title'] ?? ''));
        $label = $title !== ''
            ? sprintf('%s (form %d)', $title, $finding['form_id'])
            : sprintf('Form %d', $finding['form_id']);

        $lines = [
            sprintf('  - %s — matched: %s', $label, implode(', ', $finding['terms'])),
            '    Public form: ' . front_url('/forms/' . $slug),
            '    Review form: ' . front_url('/admin/forms/' . $slug),
        ];

        if ($finding['creator_id'] !== null) {
            $lines[] = '    Review owner: ' . front_url('/admin/lookup?user_id=' . $finding['creator_id']);
        }

        if ($finding['workspace_id'] !== null) {
            // `/admin/workspaces` is a single filtered list, not a per-workspace
            // route, so `/admin/workspaces/{id}` is a 404. Its search matches a
            // numeric id exactly, which lands the operator on that one row.
            //
            // The key is `q`, never `workspace_id`: useCurrentWorkspace is loaded
            // app-wide by the navbar and reads `workspace_id` as a request to
            // switch the operator's *own* workspace, then strips it from the URL
            // — so the scope would vanish a few hundred ms after arrival, and
            // only for workspaces the operator happens to belong to.
            $lines[] = '    Review workspace: ' . front_url('/admin/workspaces?q=' . $finding['workspace_id']);
        }

        return implode("\n", $lines);
    }

    /**
     * Same resolution the public abuse-report path uses, so both land in one
     * queue rather than creating a second mailbox nobody watches.
     *
     * @return array<int, string>
     */
    private function resolveRecipients(): array
    {
        $recipient = config('formy.moderation.recipient');
        if (is_string($recipient) && trim($recipient) !== '') {
            return array_values(array_filter(array_map('trim', explode(',', $recipient))));
        }

        $admin = (array) config('opnform.admin_emails', []);
        return array_values(array_filter(array_map('trim', $admin)));
    }
}
