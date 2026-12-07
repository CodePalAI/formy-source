<?php

namespace App\Service\Enterprise;

use App\Http\Requests\Enterprise\ContractReadinessRequest;
use App\Models\Enterprise\EnterpriseContract;
use App\Models\Enterprise\EnterpriseContractDocument;
use App\Models\Enterprise\EnterpriseNote;
use App\Models\User;
use Illuminate\Support\Arr;
use Illuminate\Support\Facades\Validator;
use Illuminate\Validation\ValidationException;

/**
 * Staff attestations backed by the existing private documents and notes.
 * This records decisions; it does not infer legal or data approval from a file.
 */
final class EnterpriseContractReadiness
{
    public const CHECKS = [
        'purchase_order', 'signed_quote', 'scope', 'storage', 'processing', 'training',
        'account_data', 'commercial', 'legal', 'procurement', 'security',
        'data_security_annex', 'client_data_approval',
    ];

    private const APPLICABILITY_CHECKS = ['legal', 'procurement', 'security'];
    // The retained mode key also covers personal, sensitive or confidential customer documents.
    private const DATA_CHECKS = ['data_security_annex', 'client_data_approval'];
    private const SCOPE_BOUND_CHECKS = ['storage', 'processing', 'training'];
    private const DOCUMENT_KINDS = [
        'purchase_order' => ['po'],
        'signed_quote' => ['quote'],
        // Staff attest the signed numeric annex; its quantities are not inferred.
        'scope' => ['approval', 'other'],
        'data_security_annex' => ['approval', 'other'],
    ];

    public function prepare(EnterpriseContract $contract, array $input, ?User $actor): array
    {
        Validator::make(['readiness' => $input], (new ContractReadinessRequest())->rules())->validate();
        if ($contract->readiness_version !== EnterpriseContract::READINESS_VERSION) {
            throw ValidationException::withMessages(['readiness' => __('enterprise.readiness.unsupported')]);
        }
        if ($actor === null || ! $actor->admin) {
            throw ValidationException::withMessages(['readiness' => __('enterprise.readiness.staff_required')]);
        }

        $readiness = (array) $contract->readiness;
        $readiness['data_use'] = $input['data_use'] ?? $readiness['data_use'] ?? 'pending';
        $scopeAnnex = $input['checks']['scope'] ?? $readiness['checks']['scope'] ?? [];
        $scopeAnnexDigest = $this->evidenceDigest($contract, 'scope', $scopeAnnex);
        foreach ($input['checks'] ?? [] as $key => $item) {
            $record = [
                'status' => $item['status'],
                'document_id' => $item['document_id'] ?? null,
                'note_id' => $item['note_id'] ?? null,
                'reason' => trim((string) ($item['reason'] ?? '')),
            ];
            if ($record['status'] !== 'pending') {
                if ($record['status'] === 'deferred' && $key !== 'commercial') {
                    throw ValidationException::withMessages(["readiness.checks.$key" => __('enterprise.readiness.deferral_not_allowed')]);
                }
                if ($record['status'] === 'not_applicable' && ! in_array($key, self::APPLICABILITY_CHECKS, true)) {
                    throw ValidationException::withMessages(["readiness.checks.$key" => __('enterprise.readiness.approval_required')]);
                }
                $digest = $this->evidenceDigest($contract, $key, $record);
                if ($digest === null || $record['reason'] === '') {
                    throw ValidationException::withMessages(["readiness.checks.$key" => __(
                        $key === 'scope' ? 'enterprise.readiness.scope_annex_required' : 'enterprise.readiness.evidence_required',
                    )]);
                }
                $record['evidence_digest'] = $digest;
                $record['context_digest'] = $this->contextDigest($contract);
                if ($key === 'commercial') {
                    $record['cost_inputs'] = EnterpriseCosts::inputs();
                }
                if (in_array($key, self::SCOPE_BOUND_CHECKS, true)) {
                    $record['scope_annex_document_id'] = isset($scopeAnnex['document_id']) ? (int) $scopeAnnex['document_id'] : null;
                    $record['scope_annex_digest'] = $scopeAnnexDigest;
                }
            }
            $readiness['checks'][$key] = $record + [
                'recorded_by_id' => $actor->id,
                'recorded_at' => now()->toIso8601String(),
            ];
        }
        $readiness['updated_by_id'] = $actor->id;
        $readiness['updated_at'] = now()->toIso8601String();

        return $readiness;
    }

