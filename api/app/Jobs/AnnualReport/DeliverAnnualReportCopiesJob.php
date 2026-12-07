<?php

declare(strict_types=1);

namespace App\Jobs\AnnualReport;

use App\Mail\AnnualReport\AnnualReportSignedCopyMail;
use App\Models\AnnualReport\AnnualReportEvent;
use App\Models\AnnualReport\AnnualReportRequest;
use App\Models\Forms\FormSubmission;
use App\Services\AnnualReport\AnnualReportEventLog;
use App\Services\AnnualReport\AnnualReportSigning;
use App\Services\Pdf\SignedPdfArtifact;
use App\Services\Pdf\SubmissionPdfRenderer;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Queue\InteractsWithQueue;
use Illuminate\Queue\SerializesModels;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Mail;

/**
 * The signed report goes to the signer (2.4.2) and back to the representative
 * with its signing path (2.4.3) — every time, whatever the form's own email
 * settings say.
 *
 * Renders (or reuses) the authenticated signed-PDF artifact, then sends each
 * copy once: a retry after one copy went out sends only the other. Each copy
 * is an event in the request's log, with the digest of the exact bytes sent.
 */
final class DeliverAnnualReportCopiesJob implements ShouldQueue
{
    use Dispatchable;
    use InteractsWithQueue;
    use Queueable;
    use SerializesModels;

    public int $tries = 5;

    /** @var list<int> */
    public array $backoff = [30, 120, 300, 900];

    public function __construct(public readonly int $requestId)
    {
        // Never ahead of the response it is about.
        $this->afterCommit();
    }

    public function handle(SubmissionPdfRenderer $renderer, AnnualReportEventLog $log): void
    {
        $request = AnnualReportRequest::query()->with(['creator', 'workspace', 'form'])->find($this->requestId);
        if ($request === null || ! $request->isSigned() || $request->form_submission_id === null) {
            return;
        }
        $submission = FormSubmission::query()->with('form')->find($request->form_submission_id);
        if ($submission === null || $submission->form === null) {
            return;
        }

        app(SignedPdfArtifact::class)->ensure($submission->form, $submission, $renderer);
        $bytes = SignedPdfArtifact::readCurrentBytes($submission->fresh());
        $sha256 = hash('sha256', $bytes);
        $attach = strlen($bytes) <= (int) config('annual_report.attachment_max_bytes', 7 * 1024 * 1024);
        $fileName = AnnualReportSigning::signedFileName($request);

        $this->deliver($request, $log, 'signer', function () use ($request, $sha256, $bytes, $attach, $fileName) {
            Mail::to($request->client_email)->send(new AnnualReportSignedCopyMail(
                $request,
                AnnualReportSignedCopyMail::AUDIENCE_SIGNER,
                $sha256,
                $attach ? $bytes : null,
                $fileName,
                $request->client_name,
            ));

            return [$request->client_email];
        }, $sha256, $attach);

        $this->deliver($request, $log, 'representative', function () use ($request, $sha256, $bytes, $attach, $fileName) {
            $recipients = $this->representatives($request);
            foreach ($recipients as $recipient) {
                Mail::to($recipient['email'])->send(new AnnualReportSignedCopyMail(
                    $request,
                    AnnualReportSignedCopyMail::AUDIENCE_REPRESENTATIVE,
                    $sha256,
                    $attach ? $bytes : null,
                    $fileName,
                    $recipient['name'],
                    front_url('/annual-reports?request=' . $request->uuid),
                ));
            }

            return array_column($recipients, 'email');
        }, $sha256, $attach);
    }

    /**
     * Send one copy unless it already went, and record it.
     *
     * @param  callable(): list<string>  $send
     */
    private function deliver(AnnualReportRequest $request, AnnualReportEventLog $log, string $audience, callable $send, string $sha256, bool $attached): void
    {
        $copies = (array) ($request->fresh()?->copies ?? []);
        if (isset($copies[$audience]['sent_at'])) {
            return;
        }

        $recipients = $send();
        if ($recipients === []) {
            return;
        }

        DB::transaction(function () use ($request, $audience, $sha256, $attached) {
            $locked = AnnualReportRequest::query()->whereKey($request->id)->lockForUpdate()->firstOrFail();
            $copies = (array) ($locked->copies ?? []);
            $copies[$audience] = [
                'sent_at' => now()->toIso8601String(),
                'pdf_sha256' => $sha256,
                'attached' => $attached,
            ];
            $locked->forceFill(['copies' => $copies])->save();
        });

        $log->append(
            $request,
            $audience === 'signer' ? 'signed_copy_emailed_to_signer' : 'signed_copy_emailed_to_representative',
            AnnualReportEvent::ACTOR_SYSTEM,
            [],
            [
                'pdf_sha256' => $sha256,
                'attached' => $attached,
                'recipients' => count($recipients),
            ],
        );
    }

    /**
     * The representative who created the request and, when a colleague sent
     * it again, that colleague too — each only while still a member of the
     * workspace. If neither is, the workspace's admins, so the signed report
     * never goes nowhere and never to someone who left.
     *
     * @return list<array{email:string,name:string}>
     */
    private function representatives(AnnualReportRequest $request): array
    {
        $workspace = $request->workspace;
        if ($workspace === null) {
            return [];
        }
        $ids = array_values(array_unique(array_filter([
            $request->created_by !== null ? (int) $request->created_by : null,
            $request->sender()['user_id'] ?? null,
        ])));
        $members = $ids === [] ? collect() : $workspace->users()->whereKey($ids)->get();
        if ($members->isEmpty()) {
            $members = $workspace->users()->wherePivot('role', \App\Models\User::ROLE_ADMIN)->get();
        }

        return $members
            ->filter(fn ($user) => is_string($user->email) && $user->email !== '')
            ->unique(fn ($user) => strtolower((string) $user->email))
            ->map(fn ($user) => ['email' => (string) $user->email, 'name' => (string) $user->name])
            ->values()
            ->all();
    }
}
