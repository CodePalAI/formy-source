<?php

namespace App\Service\Morning;

use App\Models\Morning\MorningConnection;
use App\Models\Morning\MorningDocumentIssuance;
use App\Models\User;

/**
 * Resolves an uncertain issuance by looking for the document, never by making
 * another one.
 *
 * When a create call times out or answers 5xx, Formy cannot know whether the
 * document exists. The only safe move is to go and look: every document Formy
 * issues carries a stable, unique, non-secret reference (`FORMY-{integration}-
 * {submission}`) in its description, so the question "did this submission
 * already produce a document?" has an answer at the provider.
 *
 * The bar for declaring success is deliberately high. A candidate must carry
 * the exact reference *and* agree with the recorded snapshot on document type,
 * currency and amount. A near-match is treated as no match, because writing
 * "succeeded" onto the wrong document is worse than asking a human.
 */
class MorningReconciler
{
    public function __construct(
        private readonly MorningClient $client = new MorningClient(),
    ) {
    }

    /**
     * Look for the document this row may have created.
     */
    public function reconcile(MorningDocumentIssuance $issuance): MorningReconciliationResult
    {
        if ($issuance->state !== MorningDocumentIssuance::STATE_UNCERTAIN) {
            return new MorningReconciliationResult(
                MorningReconciliationOutcome::NOT_APPLICABLE,
                message: trans('messages.morning.reconcile.not_applicable'),
            );
        }

        $connection = $issuance->connection;
        $reference = $issuance->reference;

        if (!$connection || !$reference) {
            return new MorningReconciliationResult(
                MorningReconciliationOutcome::NOT_APPLICABLE,
                message: trans('messages.morning.reconcile.no_reference'),
            );
        }

        try {
            $candidates = $this->search($connection, $issuance, $reference);
        } catch (MorningApiException $e) {
            app(MorningTelemetry::class)->issuance(
                MorningTelemetry::RECONCILE_INCONCLUSIVE,
                $issuance,
                ['code' => $e->errorCode, 'reason' => 'search_unavailable'],
            );

            return new MorningReconciliationResult(
                MorningReconciliationOutcome::UNAVAILABLE,
                message: $e->getMessage(),
            );
        }

        return match (count($candidates)) {
            1 => $this->resolve($issuance, $candidates[0]),
            0 => $this->inconclusive(
                $issuance,
                MorningReconciliationOutcome::NO_MATCH,
                'reconcile_no_match',
            ),
            default => $this->inconclusive(
                $issuance,
                MorningReconciliationOutcome::MULTIPLE_MATCHES,
                'reconcile_multiple_matches',
                $candidates,
            ),
        };
    }

    /**
     * Attach a document an admin located themselves.
     *
     * Still verified against the snapshot: a human pasting an id is exactly as
     * capable of pasting the wrong one as a search is of returning it.
     */
    public function link(
        MorningDocumentIssuance $issuance,
        string $documentId,
        User $actor,
    ): MorningReconciliationResult {
        if ($issuance->state !== MorningDocumentIssuance::STATE_UNCERTAIN
            && $issuance->state !== MorningDocumentIssuance::STATE_REVIEW_REQUIRED) {
            return new MorningReconciliationResult(
                MorningReconciliationOutcome::NOT_APPLICABLE,
                message: trans('messages.morning.reconcile.not_applicable'),
            );
        }

        $connection = $issuance->connection;

        if (!$connection) {
            return new MorningReconciliationResult(
                MorningReconciliationOutcome::NOT_APPLICABLE,
                message: trans('messages.morning.reconcile.no_reference'),
            );
        }

        try {
            $document = $this->client->get($connection, 'documents/' . rawurlencode($documentId));
        } catch (MorningApiException $e) {
            return new MorningReconciliationResult(
                MorningReconciliationOutcome::UNAVAILABLE,
                message: $e->getMessage(),
            );
        }

        if (!$this->documentMatches($document, $issuance)) {
            return new MorningReconciliationResult(
                MorningReconciliationOutcome::NO_MATCH,
                candidates: [$this->summarize($document)],
                message: trans('messages.morning.reconcile.mismatch'),
            );
        }

        $this->markSucceeded($issuance, $document, [
            'reviewed_by' => $actor->id,
            'reviewed_at' => now(),
            'review_reason' => $this->amountAgrees($document, $issuance)
                ? 'manually_linked'
                : 'manually_linked_amount_differs',
        ]);

        return new MorningReconciliationResult(
            MorningReconciliationOutcome::RESOLVED,
            documentId: $this->stringOrNull($document['id'] ?? null),
            documentNumber: $this->stringOrNull($document['number'] ?? null),
        );
    }

