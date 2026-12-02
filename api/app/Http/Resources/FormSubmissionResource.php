<?php

namespace App\Http\Resources;

use App\Http\Resources\Payments\FormPaymentResource;
use App\Service\Forms\ExternalSubmissionFileLinkPolicy;
use App\Service\Forms\RepeaterSnapshot;
use App\Service\Storage\FilenameUrlEncoder;
use Illuminate\Http\Resources\Json\JsonResource;
use Illuminate\Support\Facades\URL;
use Stevebauman\Purify\Facades\Purify;
use App\Service\Forms\SubmissionUrlService;
use App\Service\Forms\SubmissionAttribution;
use App\Service\Forms\SubmissionFilePathService;
use App\Service\Forms\Submissions\SubmissionRevision;

/**
 * @property array $data
 */
class FormSubmissionResource extends JsonResource
{
    public bool $publiclyAccessed = false;
    private bool $editablePublicResponse = false;

    /**
     * The submission answers as presented by this resource. Kept apart from
     * the model's own `data` attribute so presentation never writes a dynamic
     * property (deprecated since PHP 8.2) or touches the model.
     */
    private ?array $presentedData = null;

    /**
     * Transform the resource into an array.
     *
     * @param  \Illuminate\Http\Request  $request
     * @return array|\Illuminate\Contracts\Support\Arrayable|\JsonSerializable
     */
    public function toArray($request)
    {
        // Single-pass transform: files/signatures → signed URLs, rich_text → purified HTML
        $this->transformDataByFieldTypes();

        if (!$this->publiclyAccessed) {
            $this->addExtraData();
        }

        $publicData = [
            'data' => $this->presentedData(),
            'completion_time' => $this->completion_time,
        ];
        if (!$this->publiclyAccessed || $this->editablePublicResponse) {
            $publicData += [
                'form_revision' => $this->form->definition_revision,
                'submission_revision' => $this->submission_revision,
                'etag' => $this->editablePublicResponse
                    ? SubmissionRevision::publicEtag($this->resource)
                    : SubmissionRevision::ownerEtag($this->resource),
            ];
        }

        if ($this->publiclyAccessed) {
            return array_merge($publicData, ['submission_id' => $this->public_id]);
        }

        // Built only for owner-side reads. `getSubmissionIdentifier()` lazily
        // backfills `public_id` and must not run for a publicly accessed
        // submission, where it can legitimately be absent.
        $privateData = [
            'form_id' => $this->form_id,
            'id' => $this->id,
            'submission_id' => SubmissionUrlService::getSubmissionIdentifier($this->resource),
            'is_signed' => (bool) $this->is_signed,
            'signing' => $this->routingSummary(),
        ];

        // Campaign attribution is exposed nested so API consumers get a stable
        // `meta.attribution` object. `meta` is omitted entirely when the
        // submission carries nothing to put in it.
        $meta = [];

        $attribution = ($this->meta ?? [])['attribution'] ?? null;
        if (is_array($attribution) && !empty($attribution)) {
            $meta['attribution'] = $attribution;
        }

        // How each repeatable group looked when this response was collected.
        // A group answer is keyed by child field id, so a reader that only has
        // today's definition relabels a March response with a column added in
        // July. Owner-side only: the public branch above has already returned,
        // and this carries labels for answers a public reader must not see.
        $repeaters = ($this->meta ?? [])[RepeaterSnapshot::META_KEY] ?? null;
        if (is_array($repeaters) && !empty($repeaters)) {
            $meta[RepeaterSnapshot::META_KEY] = $repeaters;
        }

        // Formy batch fill: which run and list row made this response, and
        // who ran it ("נוצרה במילוי מרוכז על ידי …").
        if ($batchFill = \App\Services\BatchFill\BatchFillProvenance::fromMeta($this->meta ?? [])) {
            $meta['batch_fill'] = $batchFill;
        }

        // "חתימה וחותמת": which signatures were drawn over a company stamp,
        // how the signer got it and when. The hashes stay in the evidence.
        $stamps = \App\Services\Signature\SignatureStamps::summaries(($this->meta ?? [])['signature_stamps'] ?? null);
        if ($stamps !== []) {
            $meta['signature_stamps'] = $stamps;
        }

        if ($meta !== []) {
            $privateData['meta'] = $meta;
        }

        // Where the response's payment stands, as the server verified it.
        // Omitted when the response owes nothing.
        if ($payment = $this->ownerPayment($request)) {
            $privateData['payment'] = $payment;
        }

        return array_merge($publicData, $privateData);
    }

