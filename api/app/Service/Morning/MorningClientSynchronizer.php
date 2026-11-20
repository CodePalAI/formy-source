<?php

namespace App\Service\Morning;

use App\Models\Morning\MorningConnection;

/**
 * Reconciles the customer on a submission with Morning's client list.
 *
 * Three rules hold this together, and all three exist because the alternative
 * corrupts a customer's books rather than merely annoying them:
 *
 * 1. Match only on an exactly equal normalized email. The provider's search
 *    may be partial or fuzzy; the decision is made locally on the returned
 *    records, so a loose search cannot cause a wrong match.
 * 2. Never overwrite a populated field. Enrichment fills blanks only.
 * 3. When more than one record matches, touch nothing and flag for review.
 */
class MorningClientSynchronizer
{
    public function __construct(
        private readonly MorningClient $client,
    ) {
    }

    /**
     * @param array<string, mixed> $clientPayload the `client` block of the document body
     */
    public function resolve(MorningConnection $connection, array $clientPayload): MorningClientResolution
    {
        $email = MorningClientIdentity::normalizeEmail($clientPayload['emails'][0] ?? null);

        if ($email === null) {
            throw new MorningValueException('client.email', 'invalid');
        }

        $candidates = $this->searchExact($connection, $email);

        if (count($candidates) > 1) {
            return new MorningClientResolution(
                match: MorningClientMatch::AMBIGUOUS,
                clientId: null,
                candidateCount: count($candidates),
            );
        }

        if ($candidates === []) {
            return $this->create($connection, $clientPayload);
        }

        return $this->enrich($connection, $candidates[0], $clientPayload);
    }

    /**
     * Search the provider, then decide locally.
     *
     * `SearchClientsRequest` filters on named fields — `name`, `email`,
     * `contactPerson`, `active`, `labels` — and has no general-purpose
     * `search` key. Sending one was ignored, so the request returned the
     * first page of *every* client and matching silently depended on the
     * customer's client list being smaller than one page. Past that, an
     * existing client was never found and a duplicate was created for every
     * submission.
     *
     * @return list<array<string, mixed>>
     */
    private function searchExact(MorningConnection $connection, string $email): array
    {
        $response = $this->client->postSafe($connection, 'clients/search', [
            'email' => $email,
            'page' => 1,
            'pageSize' => (int) config('morning.client_search_page_size', 50),
        ]);

        $items = $response['items'] ?? [];

        if (!is_array($items)) {
            return [];
        }

        return array_values(array_filter(
            $items,
            static fn ($item) => is_array($item) && MorningClientIdentity::matches($item, $email),
        ));
    }

    /**
     * @param array<string, mixed> $clientPayload
     */
    private function create(MorningConnection $connection, array $clientPayload): MorningClientResolution
    {
        $response = $this->client->postSafe($connection, 'clients', $clientPayload);

        $id = $response['id'] ?? null;

        // A create that returns no id is not a usable match. Falling back to
        // inline details keeps the document correct rather than pointing it
        // at a record we cannot name.
        return new MorningClientResolution(
            match: MorningClientMatch::CREATED,
            clientId: is_string($id) && $id !== '' ? $id : null,
        );
    }

    /**
     * Fill blanks on an existing record, and only blanks.
     *
     * Morning's client update is treated as *replacing* arrays rather than
     * merging them, because that is the pessimistic reading and the cost of
     * being wrong is deleting a customer's other contact addresses. The
     * update therefore always carries the record's existing values plus the
     * additions.
     *
     * @param array<string, mixed> $existing
     * @param array<string, mixed> $clientPayload
     */
    private function enrich(
        MorningConnection $connection,
        array $existing,
        array $clientPayload,
    ): MorningClientResolution {
        $id = $existing['id'] ?? null;

        if (!is_string($id) || $id === '') {
            return new MorningClientResolution(MorningClientMatch::MATCHED, null, candidateCount: 1);
        }

        $additions = [];

        foreach ($clientPayload as $field => $value) {
            if ($field === 'emails' || $field === 'name' || !is_scalar($value) || $value === '') {
                continue;
            }

            $current = $existing[$field] ?? null;

            if ($current !== null && $current !== '' && $current !== []) {
                continue;
            }

            $additions[$field] = $value;
        }

        if ($additions === []) {
            return new MorningClientResolution(MorningClientMatch::MATCHED, $id, candidateCount: 1);
        }

        // Preservation-safe: start from what Morning already holds, so a
        // replacing update cannot drop anything that was there before.
        $payload = array_merge($this->preservableFields($existing), $additions);

        $this->client->putSafe($connection, 'clients/' . $id, $payload);

        return new MorningClientResolution(
            match: MorningClientMatch::ENRICHED,
            clientId: $id,
            enrichedFields: array_keys($additions),
            candidateCount: 1,
        );
    }

    /**
     * The subset of an existing record that must survive an update.
     *
     * @param array<string, mixed> $existing
     * @return array<string, mixed>
     */
    private function preservableFields(array $existing): array
    {
        // `send` and `active` are booleans, so a replacing update that omitted
        // them would silently reset them to the provider's defaults — turning
        // a deliberately silenced client back into one that gets mailed.
        $fields = ['name', 'emails', 'phone', 'address', 'city', 'zip', 'country', 'taxId', 'remarks', 'send', 'active'];

        $preserved = [];

        foreach ($fields as $field) {
            $value = $existing[$field] ?? null;

            if ($value === null || $value === '' || $value === []) {
                continue;
            }

            $preserved[$field] = $value;
        }

        return $preserved;
    }
}
