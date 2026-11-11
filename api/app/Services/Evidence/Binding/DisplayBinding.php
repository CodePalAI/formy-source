<?php

declare(strict_types=1);

namespace App\Services\Evidence\Binding;

use App\Models\Forms\Form;
use App\Services\Evidence\Core\Base64Url;
use App\Services\Evidence\Core\CanonicalJson;
use App\Services\Evidence\Core\Digest;
use App\Services\Evidence\Core\EvidenceTime;
use App\Services\Evidence\Core\JsonObject;
use Carbon\CarbonImmutable;
use Illuminate\Support\Str;
use RuntimeException;

final class DisplayBinding
{
    public function issue(Form $form, string $definitionDigest): array
    {
        $issued = CarbonImmutable::now('UTC');
        $expires = $issued->addHours((int) config('evidence.binding.ttl_hours', 24));
        $capacityStatement = $this->capacityStatement($form);
        $claims = [
            'v' => 1,
            'id' => (string) Str::uuid7(),
            'form_id' => (string) $form->id,
            'definition_digest' => $definitionDigest,
            'purpose' => (string) ($form->signing_document_type ?: 'general'),
            'capacity' => (string) ($form->signing_signer_capacity ?: 'self'),
            'capacity_statement_text' => $capacityStatement,
            'capacity_statement_digest' => Digest::of($capacityStatement ?? ''),
            'capacity_statement_locale' => (string) ($form->language ?: 'he'),
            'profile' => 'protected',
            'issued_at' => EvidenceTime::format($issued),
            'expires_at' => EvidenceTime::format($expires),
        ];

        return [
            'token' => $this->encode($claims),
            'id' => $claims['id'],
            'issued_at' => $claims['issued_at'],
            'expires_at' => $claims['expires_at'],
        ];
    }

    public function verify(string $token, Form $form, string $currentDefinitionDigest): array
    {
        $claims = $this->decode($token);
        if (($claims['v'] ?? null) !== 1 || ($claims['profile'] ?? null) !== 'protected' || ! is_string($claims['id'] ?? null) || ! Str::isUuid($claims['id'])) {
            throw new MalformedBinding('malformed');
        }
        if (($claims['form_id'] ?? null) !== (string) $form->id) {
            throw new WrongFormBinding('wrong_form');
        }
        if (CarbonImmutable::parse((string) ($claims['expires_at'] ?? '1970-01-01T00:00:00Z'))->isPast()) {
            throw new ExpiredBinding('expired');
        }
        if (! hash_equals((string) ($claims['definition_digest'] ?? ''), $currentDefinitionDigest)) {
            throw new ChangedDefinitionBinding('changed_definition');
        }
        $capacityStatement = $this->capacityStatement($form);
        $expected = [
            'purpose' => (string) ($form->signing_document_type ?: 'general'),
            'capacity' => (string) ($form->signing_signer_capacity ?: 'self'),
            'capacity_statement_text' => $capacityStatement,
            'capacity_statement_digest' => Digest::of($capacityStatement ?? ''),
            'capacity_statement_locale' => (string) ($form->language ?: 'he'),
        ];
        foreach ($expected as $key => $value) {
            if (! array_key_exists($key, $claims) || $claims[$key] !== $value) {
                throw new ChangedDefinitionBinding('changed_binding_declaration');
            }
        }

        return $claims;
    }

    private function encode(array $claims): string
    {
        $payload = Base64Url::encode(CanonicalJson::encode($claims));
        $signature = Base64Url::encode(hash_hmac('sha256', 'formy-evidence-binding/v1.' . $payload, $this->secret(), true));

        return $payload . '.' . $signature;
    }

    private function decode(string $token): array
    {
        $parts = explode('.', $token);
        if (count($parts) !== 2 || $parts[0] === '' || $parts[1] === '') {
            throw new MalformedBinding('malformed');
        }
        [$payload, $signature] = $parts;
        $expected = Base64Url::encode(hash_hmac('sha256', 'formy-evidence-binding/v1.' . $payload, $this->secret(), true));
        if (! hash_equals($expected, $signature)) {
            throw new InvalidBinding('invalid');
        }
        $claims = CanonicalJson::decodeCanonical(Base64Url::decode($payload));
        if ($claims instanceof JsonObject) {
            $claims = $claims->toArray();
        }
        if (! is_array($claims) || ($claims['v'] ?? null) !== 1) {
            throw new MalformedBinding('malformed');
        }

        return $claims;
    }

    private function secret(): string
    {
        $secret = (string) config('evidence.binding.secret', '');
        if ($secret !== '') {
            return $secret;
        }
        if (app()->environment('production')) {
            throw new RuntimeException('Evidence binding secret is not configured.');
        }

        return hash_hmac('sha256', 'formy-evidence-binding/dev', (string) config('app.key'));
    }

    private function capacityStatement(Form $form): ?string
    {
        $capacity = (string) ($form->signing_signer_capacity ?: 'self');

        return $capacity === 'self'
            ? null
            : trans("evidence.capacity_statements.{$capacity}", [], $form->language ?: 'he');
    }
}
