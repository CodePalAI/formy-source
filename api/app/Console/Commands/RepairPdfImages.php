<?php

declare(strict_types=1);

namespace App\Console\Commands;

use App\Jobs\Signing\DeliverSignedCopiesJob;
use App\Models\Forms\Form;
use App\Models\Forms\FormSubmission;
use App\Services\Pdf\PdfImageAudit;
use App\Services\Pdf\SignedPdfArtifact;
use App\Services\Pdf\SignedResponseAmendedException;
use App\Services\Pdf\SubmissionPdfCache;
use App\Services\Pdf\SubmissionPdfRenderer;
use App\Services\Signing\OutcomeRecipients;
use Carbon\CarbonImmutable;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Storage;
use Throwable;

/**
 * Finds server-rendered PDFs that printed an image as Chromium's broken-image
 * icon, and with --apply renders them again.
 *
 * A stored image the optimizer left as a URL reaches the renderer through its
 * route's redirect to presigned storage. Where the renderer refused that host,
 * drawn signatures under the re-encoding threshold, and small photos, printed
 * as a broken-image icon. --since and --until bound the time window to check.
 * See the internal runbook, docs/pdf-image-repair-runbook.md.
 *
 * A dry run (the default) reads PDFs and writes nothing. --apply:
 *   - signed PDFs: SignedPdfArtifact::repair() renders the same state again,
 *     accepts the result only when it has no broken-image icon, and makes it
 *     the state's record; the replaced record is kept, intact, so a copy that
 *     was already delivered still verifies at /verify.
 *   - other stored PDFs: rendered again and stored over the old one, after
 *     the same check.
 * Each repair is logged (`pdf.image_repair.repaired`). Re-running converges:
 * a repaired PDF has no icon and is not picked up again.
 */
class RepairPdfImages extends Command
{
    protected $signature = 'formy:repair-pdf-images
        {--since=2026-11-20T12:50:00Z : PDFs rendered from this moment (UTC)}
        {--until= : ...and before this moment (UTC, default now)}
        {--submission=* : Only these submission ids}
        {--limit=0 : With --apply, repair at most this many PDFs (0 = all found); the rest are reported as over_limit}
        {--all-plain : Also check unsigned PDFs of submissions not changed since --since (two storage calls per stored PDF of any date, and a full read of each one rendered in the window)}
        {--apply : Render again and replace. Without it nothing is written}
        {--json : Print the report as JSON}';

    protected $description = 'Find PDFs in a time window that printed images as broken-image icons, and repair them';

    private const REASON = 'images_missing';

