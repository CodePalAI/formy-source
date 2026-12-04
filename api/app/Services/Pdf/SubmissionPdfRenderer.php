<?php

declare(strict_types=1);

namespace App\Services\Pdf;

use App\Http\Resources\FormResource;
use App\Http\Resources\FormSubmissionResource;
use App\Models\Forms\Form;
use App\Models\Forms\FormSubmission;
use App\Service\Forms\FormBrand;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\Factory as HttpFactory;
use Illuminate\Http\Request;
use RuntimeException;

/**
 * Formy PDF feature — server-side PDF renderer.
 *
 * Two-stage pipeline:
 *   1. Build the same form / submission JSON shape the client renderer
 *      consumes (via `FormResource` + `FormSubmissionResource`), POST it
 *      to the Nuxt internal endpoint with an HMAC-signed token, receive
 *      a standalone HTML document.
 *   2. Hand that HTML to a `PdfDriver` implementation (Browsershot in
 *      production; the no-op `NullPdfDriver` in environments without a
 *      headless Chromium) which returns the PDF bytes.
 *
 * The driver is resolved from the container so tests can bind
 * `NullPdfDriver` and assert against the HTML hop without ever booting
 * Chromium. Production wires Browsershot in `AppServiceProvider`.
 *
 * NOTE: Intentionally not declared `final` so test doubles (Mockery
 * partials in `tests/Feature/Pdf/GenerateSubmissionPdfJobTest.php`) can
 * subclass; the class is still treated as a leaf in production code.
 */
class SubmissionPdfRenderer
{
    public function __construct(
        private readonly HttpFactory $http,
        private readonly PdfDriver $driver,
        private readonly PdfPayloadSigner $signer,
        private readonly SubmissionPdfImageOptimizer $imageOptimizer,
        private ?PdfOutsideImageInliner $outsideImages = null,
    ) {
        $this->outsideImages ??= new PdfOutsideImageInliner($http, $imageOptimizer);
    }

    /**
     * Render a concrete submission to PDF bytes.
     *
     * `$upToRoutingOrder` limits the completion certificate to the approvals
     * recorded up to and including that stage, which is what makes it
     * possible to hand an owner the document as it stood after each signer
     * rather than only its final state. Null means the whole chain; zero
     * means the document exactly as the respondent submitted it.
     *
     * @throws RuntimeException When the Nuxt endpoint or the PDF driver fails.
     */
    public function renderSubmission(Form $form, FormSubmission $submission, ?int $upToRoutingOrder = null): string
    {
        return PdfLog::within(['form_id' => (int) $form->id, 'submission_id' => (int) $submission->id], function () use ($form, $submission, $upToRoutingOrder) {
            $source = $this->documentSource($form);
            $html = $this->fetchHtml(
                $this->signer->signSubmission((int) $form->id, (int) $submission->id),
                $this->buildBody($form, $submission, $upToRoutingOrder),
            );

            return $this->renderPdf($form, $submission, $html, $source);
        });
    }

    /**
     * Run a batch of renders that may share one browser (see
     * SharesBrowserSession). With a driver that has no browser to share, this
     * just runs $work.
     *
     * @template T
     *
     * @param  callable(): T  $work
     * @param  array<string, mixed>  $context  Attached to reports about the batch's browser.
     * @return T
     */
    public function withSharedBrowser(callable $work, array $context = []): mixed
    {
        return $this->driver instanceof SharesBrowserSession
            ? $this->driver->withSharedBrowser($work, $context)
            : $work();
    }

    /**
     * Render a blank-form preview (no submission row).
     *
     * @throws RuntimeException When the Nuxt endpoint or the PDF driver fails.
     */
    public function renderForm(Form $form): string
    {
        return PdfLog::within(['form_id' => (int) $form->id], function () use ($form) {
            $source = $this->documentSource($form);
            $html = $this->fetchHtml(
                $this->signer->signPreview((int) $form->id),
                $this->buildBody($form, null),
            );

            return $this->renderPdf($form, null, $html, $source);
        });
    }

    private function renderPdf(Form $form, ?FormSubmission $submission, string $html, ?string $source): string
    {
        if ($source !== null && ! DocumentPdfGateway::isOverlayHtml($html)) {
            throw new RuntimeException('The PDF render service did not return an original-document overlay.');
        }
        $pdf = $this->driver->htmlToPdf($html);

        return $source === null ? $pdf : app(DocumentPdfGateway::class)->compose(
            (int) $form->id,
            $submission === null ? null : (int) $submission->id,
            $source,
            $pdf,
        );
    }