    private function ownerPayment($request): ?array
    {
        if (!$this->resource->exists && !$this->resource->relationLoaded('payment')) {
            return null;
        }

        $payment = $this->resource->relationLoaded('payment')
            ? $this->resource->payment
            : $this->resource->payment()->with(['paidAttempt', 'issueAttempts'])->first();

        return $payment === null ? null : (new FormPaymentResource($payment))->toArray($request);
    }

    public function publiclyAccessed($publiclyAccessed = true)
    {
        $this->publiclyAccessed = $publiclyAccessed;
        $this->editablePublicResponse = false;
        return $this;
    }

    public function editablePublicResponse(): self
    {
        $this->publiclyAccessed = true;
        $this->editablePublicResponse = true;

        return $this;
    }

    private function addExtraData()
    {
        $extraData = [
            'status' => $this->status,
            'created_at' => $this->created_at->toISOString(),
            'id' => $this->id,
            'submission_id' => SubmissionUrlService::getSubmissionIdentifier($this->resource)
        ];
        if ($this->form->enable_ip_tracking && $this->form->hasFeature('ip_tracking') && !empty($this->meta)) {
            $extraData['ip_address'] = $this->meta['ip_address'] ?? null;
        }

        // The submissions table renders rows straight off `data`, so campaign
        // attribution is also flattened in under its namespaced column id.
        // The `meta.` prefix keeps it from colliding with a field literally
        // named `utm_source`; the table uses a literal-key accessor because
        // TanStack would otherwise read the dots as a nested path.
        foreach (($this->meta ?? [])['attribution'] ?? [] as $parameter => $value) {
            $extraData[SubmissionAttribution::columnId($parameter)] = $value;
        }

        // Formy batch fill: flattened the same way, so the table can show who
        // created the response from a list.
        if (($batchFill = \App\Services\BatchFill\BatchFillProvenance::display($this->meta ?? [])) !== null) {
            $extraData[\App\Services\BatchFill\BatchFillProvenance::COLUMN_ID] = $batchFill;
        }

        $this->presentedData = array_merge($this->presentedData(), $extraData);
    }

    /**
     * Where a routed document currently stands.
     *
     * Kept outside `data` deliberately: `data` is merged with the
     * respondent's own answers and is keyed by field id, so a form with a
     * question whose id collided with one of these keys would have its answer
     * silently overwritten. Routing state also belongs to the document rather
     * than to what anyone typed into it.
     */
    private function routingSummary(): ?array
    {
        if ($this->routing_status === null) {
            return null;
        }

        $participants = $this->participants
            ->where('revision', $this->revision)
            ->sortBy('routing_order')
            ->values();

        // Optional steps that this revision went without, because the answer
        // that would have named their person was left empty. Shown to the
        // owner as a muted row, so a round that went to two people out of a
        // possible four reads as deliberate rather than as two lost signers.
        $skipped = ($this->meta ?? [])['signing_skipped_steps'][(string) $this->revision] ?? [];

        return [
            'status' => $this->routing_status,
            // Surfaced to the owner rather than only to the certificate: if a
            // chain has been tampered with, they need to know before they act
            // on the document, not after they print it.
            'integrity' => \App\Services\Signing\SigningChainEvidence::verify($this->resource),
            'current_routing_order' => $this->current_routing_order,
            'started_at' => optional($this->routing_started_at)->toIso8601String(),
            'completed_at' => optional($this->routing_completed_at)->toIso8601String(),
            'revision' => $this->revision,
            'participants' => $participants->map(fn ($participant) => [
                'id' => $participant->id,
                'routing_order' => $participant->routing_order,
                'label' => $participant->label,
                'name' => $participant->name,
                'email' => $participant->email,
                'action' => $participant->action,
                'status' => $participant->status,
                'decision' => $participant->decision,
                'comment' => $participant->decision_comment,
                'invited_at' => optional($participant->invited_at)->toIso8601String(),
                'first_viewed_at' => optional($participant->first_viewed_at)->toIso8601String(),
                'acted_at' => optional($participant->completed_at)->toIso8601String(),
                'expires_at' => optional($participant->token_expires_at)->toIso8601String(),
                // Several people were sent links at one mailbox. Each still
                // has their own link, but the owner should know that the
                // mailbox alone does not say which of them acted.
                'shared_email' => is_int(($participant->meta ?? [])['shared_email'] ?? null),
                'identity_statement' => self::identityStatementSummary($participant->meta ?? []),
                // The company stamp this signer signed over, when they did.
                'stamp' => \App\Services\Signature\SignatureStamps::summary(($participant->meta ?? [])['stamp'] ?? null),
            ])->all(),
            'skipped_steps' => array_values(array_map(fn ($skip) => [
                'step_id' => $skip['step_id'] ?? null,
                'routing_order' => $skip['routing_order'] ?? null,
                'label' => $skip['label'] ?? null,
                'action' => $skip['action'] ?? null,
                'reason' => $skip['reason'] ?? null,
                'skipped_at' => $skip['skipped_at'] ?? null,
            ], is_array($skipped) ? array_filter($skipped, 'is_array') : [])),
        ];
    }