    public function handle(SubmissionPdfRenderer $renderer): int
    {
        // A one-off task runs without the boot script that sets this, and an
        // exception's trace would otherwise carry the answers it was passed.
        ini_set('zend.exception_ignore_args', '1');
        $since = CarbonImmutable::parse((string) $this->option('since'))->utc();
        $until = $this->option('until') ? CarbonImmutable::parse((string) $this->option('until'))->utc() : CarbonImmutable::now('UTC');
        $apply = (bool) $this->option('apply');
        $limit = max(0, (int) $this->option('limit'));
        $ids = array_values(array_filter(array_map('intval', (array) $this->option('submission'))));

        $report = [
            'mode' => $apply ? 'apply' : 'dry-run',
            'since' => $since->toIso8601String(),
            'until' => $until->toIso8601String(),
            'scanned' => ['signed' => 0, 'plain' => 0],
            'broken' => ['signed' => 0, 'plain' => 0],
            'broken_with_signature_answer' => 0,
            'broken_per_day' => [],
            'broken_forms' => 0,
            'signer_copies' => ['submissions' => 0, 'recipients' => 0],
            'repaired' => ['signed' => 0, 'plain' => 0],
            'skipped' => [],
            'failed' => 0,
            'items' => [],
        ];
        $forms = [];
        $found = [];

        $this->candidates($since, $ids, (bool) $this->option('all-plain'))->each(function (FormSubmission $submission) use ($since, $until, $apply, &$report, &$forms, &$found) {
            foreach ($this->pdfsOf($submission) as $pdf) {
                if ($pdf['rendered_at'] === null || $pdf['rendered_at']->lt($since) || $pdf['rendered_at']->gte($until)) {
                    continue;
                }
                $report['scanned'][$pdf['kind']]++;
                try {
                    $bytes = Storage::disk($pdf['disk'])->get($pdf['path']);
                } catch (Throwable) {
                    $bytes = null;
                }
                if (! is_string($bytes) || ! str_starts_with($bytes, '%PDF-')) {
                    $report['skipped']['unreadable'] = ($report['skipped']['unreadable'] ?? 0) + 1;

                    continue;
                }
                $icons = PdfImageAudit::brokenImageIcons($bytes);
                if ($icons === 0) {
                    continue;
                }

                $answers = $this->answerImages($submission);
                $report['broken'][$pdf['kind']]++;
                $report['broken_with_signature_answer'] += $answers['signatures'] > 0 ? 1 : 0;
                $day = $pdf['rendered_at']->toDateString();
                $report['broken_per_day'][$day] = ($report['broken_per_day'][$day] ?? 0) + 1;
                $forms[$submission->form_id] = true;
                if ($pdf['kind'] === 'signed' && ($pdf['scope'] ?? null) === 'current') {
                    $copies = $this->signerCopies($submission, $since, $until);
                    if ($copies > 0) {
                        $report['signer_copies']['submissions']++;
                        $report['signer_copies']['recipients'] += $copies;
                    }
                }
                $found[] = ['submission' => $submission, 'pdf' => $pdf];
                $report['items'][] = [
                    'submission_id' => (int) $submission->id,
                    'kind' => $pdf['kind'],
                    'scope' => $pdf['scope'] ?? null,
                    'provenance' => $pdf['provenance'] ?? null,
                    'rendered_at' => $pdf['rendered_at']->toIso8601String(),
                    'broken_icons' => $icons,
                    'drawn_images' => PdfImageAudit::drawnImages($bytes),
                    'answer_signatures' => $answers['signatures'],
                    'answer_images' => $answers['images'],
                    'result' => $apply ? null : 'would_repair',
                ];
            }
        });
        ksort($report['broken_per_day']);
        $report['broken_forms'] = count($forms);

        if ($apply) {
            $todo = $limit > 0 ? array_slice($found, 0, $limit, true) : $found;
            foreach (array_diff_key($found, $todo) as $index => $item) {
                $report['items'][$index]['result'] = 'over_limit';
            }
            $renderer->withSharedBrowser(function () use ($todo, $renderer, &$report) {
                foreach ($todo as $index => $item) {
                    $result = $this->repairOne($item['submission'], $item['pdf'], $renderer);
                    $report['items'][$index]['result'] = $result;
                    if ($result === 'repaired') {
                        $report['repaired'][$item['pdf']['kind']]++;
                    } elseif ($result === 'failed') {
                        $report['failed']++;
                    } else {
                        $report['skipped'][$result] = ($report['skipped'][$result] ?? 0) + 1;
                    }
                }
            }, ['purpose' => 'pdf_image_repair']);
        }

        $this->output($report);

        return $report['failed'] > 0 ? self::FAILURE : self::SUCCESS;
    }

    /**
     * Submissions that may hold a PDF rendered in the window: anything that
     * gained a signed record or a stored PDF since then was saved since then.
     */
    private function candidates(CarbonImmutable $since, array $ids, bool $allPlain)
    {
        $query = FormSubmission::query()->with('form')
            ->where(fn ($query) => $query->whereNotNull('pdf_path')->orWhereNotNull('meta->signed_pdf_artifacts'));
        if ($ids !== []) {
            $query->whereIn('id', $ids);
        } elseif (! $allPlain) {
            $query->where('updated_at', '>=', $since);
        }

        return $query->lazyById(200);
    }

