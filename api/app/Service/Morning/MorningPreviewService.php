<?php

namespace App\Service\Morning;

use App\Models\Forms\Form;
use App\Models\Forms\FormSubmission;
use App\Models\Morning\MorningConnection;
use App\Service\Morning\Config\MorningIntegrationSettings;
use Illuminate\Support\Facades\Cache;

/**
 * Builds the document Morning *would* create, without creating anything.
 *
 * This is the only honest way to let an admin approve a fiscal configuration:
 * an issued document cannot be edited or deleted, so the approval has to
 * happen against the provider's own rendering rather than Formy's guess at
 * it. The preview endpoint may search clients but must never create or
 * enrich one, issue a document, or send an email.
 *
 * A successful preview mints a short-lived token bound to a fingerprint of
 * everything the preview depended on. Activation requires that token, so
 * editing any mapping — or rotating the connection's credentials — silently
 * invalidates the approval instead of carrying it forward.
 */
class MorningPreviewService
{
    /**
     * Deliberately short. A preview is evidence about the provider's current
     * state, and stale evidence is what lets a broken configuration go live.
     */
    private const TOKEN_TTL = 1800;

    public function __construct(
        private readonly MorningClient $client,
        private readonly MorningPayloadBuilder $payloadBuilder,
        private readonly MorningConfigurationValidator $validator,
    ) {
    }

    /**
     * @param array<string, mixed> $sample submission answers keyed by field id
     * @return array<string, mixed>
     */
    public function preview(
        Form $form,
        MorningIntegrationSettings $settings,
        ?MorningConnection $connection,
        array $sample,
    ): array {
        $problems = $this->validator->problems($form, $settings, $connection);

        if ($this->validator->hasBlockingProblem($problems) || $connection === null) {
            return [
                'ok' => false,
                'stage' => 'configuration',
                'problems' => $problems,
            ];
        }

        // Field mappings have nothing to resolve against without answers, and
        // reporting every one of them as "missing" would hide the real cause.
        if ($sample === [] && $settings->referencedFieldIds() !== []) {
            return [
                'ok' => false,
                'stage' => 'sample',
                'problems' => array_merge($problems, [[
                    'code' => 'sample_required',
                    'field' => null,
                    'severity' => 'error',
                ]]),
            ];
        }

        // A preview always uses a placeholder reference: the real one is
        // derived from the submission at issuance, and minting a real-looking
        // one here would pollute reconciliation searches.
        $reference = MorningPayloadBuilder::buildReference(0, 0);

        try {
            $payload = $this->payloadBuilder->build($settings, $sample, $reference);
        } catch (MorningValueException $e) {
            return [
                'ok' => false,
                'stage' => 'mapping',
                'problems' => array_merge($problems, [[
                    'code' => $e->reason,
                    'field' => $e->field,
                    'severity' => 'error',
                    'message' => $e->getMessage(),
                ]]),
            ];
        }

        try {
            $response = $this->client->postSafe($connection, 'documents/preview', $payload->body);
        } catch (MorningApiException $e) {
            app(MorningTelemetry::class)->record(MorningTelemetry::PREVIEW_FAILED, [
                'form_id' => $form->id,
                'workspace_id' => $form->workspace_id,
                'code' => $e->errorCode ?? 'provider_error',
                'stage' => 'provider',
            ]);

            return [
                'ok' => false,
                'stage' => 'provider',
                'problems' => array_merge($problems, [[
                    'code' => $e->errorCode ?? 'provider_error',
                    'field' => null,
                    'severity' => 'error',
                    'message' => $e->getMessage(),
                ]]),
                'outcome' => $e->outcome->value,
            ];
        }

        $fingerprint = $this->validator->previewFingerprint($form, $settings, $connection);
        Cache::put($this->tokenKey($form, $fingerprint), now()->toIso8601String(), self::TOKEN_TTL);

        return [
            'ok' => true,
            'stage' => 'provider',
            'problems' => $problems,
            'fingerprint' => $fingerprint,
            'expires_in' => self::TOKEN_TTL,
            'request' => $payload->redacted(),
            'document' => $this->sanitizeProviderPreview($response),
        ];
    }

    /**
     * Was this exact configuration previewed successfully, recently?
     */
    public function hasFreshPreview(
        Form $form,
        MorningIntegrationSettings $settings,
        ?MorningConnection $connection,
    ): bool {
        $fingerprint = $this->validator->previewFingerprint($form, $settings, $connection);

        return Cache::has($this->tokenKey($form, $fingerprint));
    }

    private function tokenKey(Form $form, string $fingerprint): string
    {
        return 'morning:preview:' . $form->id . ':' . $fingerprint;
    }

    /**
     * Keep only what an admin needs to check the document.
     *
     * The preview response has exactly one field: `file`, a Base64-encoded
     * PDF. It carries no amount, VAT or currency breakdown — the fields this
     * previously allow-listed do not exist on it, so the preview document was
     * always an empty object and the editor's summary table always blank. The
     * numbers shown to the admin come from the request we built, which is the
     * more honest source anyway: it is what Formy will send.
     *
     * The PDF is passed through so the admin sees the real rendered document,
     * but bounded — a preview is a convenience, not a reason to push an
     * unbounded blob through a JSON response.
     *
     * Also used by the connection sample preview, which renders a made-up
     * quotation to show which business a connection belongs to.
     *
     * @param array<string, mixed> $response
     * @return array<string, mixed>
     */
    public function sanitizeProviderPreview(array $response): array
    {
        $file = $response['file'] ?? null;

        if (!is_string($file) || $file === '') {
            return ['available' => false];
        }

        $max = (int) config('morning.preview_max_file_bytes', 2_000_000);

        if (strlen($file) > $max) {
            return ['available' => false, 'reason' => 'too_large'];
        }

        return [
            'available' => true,
            'mime' => 'application/pdf',
            'file' => $file,
        ];
    }

    /**
     * Resolve a saved submission into the answers map the builder expects.
     *
     * Only completed submissions are eligible: a partial one is not what the
     * integration will ever receive, so previewing against it would approve a
     * configuration nobody verified.
     *
     * @return array<string, mixed>
     */
    public function sampleFromSubmission(Form $form, int $submissionId): array
    {
        $submission = FormSubmission::query()
            ->where('form_id', $form->id)
            ->where('status', FormSubmission::STATUS_COMPLETED)
            ->findOrFail($submissionId);

        return (array) $submission->data;
    }
}