    private function documentSource(Form $form): ?string
    {
        if ($form->document_template === null) {
            return null;
        }
        if (! $this->driver->producesRealPdfs()) {
            throw new RuntimeException('A real PDF renderer is required for original PDF documents.');
        }
        FormDocumentTemplate::validateZones(
            $form->document_template['zones'],
            $form->properties ?? [],
            $form->document_template['pages'],
        );

        return FormDocumentTemplate::readSource($form->document_template);
    }

    /**
     * @return array{token:string, form:array, submission:?array, signature_evidence:?array, locale:string, is_rtl:bool, include_hidden_fields:bool}
     */
    private function buildBody(Form $form, ?FormSubmission $submission, ?int $upToRoutingOrder = null): array
    {
        // Callers authorize downloads/jobs before entering this internal
        // projection; signed artifacts also verify their evidence first.
        // Use the resource's read-only projection so a live password cannot
        // redact the signed snapshot when a queue worker has no HTTP actor.
        $request = Request::create('/internal/pdf-render', 'GET');

        $formArray = (new FormResource($form))->asAdminView()->toArray($request);
        // The PDF wears the workspace brand wherever the form left a design
        // setting on Formy's default, and prints a letterhead only while the
        // owner's plan includes one. A signing snapshot already wears the
        // brand the signer saw, so it keeps that one.
        $formArray = FormBrand::isFrozen($form)
            ? FormBrand::restorePaperBackground($formArray)
            : FormBrand::applyToFormArray(
                $formArray,
                FormBrand::effectiveBrand($form->workspace),
                FormBrand::letterheadAllowed($form->workspace),
            );
        // A signing snapshot prints exactly the text that was sealed; the
        // document builder's sanitizer still applies to it.
        if (!FormBrand::isFrozen($form)) {
            $formArray = \App\Service\Forms\FormRichTextPurifier::purify($formArray);
        }
        // The renderer loads only Formy's storage, so an image the form shows
        // from anywhere else (a cover from Unsplash, a pasted image URL)
        // arrives inline or not at all.
        $formArray = $this->outsideImages->inline($formArray);
        $renderedSubmission = $submission !== null ? clone $submission : null;
        if ($renderedSubmission !== null && $renderedSubmission->revision > 0) {
            // A copied respondent signature must not appear to sign corrected words.
            $data = $renderedSubmission->data ?? [];
            foreach ($form->properties ?? [] as $property) {
                if (($property['type'] ?? null) === 'signature') {
                    unset($data[$property['id']]);
                }
            }
            $renderedSubmission->data = $data;
        }
        $submissionArray = $renderedSubmission !== null
            ? (new FormSubmissionResource($renderedSubmission))->toArray($request)
            : null;

        if ($submissionArray !== null) {
            // Downscale uploaded photos before the browser sees them. Chromium
            // embeds source images verbatim, so without this a few phone photos
            // produce an attachment no mail transport will accept.
            $submissionArray = $this->imageOptimizer->optimize($form, $submissionArray);
        }

        return [
            'form' => $formArray,
            'submission' => $submissionArray,
            // Secure electronic-signature evidence for the optional completion
            // certificate page. It is opt-in because this renderer produces one
            // artifact shared by email, downloads, and webhook delivery.
            'signature_evidence' => $this->includesSignatureCertificate($form)
                ? $this->buildSignatureEvidence($submission, $submissionArray, $upToRoutingOrder)
                : null,
            'locale' => $this->resolveLocale($form),
            'is_rtl' => $this->resolveIsRtl($form),
            // Hidden fields are internal plumbing the respondent never saw,
            // and this one artifact is attached to their own copy of their
            // answers. Redact by default; authors opt in per form.
            'include_hidden_fields' => $this->includesHiddenFields($form),
        ];
    }