    /**
     * Every PDF the submission keeps: its signed records, or its stored PDF.
     *
     * @return list<array{kind:string, disk:string, path:string, rendered_at:?CarbonImmutable, state?:string, scope?:string, provenance?:?string}>
     */
    private function pdfsOf(FormSubmission $submission): array
    {
        if (SignedPdfArtifact::appliesTo($submission)) {
            $records = $submission->meta['signed_pdf_artifacts'] ?? [];
            $pdfs = [];
            foreach (is_array($records) ? $records : [] as $state => $record) {
                if (! is_array($record) || ! is_string($record['path'] ?? null) || ! is_string($record['disk'] ?? null)) {
                    continue;
                }
                $at = $record['generated_at'] ?? $record['recorded_at'] ?? null;
                $pdfs[] = [
                    'kind' => 'signed',
                    'disk' => $record['disk'],
                    'path' => $record['path'],
                    'rendered_at' => is_string($at) ? CarbonImmutable::parse($at)->utc() : null,
                    'state' => (string) $state,
                    'scope' => (string) ($record['scope'] ?? ''),
                    'provenance' => is_string($record['provenance'] ?? null) ? $record['provenance'] : null,
                ];
            }

            return $pdfs;
        }

        $disk = (string) config('pdf.disk', config('filesystems.default'));
        $path = (string) $submission->pdf_path;
        try {
            $modified = Storage::disk($disk)->exists($path) ? Storage::disk($disk)->lastModified($path) : null;
        } catch (Throwable) {
            $modified = null;
        }

        return [[
            'kind' => 'plain',
            'disk' => $disk,
            'path' => $path,
            'rendered_at' => $modified === null ? null : CarbonImmutable::createFromTimestamp($modified, 'UTC'),
        ]];
    }

    private function repairOne(FormSubmission $submission, array $pdf, SubmissionPdfRenderer $renderer): string
    {
        $submission = $submission->fresh(['form']);
        $form = $submission?->form;
        if ($submission === null || ! $form instanceof Form) {
            return 'gone';
        }
        $accept = fn (string $bytes) => str_starts_with($bytes, '%PDF-') && PdfImageAudit::brokenImageIcons($bytes) === 0;

        try {
            if ($pdf['kind'] === 'signed') {
                $records = $submission->meta['signed_pdf_artifacts'] ?? [];
                $current = is_array($records) ? ($records[$pdf['state']] ?? null) : null;
                if (! is_array($current) || ($current['path'] ?? null) !== $pdf['path']) {
                    return 'already_replaced';
                }
                $scope = $pdf['scope'] === 'current' ? null : (int) substr($pdf['scope'], strlen('stage-'));
                if (SignedPdfArtifact::stateHash($submission, $scope) !== $pdf['state']) {
                    return 'state_changed';
                }
                $record = app(SignedPdfArtifact::class)->repair($form, $submission, $renderer, $pdf['state'], self::REASON, $accept);
                $this->audit($submission, $pdf, $record['path'], $record['pdf_sha256']);

                return 'repaired';
            }

            if ((string) $submission->pdf_path !== $pdf['path']) {
                return 'already_replaced';
            }
            $bytes = $renderer->renderSubmission($form, $submission);
            if (! $accept($bytes)) {
                throw new \RuntimeException('The re-rendered PDF still prints a broken-image icon.');
            }
            $path = app(SubmissionPdfCache::class)->store($form, $submission, $bytes);
            $this->audit($submission, $pdf, $path, hash('sha256', $bytes));

            return 'repaired';
        } catch (SignedResponseAmendedException) {
            return 'amended_after_signing';
        } catch (Throwable $exception) {
            Log::error('pdf.image_repair.failed', [
                'submission_id' => (int) $submission->id,
                'form_id' => (int) $submission->form_id,
                'kind' => $pdf['kind'],
                'exception' => $exception::class,
            ]);
            report($exception);

            return 'failed';
        }
    }

    private function audit(FormSubmission $submission, array $pdf, string $path, string $digest): void
    {
        Log::info('pdf.image_repair.repaired', [
            'submission_id' => (int) $submission->id,
            'form_id' => (int) $submission->form_id,
            'kind' => $pdf['kind'],
            'scope' => $pdf['scope'] ?? null,
            'reason' => self::REASON,
            'replaced_path' => $pdf['path'],
            'path' => $path,
            'pdf_sha256' => $digest,
        ]);
    }