    /** @return array<string, mixed> */
    public function summary(EnterpriseContract $contract): array
    {
        if ($contract->readiness_version === null) {
            return ['required' => false, 'ready' => true, 'financial_review_deferred' => false, 'missing' => [], 'checks' => []];
        }

        $readiness = (array) $contract->readiness;
        $dataUse = $readiness['data_use'] ?? 'pending';
        $missing = [];
        $checks = [];
        $financialReviewDeferred = false;
        if ($contract->readiness_version !== EnterpriseContract::READINESS_VERSION) {
            $missing[] = 'readiness_version';
        }
        if (! in_array($dataUse, ['non_personal', 'sensitive_submissions'], true)) {
            $missing[] = 'data_use';
        }
        $context = $this->contextDigest($contract);
        foreach (self::CHECKS as $key) {
            $required = ! in_array($key, self::DATA_CHECKS, true) || $dataUse === 'sensitive_submissions';
            $record = $readiness['checks'][$key] ?? [];
            $status = $record['status'] ?? 'pending';
            $current = $this->decisionIsCurrent($contract, $key, $record, $context);
            $approved = $status === 'approved' && $current;
            $notApplicable = $status === 'not_applicable' && in_array($key, self::APPLICABILITY_CHECKS, true) && $current;
            $deferred = $key === 'commercial' && $status === 'deferred' && $current
                && $contract->readiness_version === EnterpriseContract::READINESS_VERSION;
            $financialReviewDeferred = $financialReviewDeferred || $deferred;
            // Complete is an operational prerequisite, not an assertion of financial approval.
            $complete = $approved || $notApplicable || $deferred;
            $checks[$key] = ['required' => $required, 'complete' => $complete, 'approved' => $approved, 'status' => $status];
            if ($required && ! $complete) {
                $missing[] = $key;
            }
        }
        if (trim((string) $contract->po_number) === '') {
            $missing[] = 'po_number';
        }
        if (trim((string) $contract->quote_number) === '') {
            $missing[] = 'quote_number';
        }
        $customer = $contract->customer()->first();
        if ($customer === null || ! $customer->legal_name || ! $customer->billing_email
            || (! $customer->owner_user_id && ! $customer->customerUsers()->exists())
            || ! $customer->contacts()->where(fn ($query) => $query->whereNotNull('email')->orWhereNotNull('phone'))->exists()) {
            $missing[] = 'customer_details';
        }
        foreach (EnterpriseCosts::inputs() as $key => $value) {
            if ($value === null && ! ($financialReviewDeferred && $key === 'internal_hour_ils')) {
                $missing[] = $key;
            }
        }
        foreach (['ai_units', 'messages', 'hours', 'support_hours'] as $key) {
            if ($contract->quota($key) === null) {
                $missing[] = 'quota_' . $key;
            }
        }
        if ($contract->auto_renew) {
            $missing[] = 'auto_renew';
        }

        return [
            'required' => true,
            'version' => $contract->readiness_version,
            'ready' => $missing === [],
            'financial_review_deferred' => $financialReviewDeferred,
            'data_use' => $dataUse,
            'missing' => array_values(array_unique($missing)),
            'checks' => $checks,
        ];
    }

    public function assertReady(EnterpriseContract $contract): void
    {
        $summary = $this->summary($contract);
        if (! $summary['ready']) {
            throw ValidationException::withMessages(['readiness' => __('enterprise.readiness.pending', [
                'items' => implode(', ', array_map(fn ($key) => __('enterprise.readiness.items.' . $key), $summary['missing'])),
            ])]);
        }
    }

    public function financialReviewDeferred(EnterpriseContract $contract): bool
    {
        $record = $contract->readiness['checks']['commercial'] ?? [];

        return $contract->readiness_version === EnterpriseContract::READINESS_VERSION
            && ($record['status'] ?? null) === 'deferred'
            && $this->decisionIsCurrent($contract, 'commercial', $record, $this->contextDigest($contract));
    }