    /**
     * Extract the captured signature-evidence bundle for the certificate
     * page, enriched with the public submission reference. Returns null when
     * the submission has no signature trail (so no certificate is rendered).
     *
     * @param  array|null  $submissionArray  The serialised submission payload.
     * @return array{signed_at:?string, hash_algorithm:string, document_hash:?string, ip_address:?string, user_agent:?string, submitted_at:?string, reference:?string, consent:?array, audit_trail:?array, identity:?array}|null
     */
    private function buildSignatureEvidence(?FormSubmission $submission, ?array $submissionArray, ?int $upToRoutingOrder = null): ?array
    {
        if ($submission === null) {
            return null;
        }

        $evidence = $submission->meta['signature_evidence'] ?? null;
        if ($submission->revision > 0) {
            $evidence = null;
        }
        $participants = $this->buildParticipantEvidence($submission, $upToRoutingOrder);
        $skippedSteps = $this->buildSkippedSteps($submission, $upToRoutingOrder);
        if ((! is_array($evidence) || $evidence === []) && $participants === null) {
            return null;
        }
        $evidence = is_array($evidence) ? $evidence : [];

        $payload = [
            'signed_at' => $evidence['signed_at'] ?? null,
            'hash_algorithm' => $evidence['hash_algorithm'] ?? 'sha256',
            'document_hash' => $evidence['document_hash'] ?? FormSubmission::computeDocumentHash($submission->data),
            'ip_address' => $evidence['ip_address'] ?? null,
            'user_agent' => $evidence['user_agent'] ?? null,
            'submitted_at' => $submission->created_at?->toIso8601String(),
            'reference' => $submissionArray['submission_id'] ?? null,
            // Intent-to-sign consent + signing-journey audit trail, surfaced on
            // the completion certificate so the signed PDF carries the full
            // defensible record, not just the signing context.
            'consent' => is_array($evidence['consent'] ?? null) ? $evidence['consent'] : null,
            'audit_trail' => is_array($evidence['audit_trail'] ?? null) ? $evidence['audit_trail'] : null,
            // Verified signer identity (email OTP), when captured.
            'identity' => is_array($evidence['identity'] ?? null) ? $evidence['identity'] : null,
            // Everyone else who signed or approved this document. Without it
            // the certificate describes only the first signature and silently
            // omits the managers whose approval is the reason the document
            // took effect — which is precisely what a dispute turns on.
            'participants' => $participants,
            // Optional steps the round passed over because nobody was named
            // for them. Listing them says the chain is complete as recorded,
            // rather than leaving a reader to wonder where a signer went.
            'skipped_steps' => $skippedSteps,
            // Company stamps the respondent signed over ("חתימה וחותמת"):
            // a small copy of each as stored, with the hash the evidence
            // sealed, so the record page shows exactly which stamp it was.
            'stamps' => $submission->form
                ? \App\Services\Signature\SignatureStamps::certificateEntries($submission->form, $evidence['stamps'] ?? null)
                : null,
        ];

        // An annual report's signing path (creator, creation time, sender and
        // their IP, the attestation, the read confirmation and the event log).
        // Only present for that mode, so every other certificate is unchanged.
        if (is_array($evidence['annual_report'] ?? null)) {
            $payload['annual_report'] = $evidence['annual_report'];
        }

        return $payload;
    }

    /**
     * The approval chain, as it actually executed, for the certificate.
     *
     * Only the current revision: earlier rounds were superseded when the
     * document changed, and printing decisions made against text that no
     * longer exists would misrepresent what each person agreed to.
     *
     * @return array<int,array<string,mixed>>|null
     */
    private function buildParticipantEvidence(FormSubmission $submission, ?int $upToRoutingOrder = null): ?array
    {
        if ($submission->routing_status === null) {
            return null;
        }

        $participants = $submission->participants()
            ->where('revision', $submission->revision)
            // Rendering the document as it stood after a given stage: a
            // certificate that listed approvals nobody had given yet would
            // misdate the record it exists to prove.
            ->when($upToRoutingOrder !== null, fn ($query) => $query->where('routing_order', '<=', $upToRoutingOrder))
            ->orderBy('routing_order')
            ->get()
            // A recorded decision, not merely a completed row. Copy
            // recipients are created already complete because the chain never
            // waits for them, and printing somebody who was only sent a copy
            // as though they approved the document would misstate who agreed
            // to what.
            ->filter(fn ($participant) => $participant->decision !== null);

        if ($participants->isEmpty()) {
            return null;
        }

        // Whether the chain still re-derives to the tips we stored. A
        // certificate that cannot say this is an assertion by our database
        // rather than evidence.
        $integrity = \App\Services\Signing\SigningChainEvidence::verify($submission);

        return $participants->map(fn ($participant) => [
            'name' => $participant->name ?: $participant->label,
            'email' => $participant->email,
            'action' => $participant->action,
            'decision' => $participant->decision,
            'decided_at' => optional($participant->completed_at)->toIso8601String(),
            'ip_address' => $participant->meta['decided_ip'] ?? null,
            'comment' => $participant->decision_comment,
            // The signature itself. Capturing it and then never producing it
            // leaves exactly the evidentiary hole the column was added to
            // close, moved one step later.
            'signature' => $participant->signature,
            'signature_kind' => $participant->signature_kind,
            'chain_tip' => $participant->evidence_chain_tip,
            'chain_intact' => $integrity['intact'],
            'verification' => $this->participantVerification($participant),
            // Several signers on this document received their links at one
            // address, so the address alone does not tell them apart.
            'shared_email' => (int) ($participant->meta['shared_email'] ?? 0) > 1,
            'identity_statement' => $this->participantStatement($participant),
            // The company stamp this signer signed over. A drawn signature
            // above is the composite, so the stamp is already in the picture;
            // this says how and when it got there, and which image it was.
            'stamp' => $this->participantStamp($participant, $submission->form),
        ])->values()->all();
    }

