<?php

namespace App\Service\Fireberry\Connector;

use App\Models\Fireberry\FireberryCredential;
use App\Models\Partners\PartnerConnection;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\PendingRequest;
use Illuminate\Http\Client\Response;
use Illuminate\Support\Facades\Http;
use SensitiveParameter;

/**
 * Fireberry's REST API with one organization's token.
 *
 * The host is fixed in config and never comes from a user. Every call spends
 * the customer's own API quota (100 a minute; as little as 500 a day on the
 * Free plan), so callers batch: one read, one update, one file, one note per
 * completed form. The token is sent in the `tokenid` header and nowhere else.
 */
final class FireberryClient
{
    /** System names the record endpoints use, for the objects Formy writes to. */
    public const OBJECT_NAMES = [
        1 => 'account',
        2 => 'contact',
        4 => 'opportunity',
        5 => 'cases',
    ];

    public const OBJECT_USER = 9;

    public function __construct(#[SensitiveParameter] private readonly string $token)
    {
    }

    public static function forConnection(PartnerConnection $connection): ?self
    {
        $credential = FireberryCredential::query()->where('partner_connection_id', $connection->id)->first();

        return $credential !== null && $credential->isUsable() ? new self((string) $credential->token) : null;
    }

    /** @return list<array<string,mixed>> */
    public function query(array $payload): array
    {
        $body = $this->send(fn (PendingRequest $http) => $http->post($this->url('/api/v3/query'), $payload));
        $data = $body['data'] ?? [];

        return is_array($data) ? array_values(array_filter($data, 'is_array')) : [];
    }

    /** The token's own user: who is this credential? */
    public function currentUser(): ?array
    {
        return $this->query([
            'objectType' => self::OBJECT_USER,
            'fields' => [['name' => 'crmuserid'], ['name' => 'fullname'], ['name' => 'emailaddress1'], ['name' => 'username']],
            'filter' => [['type' => 'AND', 'conditions' => [['fieldName' => 'crmuserid', 'operator' => 'userid']]]],
            'pageSize' => 1,
        ])[0] ?? null;
    }

    /** A user of the token's organization by id, or null when there is none. */
    public function findUser(string $crmUserId): ?array
    {
        return $this->query([
            'objectType' => self::OBJECT_USER,
            'fields' => [['name' => 'crmuserid'], ['name' => 'fullname'], ['name' => 'emailaddress1'], ['name' => 'username']],
            'filter' => [['type' => 'AND', 'conditions' => [['fieldName' => 'crmuserid', 'operator' => 'eq', 'value' => $crmUserId]]]],
            'pageSize' => 1,
        ])[0] ?? null;
    }

    /** @param list<string> $fields */
    public function readRecord(int $objectType, string $recordId, array $fields): ?array
    {
        $primaryKey = (self::OBJECT_NAMES[$objectType] ?? null) . 'id';

        return $this->query([
            'objectType' => $objectType,
            'fields' => array_map(fn (string $name) => ['name' => $name], array_values(array_unique($fields))),
            'filter' => [['type' => 'AND', 'conditions' => [['fieldName' => $primaryKey, 'operator' => 'eq', 'value' => $recordId]]]],
            'pageSize' => 1,
        ])[0] ?? null;
    }

    public function updateRecord(int $objectType, string $recordId, array $fields): array
    {
        $name = self::OBJECT_NAMES[$objectType] ?? throw new FireberryApiException(FireberryApiException::INVALID, null, 'unsupported object');

        return $this->send(fn (PendingRequest $http) => $http->put($this->url("/api/record/{$name}/{$recordId}"), $fields));
    }

    /**
     * Attach a file to a record. Fireberry URL-encodes file names, so the
     * name must already be plain ASCII ({@see \App\Service\Fireberry\Returns\ReturnFiles}).
     */
    public function uploadFile(int $objectType, string $recordId, string $filename, string $contents, string $mime = 'application/pdf'): array
    {
        return $this->send(fn (PendingRequest $http) => $http
            ->attach('file', $contents, $filename, ['Content-Type' => $mime])
            ->post($this->url("/api/v2/record/{$objectType}/{$recordId}/files")));
    }

    /** A timeline note on a record. `$html` must already be escaped. */
    public function createNote(int $objectType, string $recordId, string $html): array
    {
        return $this->send(fn (PendingRequest $http) => $http->post($this->url('/api/record/note'), [
            'notetext' => $html,
            'objectid' => $recordId,
            'objecttypecode' => $objectType,
        ]));
    }

    private function url(string $path): string
    {
        return rtrim((string) config('fireberry.api_base', 'https://api.fireberry.com'), '/') . $path;
    }

    private function send(callable $call): array
    {
        $http = Http::withHeaders(['tokenid' => $this->token, 'Accept' => 'application/json'])
            ->timeout(max(3, (int) config('fireberry.timeout_seconds', 15)))
            ->withoutRedirecting();

        try {
            /** @var Response $response */
            $response = $call($http);
        } catch (ConnectionException) {
            throw new FireberryApiException(FireberryApiException::NETWORK);
        }

        if (! $response->successful()) {
            throw FireberryApiException::fromStatus($response->status(), $this->detail($response));
        }

        $json = $response->json();

        if (is_array($json) && array_key_exists('success', $json) && $json['success'] === false) {
            throw new FireberryApiException(FireberryApiException::INVALID, $response->status(), $this->detail($response));
        }

        return is_array($json) ? $json : [];
    }

    private function detail(Response $response): ?string
    {
        $json = $response->json();

        if (is_array($json)) {
            foreach (['Message', 'message', 'error'] as $key) {
                if (is_string($json[$key] ?? null) && $json[$key] !== '') {
                    return $json[$key];
                }
            }
        }

        return null;
    }
}
