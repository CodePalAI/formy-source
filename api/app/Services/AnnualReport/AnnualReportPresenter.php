<?php

declare(strict_types=1);

namespace App\Services\AnnualReport;

use App\Models\AnnualReport\AnnualReportEvent;
use App\Models\AnnualReport\AnnualReportRequest;
use App\Models\Forms\FormSubmission;
use App\Services\Pdf\FormDocumentTemplate;
use App\Services\Pdf\SignedPdfArtifact;
use RuntimeException;

/**
 * How a request looks to the representative who sent it: the list row, and
 * the full record with its signing path, attestation and event log.
 */
final class AnnualReportPresenter
{
    public function __construct(private readonly AnnualReportEventLog $log)
    {
    }

    /**
     * @return array<string,mixed>
     */
    public function summary(AnnualReportRequest $request): array
    {
        $request->loadMissing('form');
        $form = $request->form;

        return [
            'id' => (string) $request->uuid,
            'client_name' => $request->client_name,
            'client_email' => $request->client_email,
            'client_phone_masked' => AnnualReportRequests::maskPhone($request->client_phone),
            'tax_year' => $request->tax_year,
            'status' => $request->displayStatus(),
            'identity_method' => $request->identity_method,
            'delivery_channel' => $request->delivery_channel,
            'file_name' => $request->source_file_name,
            'page_count' => (int) $request->source_page_count,
            'created_at' => $request->created_at?->toIso8601String(),
            'sent_at' => $request->sent_at?->toIso8601String(),
            'expires_at' => $request->expires_at?->toIso8601String(),
            'signed_at' => $request->signed_at?->toIso8601String(),
            'form' => $form === null ? null : [
                'id' => (int) $form->id,
                'slug' => (string) $form->slug,
                'title' => (string) $form->title,
            ],
            'submission_id' => $request->form_submission_id,
            'signed_pdf_available' => $request->isSigned() && $request->form_submission_id !== null,
        ];
    }

    /**
     * @return array<string,mixed>
     */
    public function detail(AnnualReportRequest $request): array
    {
        $request->loadMissing(['form', 'creator']);
        $attestation = (array) ($request->attestation ?? []);
        $integrity = $this->log->verify($request);

        return $this->summary($request) + [
            'passcode_hint' => $request->passcode_hint,
            'source_sha256' => $request->source_sha256,
            'byte_length' => (int) $request->source_byte_length,
            'created_by' => [
                'name' => $request->creator?->name,
                'email' => $request->creator?->email,
            ],
            'created_ip' => $request->created_ip,
            'sent_by' => [
                'name' => $request->sender()['name'],
                'email' => $request->sender()['email'],
            ],
            'sent_ip' => $request->sent_ip,
            'attestation' => [
                'identification' => $attestation['identification'] ?? null,
                'contact_ownership' => (bool) ($attestation['contact_ownership'] ?? false),
                'sms_consent' => (bool) ($attestation['sms_consent'] ?? false),
                'version' => $attestation['version'] ?? null,
                'statement_sha256' => $attestation['statement_sha256'] ?? null,
                'attested_at' => $attestation['attested_at'] ?? null,
                'attested_by' => [
                    'name' => $attestation['attested_by']['name'] ?? null,
                    'email' => $attestation['attested_by']['email'] ?? null,
                ],
                'ip' => $attestation['ip'] ?? null,
            ],
            'identity_verification' => $this->verification($request),
            'read_confirmation' => $this->readConfirmation($request),
            'events' => $request->events()->get()->map(fn (AnnualReportEvent $event) => [
                'seq' => $event->seq,
                'type' => $event->type,
                'actor' => $event->actor,
                'at' => $event->occurred_at,
                'ip' => $event->ip,
                'user_agent' => $event->user_agent,
                'meta' => $event->meta ?? (object) [],
                'hash' => $event->hash,
            ])->values()->all(),
            'event_log' => [
                'intact' => $integrity['intact'],
                'event_count' => $integrity['event_count'],
                'chain_tip' => $integrity['chain_tip'],
                'broken_at' => $integrity['broken_at'],
            ],
            'document_integrity' => $this->documentIntegrity($request),
            'signed_pdf' => $this->signedPdf($request),
            'copies' => $request->copies ?? (object) [],
        ];
    }

    /** Does the form still hold the exact bytes that were sent? */
    private function documentIntegrity(AnnualReportRequest $request): string
    {
        $template = $request->form?->document_template;
        if (! is_array($template)) {
            return 'missing';
        }
        if (($template['sha256'] ?? null) !== $request->source_sha256) {
            return 'changed';
        }
        try {
            FormDocumentTemplate::readSource($template);
        } catch (RuntimeException) {
            return 'missing';
        }

        return 'intact';
    }

    /**
     * @return array{available:bool,sha256:?string,status:string}
     */
    private function signedPdf(AnnualReportRequest $request): array
    {
        if (! $request->isSigned() || $request->form_submission_id === null) {
            return ['available' => false, 'sha256' => null, 'status' => 'not_signed'];
        }
        $submission = FormSubmission::query()->find($request->form_submission_id);
        if ($submission === null) {
            return ['available' => false, 'sha256' => null, 'status' => 'missing'];
        }
        $verification = SignedPdfArtifact::verification($submission);

        return [
            'available' => true,
            'sha256' => $verification['pdf_sha256'] ?? null,
            'status' => $verification['status'],
        ];
    }

    /** @return array<string,mixed>|null */
    private function verification(AnnualReportRequest $request): ?array
    {
        $verification = $request->identity_verification;
        if (! is_array($verification)) {
            return null;
        }
        // The verification that led to the signature. A later one, to download
        // the signed copy, is in the event log.
        unset($verification['session_id'], $verification['after_signing']);

        return $verification;
    }

    /** @return array<string,mixed>|null */
    private function readConfirmation(AnnualReportRequest $request): ?array
    {
        $read = $request->read_confirmation;
        if (! is_array($read)) {
            return null;
        }
        unset($read['session_id']);

        return $read;
    }
}