    /**
     * @return array{source: ?string, applied_at: ?string, stamp_sha256: string, typed?: true, image?: ?string}|null
     */
    private function participantStamp($participant, ?Form $form): ?array
    {
        $stamp = is_array($participant->meta) ? ($participant->meta['stamp'] ?? null) : null;
        $summary = \App\Services\Signature\SignatureStamps::summary($stamp);
        if ($summary === null) {
            return null;
        }
        $summary['stamp_sha256'] = $stamp['stamp_sha256'];

        // A name typed instead of drawn is kept as typed, with the stamp
        // beside it rather than inside a picture. The record shows the
        // stored stamp under the typed name, so it says what was signed.
        $typed = $participant->signature_kind === 'typed'
            || (is_string($participant->signature) && str_starts_with($participant->signature, 'typed:'));
        if ($typed && $form !== null) {
            $summary['typed'] = true;
            $summary['image'] = \App\Services\Signature\SignatureStamps::thumbnailDataUrl($form, $stamp['files']['stamp'] ?? null, 720);
        }

        return $summary;
    }

    /**
     * The one-time code a participant confirmed before deciding: by which
     * channel, to which masked destination, and whether that destination
     * was a mailbox other signers also use. Null when no code was confirmed.
     *
     * @return array{method:string, destination:?string, verified_at:?string, shared_mailbox:bool, fallback:bool}|null
     */
    private function participantVerification($participant): ?array
    {
        $meta = is_array($participant->meta) ? $participant->meta : [];
        $method = $meta['identity_method'] ?? null;
        if (! in_array($method, ['email_otp', 'sms_otp', 'whatsapp_otp'], true) || empty($meta['identity_verified_at'])) {
            return null;
        }

        return [
            'method' => $method,
            'destination' => is_string($meta['identity_destination'] ?? null) ? $meta['identity_destination'] : null,
            'verified_at' => (string) $meta['identity_verified_at'],
            'shared_mailbox' => ($meta['identity_shared_mailbox'] ?? false) === true,
            'fallback' => ! empty($meta['otp_channel_fallback']),
        ];
    }

    /**
     * The name a participant typed, and declared to be their own, before
     * deciding on a document sent to an address other signers share. The
     * network details stay in the sealed chain; the certificate prints what
     * the signer said and when.
     *
     * @return array{typed_name:string, expected_name:?string, matches_expected:?bool, declared_at:?string}|null
     */
    private function participantStatement($participant): ?array
    {
        $statement = is_array($participant->meta) ? ($participant->meta['identity_statement'] ?? null) : null;
        if (! is_array($statement) || ! is_string($statement['typed_name'] ?? null) || $statement['typed_name'] === '') {
            return null;
        }

        return [
            'typed_name' => $statement['typed_name'],
            'expected_name' => is_string($statement['expected_name'] ?? null) && $statement['expected_name'] !== '' ? $statement['expected_name'] : null,
            'matches_expected' => is_bool($statement['matches_expected'] ?? null) ? $statement['matches_expected'] : null,
            'declared_at' => is_string($statement['declared_at'] ?? null) ? $statement['declared_at'] : null,
        ];
    }

