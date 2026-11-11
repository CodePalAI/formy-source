<?php

namespace App\Service\Plans;

use App\Service\Auth\AuthorizationRevision;
use Carbon\CarbonImmutable;
use JsonException;
use stdClass;

/** Immutable private native history, not an entitlement grant or authentication. */
final readonly class EntitlementWitness
{
    public const MAX_BYTES = 65536;

    private string $encoded;
    public EntitlementProfile $profile;
    public ?string $validUntil;

    private function __construct(stdClass $value)
    {
        self::keys($value, [
            'format_version', 'profile', 'profile_version', 'writer_generation',
            'operator_revision', 'global_flag_revision', 'workspaces', 'owners', 'valid_until',
        ]);
        $profile = is_string($value->profile) ? EntitlementProfile::tryFrom($value->profile) : null;
        if ($value->format_version !== 1 || $profile === null
            || $value->profile_version !== EntitlementProfile::VERSION
            || $value->writer_generation !== EntitlementProfile::WRITER_GENERATION
            || ! AuthorizationRevision::valid($value->operator_revision)
            || ! AuthorizationRevision::valid($value->global_flag_revision)
            || ! is_array($value->workspaces) || ! array_is_list($value->workspaces) || count($value->workspaces) > 128
            || ! is_array($value->owners) || ! array_is_list($value->owners) || count($value->owners) > 1024
            || ($value->workspaces === [] && ! $profile->includesAccountWorkspaces())) {
            self::invalid();
        }

        $owners = [];
        $previous = 0;
        foreach ($value->owners as $owner) {
            self::keys($owner, ['user_id', 'entitlement_revision']);
            if (! EntitlementReadSet::identifier($owner->user_id) || $owner->user_id <= $previous
                || ! AuthorizationRevision::valid($owner->entitlement_revision)) {
                self::invalid();
            }
            $previous = $owner->user_id;
            $owners[$owner->user_id] = true;
        }
        $previous = 0;
        $memberships = [];
        foreach ($value->workspaces as $workspace) {
            self::keys($workspace, ['id', 'entitlement_revision', 'owners']);
            if (! EntitlementReadSet::identifier($workspace->id) || $workspace->id <= $previous
                || ! AuthorizationRevision::valid($workspace->entitlement_revision)
                || ! is_array($workspace->owners) || ! array_is_list($workspace->owners)
                || count($workspace->owners) > 1024) {
                self::invalid();
            }
            $previous = $workspace->id;
            $previousOwner = 0;
            foreach ($workspace->owners as $owner) {
                self::keys($owner, ['user_id', 'membership_id', 'authorization_revision']);
                if (! EntitlementReadSet::identifier($owner->user_id) || $owner->user_id <= $previousOwner
                    || ! isset($owners[$owner->user_id]) || ! EntitlementReadSet::identifier($owner->membership_id)
                    || isset($memberships[$owner->membership_id])
                    || ! AuthorizationRevision::valid($owner->authorization_revision)) {
                    self::invalid();
                }
                $previousOwner = $owner->user_id;
                $memberships[$owner->membership_id] = true;
            }
        }
        $until = null;
        if ($value->valid_until !== null) {
            if (! is_string($value->valid_until)
                || ! preg_match('/\A\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z\z/', $value->valid_until)) {
                self::invalid();
            }
            $until = CarbonImmutable::createFromFormat('!Y-m-d\TH:i:s.u\Z', $value->valid_until, 'UTC');
            if ($until === false || $until->format('Y-m-d\TH:i:s.u\Z') !== $value->valid_until) {
                self::invalid();
            }
        }
        try {
            $encoded = json_encode(self::ordered($value), JSON_THROW_ON_ERROR | JSON_UNESCAPED_SLASHES);
        } catch (JsonException) {
            self::invalid();
        }
        if (strlen($encoded) > self::MAX_BYTES) {
            self::invalid();
        }
        $this->encoded = $encoded;
        $this->profile = $profile;
        $this->validUntil = $value->valid_until;
    }

    public static function fromValue(mixed $value): self
    {
        if (! $value instanceof stdClass) {
            self::invalid();
        }

        return new self($value);
    }

    public function value(): stdClass
    {
        return json_decode($this->encoded, false, 16, JSON_THROW_ON_ERROR);
    }

    public function equals(self $other): bool
    {
        return hash_equals($this->encoded, $other->encoded);
    }

    public function deadline(): ?CarbonImmutable
    {
        return $this->validUntil === null
            ? null
            : CarbonImmutable::createFromFormat('!Y-m-d\TH:i:s.u\Z', $this->validUntil, 'UTC');
    }

    private static function keys(mixed $value, array $keys): void
    {
        if (! $value instanceof stdClass
            || count(get_object_vars($value)) !== count($keys)
            || array_diff(array_keys(get_object_vars($value)), $keys) !== []) {
            self::invalid();
        }
    }

    private static function ordered(stdClass $value): stdClass
    {
        return (object) [
            'format_version' => 1,
            'profile' => $value->profile,
            'profile_version' => $value->profile_version,
            'writer_generation' => $value->writer_generation,
            'operator_revision' => $value->operator_revision,
            'global_flag_revision' => $value->global_flag_revision,
            'workspaces' => array_map(static fn (stdClass $workspace) => (object) [
                'id' => $workspace->id,
                'entitlement_revision' => $workspace->entitlement_revision,
                'owners' => array_map(static fn (stdClass $owner) => (object) [
                    'user_id' => $owner->user_id,
                    'membership_id' => $owner->membership_id,
                    'authorization_revision' => $owner->authorization_revision,
                ], $workspace->owners),
            ], $value->workspaces),
            'owners' => array_map(static fn (stdClass $owner) => (object) [
                'user_id' => $owner->user_id,
                'entitlement_revision' => $owner->entitlement_revision,
            ], $value->owners),
            'valid_until' => $value->valid_until,
        ];
    }

    private static function invalid(): never
    {
        throw new EntitlementException(EntitlementFailure::InvalidWitness);
    }
}