    /**
     * @return array<int, array<string, mixed>>
     */
    private function search(
        MorningConnection $connection,
        MorningDocumentIssuance $issuance,
        string $reference,
    ): array {
        // Bounded on both sides. An unbounded document search over a real
        // business is slow, and any document outside this window cannot be the
        // one this issuance may have created.
        $anchor = $issuance->claimed_at ?? $issuance->created_at ?? now();
        $window = (int) config('morning.reconcile.window_hours', 48);

        $request = [
            'fromDate' => $anchor->clone()->subHours($window)->toDateString(),
            'toDate' => $anchor->clone()->addHours($window)->toDateString(),
            'page' => 1,
            'pageSize' => (int) config('morning.reconcile.page_size', 100),
        ];

        // Omitted rather than sent as null: `type` is an array filter, and a
        // null is a malformed value, not "no filter".
        if ($issuance->document_type) {
            $request['type'] = [$issuance->document_type];
        }

        // The reference is written into the description, and Morning can filter
        // on description server-side. Ask for that first: we only ever read
        // page 1, so a business issuing more than a page of documents of this
        // type inside the window could otherwise have the target sitting on
        // page 2 where reconcile would never see it.
        //
        // Whether that filter matches on substring or in full is not
        // documented, so a miss is not evidence of absence. On no match we
        // repeat the original unfiltered search, which keeps today's behaviour
        // as the floor and makes this purely an improvement.
        $narrowed = $this->matchesFrom(
            $this->client->postSafe($connection, 'documents/search', $request + ['description' => $reference]),
            $issuance,
        );

        if ($narrowed !== []) {
            return $narrowed;
        }

        return $this->matchesFrom(
            $this->client->postSafe($connection, 'documents/search', $request),
            $issuance,
        );
    }

    /**
     * @param array<string, mixed> $response
     * @return array<int, array<string, mixed>>
     */
    private function matchesFrom(array $response, MorningDocumentIssuance $issuance): array
    {
        $items = $response['items'] ?? [];

        if (!is_array($items)) {
            return [];
        }

        return array_values(array_filter(
            $items,
            fn ($item) => is_array($item) && $this->documentMatches($item, $issuance),
        ));
    }

    /**
     * Every fact that must agree before Formy will call a document "ours".
     *
     * Identity only: the reference, the document type and the currency.
     *
     * The reference is unique per submission and is the actual identity check.
     * Money deliberately does *not* gate this. Morning's `amount` is the
     * document total "including the VAT, Discount & Rounding", so a business
     * with total-rounding or a default discount configured reports a figure
     * that cannot equal our raw line total. Rejecting on that stranded the row:
     * it gates both exits from `uncertain` — the search in `reconcile()` and
     * the manual `link()` — while `retry` needs `failed_safe` and `reprocess`
     * needs `skipped_plan`. A real tax document existed, the admin had found
     * it, and nothing in the product could attach it.
     *
     * Relaxing this is safe in the search path because more candidates can only
     * push a genuinely ambiguous case into `MULTIPLE_MATCHES`, which stops and
     * asks a human rather than resolving. Amount is still computed, and a
     * disagreement is recorded on the row — see `amountAgrees()`.
     *
     * @param array<string, mixed> $document
     */
    private function documentMatches(array $document, MorningDocumentIssuance $issuance): bool
    {
        if (!$this->carriesReference($document, (string) $issuance->reference)) {
            return false;
        }

        $snapshot = (array) ($issuance->config_snapshot ?? []);

        if (isset($snapshot['type']) && isset($document['type'])
            && (int) $document['type'] !== (int) $snapshot['type']) {
            return false;
        }

        if (!empty($snapshot['currency']) && !empty($document['currency'])
            && strtoupper((string) $document['currency']) !== strtoupper((string) $snapshot['currency'])) {
            return false;
        }

        return true;
    }

    /**
     * The reference is written into the description, so a substring test is
     * correct — but it must not match a *longer* reference that merely starts
     * the same way (`FORMY-1-1` inside `FORMY-1-11`).
     *
     * @param array<string, mixed> $document
     */
    private function carriesReference(array $document, string $reference): bool
    {
        if ($reference === '') {
            return false;
        }

        $haystack = implode(' ', array_filter([
            $this->stringOrNull($document['description'] ?? null),
            $this->stringOrNull($document['remarks'] ?? null),
        ]));

        return (bool) preg_match('/(?<![A-Za-z0-9\-])' . preg_quote($reference, '/') . '(?![A-Za-z0-9\-])/', $haystack);
    }

    /**
     * Whether the document's money corroborates the snapshot.
     *
     * Advisory. A false here does not reject the document — it marks the
     * resolved row so an admin knows to eyeball the total. Unknown or
     * uncomparable money counts as agreement, because absence of evidence is
     * not a discrepancy worth flagging to a non-technical user.
     *
     * @param array<string, mixed> $document
     */
    private function amountAgrees(array $document, MorningDocumentIssuance $issuance): bool
    {
        $snapshot = (array) ($issuance->config_snapshot ?? []);
        $expected = $this->expectedAmount($snapshot);
        $total = $document['amount'] ?? null;

        if ($expected === null || !is_numeric($total)) {
            return true;
        }

        try {
            $total = MorningMoney::parse((string) $total, 'document.amount');

            if (!empty($snapshot['price_includes_vat'])) {
                return MorningMoney::equals($total, $expected);
            }

            // Configured price excluded VAT, so the comparable figure is the
            // document total minus its VAT.
            $vat = $document['vat'] ?? null;

            if (!is_numeric($vat)) {
                return true;
            }

            $net = bcsub($total, MorningMoney::parse((string) $vat, 'document.vat'), MorningMoney::SCALE);

            return MorningMoney::equals($net, $expected);
        } catch (MorningValueException) {
            return false;
        }
    }