    public function snapshot(EnterpriseContract $contract, ?User $actor): ?array
    {
        if ($contract->readiness_version === null) {
            return null;
        }

        return [
            'version' => $contract->readiness_version,
            'readiness' => $contract->readiness,
            'financial_review_deferred' => $this->financialReviewDeferred($contract),
            'terms' => $contract->only([
                'quote_number', 'po_number', 'starts_at', 'ends_at', 'price_agorot', 'vat_bp',
                'payment_terms', 'auto_renew', 'grace_days', 'export_days', 'quotas', 'features',
            ]),
            'cost_inputs' => EnterpriseCosts::inputs(),
            'infra_basis' => 'assumption',
            'recorded_at' => now()->toIso8601String(),
            'recorded_by_id' => $actor?->id,
        ];
    }

    private function decisionIsCurrent(EnterpriseContract $contract, string $key, array $record, string $context): bool
    {
        $evidence = $this->evidenceDigest($contract, $key, $record);
        $scopeMatches = true;
        if (in_array($key, self::SCOPE_BOUND_CHECKS, true)) {
            $annex = $contract->readiness['checks']['scope'] ?? [];
            $digest = $this->evidenceDigest($contract, 'scope', $annex);
            $scopeMatches = $digest !== null && $digest === ($record['scope_annex_digest'] ?? null)
                && (int) ($annex['document_id'] ?? 0) === ($record['scope_annex_document_id'] ?? null);
        }

        return $scopeMatches && ! empty($record['recorded_by_id']) && ! empty($record['recorded_at'])
            && trim((string) ($record['reason'] ?? '')) !== ''
            && $evidence !== null && $evidence === ($record['evidence_digest'] ?? null)
            && $context === ($record['context_digest'] ?? null)
            && ($key !== 'commercial' || ($record['cost_inputs'] ?? null) == EnterpriseCosts::inputs());
    }

    private function evidenceDigest(EnterpriseContract $contract, string $key, array $record): ?string
    {
        $documentId = $record['document_id'] ?? null;
        $noteId = $record['note_id'] ?? null;
        if (($documentId === null) === ($noteId === null)) {
            return null;
        }
        if ($documentId !== null) {
            $document = EnterpriseContractDocument::query()
                ->where('enterprise_customer_id', $contract->enterprise_customer_id)
                ->where('enterprise_contract_id', $contract->id)
                ->whereKey($documentId)->first();
            if ($document === null || ! $document->sha256
                || (isset(self::DOCUMENT_KINDS[$key]) && ! in_array($document->kind, self::DOCUMENT_KINDS[$key], true))) {
                return null;
            }

            return $document->sha256;
        }
        if (isset(self::DOCUMENT_KINDS[$key])) {
            return null;
        }
        $note = EnterpriseNote::query()
            ->where('enterprise_customer_id', $contract->enterprise_customer_id)
            ->whereKey($noteId)->first();

        return $note === null ? null : hash('sha256', $note->body);
    }

    private function contextDigest(EnterpriseContract $contract): string
    {
        $terms = Arr::only($contract->attributesToArray(), [
            'quote_number', 'price_agorot', 'vat_bp', 'payment_terms', 'tier', 'features', 'quotas',
            'ai_weights', 'ai_overage_policy', 'ai_pack_units', 'ai_pack_price_agorot',
            'hour_rate_agorot', 'auto_renew', 'grace_days', 'export_days',
        ]);
        $customer = $contract->customer()->first();

        return hash('sha256', json_encode([
            'terms' => $terms,
            'customer' => $customer?->only(['legal_name', 'tax_id', 'owner_user_id', 'billing_email', 'billing_address']),
            'contacts' => $customer?->contacts()->orderBy('id')->get(['id', 'name', 'email', 'phone', 'role_title'])->toArray(),
            'accounts' => $customer?->customerUsers()->orderBy('id')->get(['user_id', 'role'])->toArray(),
        ], JSON_THROW_ON_ERROR));
    }
}