    /**
     * Optional steps the current revision skipped because the form named
     * nobody for them, in signing order.
     *
     * @return list<array{label:?string, action:?string, routing_order:int, reason:string}>|null
     */
    private function buildSkippedSteps(FormSubmission $submission, ?int $upToRoutingOrder = null): ?array
    {
        $byRevision = is_array($submission->meta) ? ($submission->meta['signing_skipped_steps'] ?? null) : null;
        if (! is_array($byRevision)) {
            return null;
        }

        $entries = $byRevision[$submission->revision] ?? null;
        if (! is_array($entries) || $entries === []) {
            return null;
        }

        $rows = [];
        foreach ($entries as $entry) {
            if (! is_array($entry)) {
                continue;
            }
            $order = (int) ($entry['routing_order'] ?? 0);
            if ($upToRoutingOrder !== null && $order > $upToRoutingOrder) {
                continue;
            }
            $rows[] = [
                'label' => is_string($entry['label'] ?? null) && $entry['label'] !== '' ? $entry['label'] : null,
                'action' => is_string($entry['action'] ?? null) ? $entry['action'] : null,
                'routing_order' => $order,
                'reason' => is_string($entry['reason'] ?? null) ? $entry['reason'] : 'optional_field_empty',
            ];
        }

        usort($rows, fn (array $a, array $b) => $a['routing_order'] <=> $b['routing_order']);

        return $rows === [] ? null : $rows;
    }

    private function includesSignatureCertificate(Form $form): bool
    {
        $settings = (array) ($form->pdf_settings ?? []);

        return ! empty($settings['include_signature_certificate']);
    }

    private function includesHiddenFields(Form $form): bool
    {
        $settings = (array) ($form->pdf_settings ?? []);

        return ! empty($settings['include_hidden_fields']);
    }

    private function resolveLocale(Form $form): string
    {
        // Form does not currently carry a per-form locale column; default
        // to the application locale so Hebrew-first installs render
        // Hebrew labels even for legacy forms. When Phase-3 introduces a
        // per-form locale column this can branch.
        return (string) (config('app.locale') ?: 'en');
    }

    private function resolveIsRtl(Form $form): bool
    {
        $locale = $this->resolveLocale($form);

        // Mirror the small RTL allowlist used by `useAppDirection.js`. A
        // shared config would be nicer; not worth a Phase-1 refactor.
        return in_array($locale, ['he', 'ar', 'fa', 'ur'], true);
    }

    /**
     * @param array{form:array, submission:?array, signature_evidence:?array, locale:string, is_rtl:bool, include_hidden_fields:bool} $body
     */
    private function fetchHtml(string $token, array $body): string
    {
        $url = (string) config('pdf.html_render_url');
        if ($url === '') {
            throw new RuntimeException('Formy PDF render URL is not configured (pdf.html_render_url).');
        }

        try {
            $response = $this->http
                ->timeout((int) config('pdf.browsershot.timeout', 30))
                ->acceptJson()
                ->asJson()
                ->withoutRedirecting()
                ->post($url, ['token' => $token, ...$body]);
        } catch (ConnectionException $exception) {
            throw new RuntimeException(
                'Could not reach the Formy PDF render endpoint: '.$exception->getMessage(),
                previous: $exception,
            );
        }

        if (! $response->successful()) {
            throw new RuntimeException(sprintf(
                'Formy PDF render endpoint returned %d: %s',
                $response->status(),
                $this->truncate($response->body(), 500),
            ));
        }

        $html = $response->body();
        if (! str_starts_with(ltrim($html), '<!doctype') && ! str_starts_with(ltrim($html), '<!DOCTYPE')) {
            throw new RuntimeException('Formy PDF render endpoint did not return an HTML document.');
        }

        return $html;
    }

    private function truncate(string $value, int $max): string
    {
        // Character-based, not byte-based: the render endpoint's body is
        // arbitrary UTF-8 (Hebrew error pages included), and cutting at byte
        // $max would split a multi-byte sequence, leaving invalid UTF-8 in the
        // exception message — which then makes json_encode() of the log context
        // return false.
        return mb_strlen($value) <= $max ? $value : mb_substr($value, 0, $max).'…';
    }
}