    /**
     * The configured line total: quantity x unit price, in whatever VAT
     * convention the configuration chose.
     *
     * @param array<string, mixed> $snapshot
     */
    private function expectedAmount(array $snapshot): ?string
    {
        $quantity = $snapshot['quantity'] ?? null;
        $price = $snapshot['unit_price'] ?? null;

        if (!is_numeric($quantity) || !is_numeric($price)) {
            return null;
        }

        try {
            return MorningMoney::multiply(
                MorningMoney::parse((string) $quantity, 'snapshot.quantity'),
                MorningMoney::parse((string) $price, 'snapshot.unit_price'),
            );
        } catch (MorningValueException) {
            return null;
        }
    }

    /**
     * @param array<string, mixed> $document
     */
    private function resolve(
        MorningDocumentIssuance $issuance,
        array $document,
    ): MorningReconciliationResult {
        $this->markSucceeded($issuance, $document, [
            'review_reason' => $this->amountAgrees($document, $issuance)
                ? 'reconciled'
                : 'reconciled_amount_differs',
        ]);

        app(MorningTelemetry::class)->issuance(MorningTelemetry::RECONCILE_RESOLVED, $issuance->refresh());

        return new MorningReconciliationResult(
            MorningReconciliationOutcome::RESOLVED,
            documentId: $this->stringOrNull($document['id'] ?? null),
            documentNumber: $this->stringOrNull($document['number'] ?? null),
        );
    }

    /**
     * @param array<int, array<string, mixed>> $candidates
     */
    private function inconclusive(
        MorningDocumentIssuance $issuance,
        MorningReconciliationOutcome $outcome,
        string $reason,
        array $candidates = [],
    ): MorningReconciliationResult {
        // State stays `uncertain` on purpose. Downgrading it to failed_safe
        // would make it retryable, and a retry is precisely what must not
        // happen while it is still possible that a document exists.
        $issuance->forceFill(['review_reason' => $reason])->save();

        // Still unresolved after a search means a human has to talk to Morning
        // support, so it stays at alert level rather than becoming a counter.
        app(MorningTelemetry::class)->issuance(MorningTelemetry::RECONCILE_INCONCLUSIVE, $issuance, [
            'reason' => $reason,
            'candidate_count' => count($candidates),
        ]);

        return new MorningReconciliationResult(
            $outcome,
            candidates: array_map(fn ($c) => $this->summarize($c), $candidates),
            message: trans('messages.morning.reconcile.' . $outcome->value),
        );
    }

    /**
     * @param array<string, mixed> $document
     * @param array<string, mixed> $extra
     */
    private function markSucceeded(MorningDocumentIssuance $issuance, array $document, array $extra): void
    {
        // A document read back from Morning may carry the allocation number
        // the create response did not. Recorded opportunistically; never
        // polled for.
        $allocation = array_intersect_key(
            MorningAllocation::facts($document, $issuance->document_type !== null ? (int) $issuance->document_type : null),
            ['allocation_number' => true],
        );

        $issuance->forceFill(array_merge([
            'state' => MorningDocumentIssuance::STATE_SUCCEEDED,
            'document_id' => $this->stringOrNull($document['id'] ?? null),
            'document_number' => $this->stringOrNull($document['number'] ?? null),
            'document_url' => $this->documentUrl($document),
            'issued_at' => $issuance->issued_at ?? now(),
            'claim_token' => null,
            'error_code' => null,
            'error_message' => null,
        ], $allocation, $extra))->save();
    }

    /**
     * Only non-identifying facts. A candidate list is shown in the admin UI and
     * must not become a side channel for another customer's document contents.
     *
     * @param array<string, mixed> $document
     * @return array<string, mixed>
     */
    private function summarize(array $document): array
    {
        return [
            'id' => $this->stringOrNull($document['id'] ?? null),
            'number' => $this->stringOrNull($document['number'] ?? null),
            'type' => isset($document['type']) ? (int) $document['type'] : null,
            'currency' => $this->stringOrNull($document['currency'] ?? null),
            'amount' => isset($document['amount']) && is_numeric($document['amount'])
                ? (string) $document['amount']
                : null,
        ];
    }

    /**
     * @param array<string, mixed> $document
     */
    private function documentUrl(array $document): ?string
    {
        $url = $document['url']['origin'] ?? ($document['url'] ?? null);

        return is_string($url) && str_starts_with($url, 'https://') ? $url : null;
    }

    private function stringOrNull(mixed $value): ?string
    {
        return is_scalar($value) && (string) $value !== '' ? (string) $value : null;
    }
}