    /**
     * Signatures and other stored images among the answers, read against the
     * fields the PDF is rendered from: a signed PDF's signing-time snapshot
     * when there is one, so a field deleted since signing still counts.
     *
     * @return array{signatures:int, images:int}
     */
    private function answerImages(FormSubmission $submission): array
    {
        $counts = ['signatures' => 0, 'images' => 0];
        $data = is_array($submission->data) ? $submission->data : [];
        $snapshot = SignedPdfArtifact::appliesTo($submission) ? SignedPdfArtifact::signingFormSnapshot($submission) : null;
        $properties = $snapshot !== null ? ($snapshot['properties'] ?? []) : ($submission->form?->properties ?? []);
        foreach ((array) $properties as $property) {
            if (! is_array($property)) {
                continue;
            }
            $type = $property['type'] ?? null;
            $value = $data[$property['id'] ?? ''] ?? null;
            if (! in_array($type, ['signature', 'files'], true) || $value === null || $value === '' || $value === []) {
                continue;
            }
            foreach ((array) $value as $name) {
                if (! is_string($name) || $name === '' || str_starts_with($name, 'data:')) {
                    continue;
                }
                if ($type === 'signature') {
                    $counts['signatures']++;
                } elseif (preg_match('/\.(png|jpe?g|gif|webp|bmp|heic|heif)$/i', $name)) {
                    $counts['images']++;
                }
            }
        }

        return $counts;
    }

    /** How many parties were sent the completed round's signed PDF, as the job would address them now. */
    private function signerCopies(FormSubmission $submission, CarbonImmutable $since, CarbonImmutable $until): int
    {
        $form = $submission->form;
        if (! $form instanceof Form || $submission->routing_status !== FormSubmission::ROUTING_COMPLETED
            || $submission->routing_completed_at === null
            || $submission->routing_completed_at->lt($since) || $submission->routing_completed_at->gte($until)
            || ! DeliverSignedCopiesJob::isEnabledFor($form, $submission)) {
            return 0;
        }

        return count(array_filter(OutcomeRecipients::for($submission), fn (array $recipient) => $recipient['copy']));
    }

    private function output(array $report): void
    {
        if ($this->option('json')) {
            $this->line((string) json_encode($report, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES));

            return;
        }
        foreach ($report['items'] as $item) {
            $this->line(sprintf(
                '%s submission %d (%s%s) rendered %s: %d broken icon(s), %d drawn, answers: %d signature(s), %d image(s)%s',
                $report['mode'] === 'apply' ? '•' : '-',
                $item['submission_id'],
                $item['kind'],
                $item['scope'] ? ' ' . $item['scope'] : '',
                $item['rendered_at'],
                $item['broken_icons'],
                $item['drawn_images'],
                $item['answer_signatures'],
                $item['answer_images'],
                $item['result'] ? ' => ' . $item['result'] : '',
            ));
        }
        $this->info(sprintf(
            '%s %s..%s: scanned %d signed and %d other PDF(s); %d signed and %d other print a broken image (%d with a signature among the answers, %d form(s)); signed copies sent: %d round(s), %d recipient(s).',
            $report['mode'] === 'apply' ? 'Applied' : 'Dry run',
            $report['since'],
            $report['until'],
            $report['scanned']['signed'],
            $report['scanned']['plain'],
            $report['broken']['signed'],
            $report['broken']['plain'],
            $report['broken_with_signature_answer'],
            $report['broken_forms'],
            $report['signer_copies']['submissions'],
            $report['signer_copies']['recipients'],
        ));
        if ($report['mode'] === 'apply') {
            $this->info(sprintf('Repaired %d signed and %d other PDF(s); %d failed.', $report['repaired']['signed'], $report['repaired']['plain'], $report['failed']));
        }
        if ($report['skipped'] !== []) {
            $this->info('Skipped: ' . implode(', ', array_map(fn ($reason, $count) => "{$count} {$reason}", array_keys($report['skipped']), $report['skipped'])) . '.');
        }
    }
}