    /**
     * The name a signer typed when their mailbox was shared with others.
     *
     * A statement they made, not a check anybody ran: the owner sees what was
     * typed and whether it matched the name the step expected, nothing more.
     */
    private static function identityStatementSummary(array $meta): ?array
    {
        $statement = $meta['identity_statement'] ?? null;
        if (!is_array($statement) || !is_string($statement['typed_name'] ?? null)) {
            return null;
        }

        return [
            'typed_name' => $statement['typed_name'],
            'expected_name' => is_string($statement['expected_name'] ?? null) ? $statement['expected_name'] : null,
            'matches_expected' => is_bool($statement['matches_expected'] ?? null) ? $statement['matches_expected'] : null,
            'declared_at' => is_string($statement['declared_at'] ?? null) ? $statement['declared_at'] : null,
        ];
    }

    /**
     * Transform data based on field types in a single pass.
     */
    private function transformDataByFieldTypes(): void
    {
        $data = $this->presentedData();
        $formFields = collect($this->form->properties)->concat(collect($this->form->removed_properties));
        $fileLinkExpiresAt = null;

        foreach ($formFields as $field) {
            $fieldId = $field['id'] ?? null;
            $type = $field['type'] ?? null;
            if (!$fieldId || !array_key_exists($fieldId, $data)) {
                continue;
            }

            $value = $data[$fieldId];

            // Files and signatures → signed URLs array. A `url` field with
            // `file_upload` collects a file too, and its answer is the same
            // list of stored names — left out, the dashboard rendered it as a
            // link to a bare file name that resolved to nothing.
            if (SubmissionFilePathService::carriesUploads($field) && !empty($value)) {
                // The dashboard keeps a submissions table open for long
                // stretches, so these links must outlive the page view. Use the
                // same workspace-configurable window as every other submission
                // file link (default 24h) instead of a few minutes, otherwise
                // thumbnails stop rendering and downloads return a 403 JSON
                // body once the link silently expires.
                $fileLinkExpiresAt ??= $this->submissionFileLinkExpiration();

                $fileItems = is_array($value) ? $value : [$value];
                $mapped = collect($fileItems)
                    ->filter(fn ($file) => !is_null($file) && $file !== '')
                    ->map(function ($file) use ($fileLinkExpiresAt) {
                        $file = (string) $file;

                        // Editing a submission round-trips the signed URL back through
                        // StoreFormSubmissionJob, which can persist the already-encoded
                        // basename. Decoding first keeps this idempotent, otherwise a
                        // Hebrew filename gets base64url-encoded twice and the signed
                        // route resolves to a name that is not on disk.
                        if (FilenameUrlEncoder::isEncoded($file)) {
                            $file = FilenameUrlEncoder::decode($file);
                        }

                        // Use base64url encoding to avoid URL encoding issues with special characters
                        // See: https://github.com/OpnForm/OpnForm/issues/1024
                        $encodedFilename = FilenameUrlEncoder::encode($file);

                        return [
                            'file_url' => URL::publicSignedRoute(
                                'open.forms.submissions.file',
                                [$this->form_id, $encodedFilename],
                                $fileLinkExpiresAt
                            ),
                            'file_name' => $file,
                        ];
                    });
                $data[$fieldId] = $mapped;
                continue;
            }

            // Rich text → purified
            if ($type === 'rich_text' && is_string($value) && $value !== '') {
                $data[$fieldId] = Purify::clean($value);
            }
        }

        $this->presentedData = $data;
    }

    private function presentedData(): ?array
    {
        return $this->presentedData ?? $this->resource->data;
    }

    private function submissionFileLinkExpiration(): \Carbon\Carbon
    {
        $workspace = $this->form->workspace;

        return $workspace
            ? app(ExternalSubmissionFileLinkPolicy::class)->expiresAt($workspace)
            : now()->addHours(ExternalSubmissionFileLinkPolicy::DEFAULT_EXPIRATION_HOURS);
    }
}
