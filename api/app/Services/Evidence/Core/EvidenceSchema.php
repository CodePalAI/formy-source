<?php

declare(strict_types=1);

namespace App\Services\Evidence\Core;

use DateTimeImmutable;
use DateTimeZone;

final class EvidenceSchema
{
    private const ENVIRONMENTS = ['production', 'staging', 'development', 'test'];
    private const PROFILES = ['formy.s1.ordinary/v1', 'formy.s0.legacy'];
    private const VERIFICATION_CHANNELS = ['none', 'email_otp'];
    private const CAPACITY_CODES = ['self', 'parent_or_guardian', 'organization_representative'];
    private const PURPOSE_CODES = ['business_agreement', 'consent_waiver', 'employment', 'health_intake', 'private_registration', 'operational_record', 'residential_lease_brokerage', 'tax_national_insurance_form', 'medical_consent_formal', 'finance_credit_insurance', 'will', 'notarial_affidavit', 'real_estate_transfer', 'enduring_power_of_attorney', 'court_filing', 'tax_invoice_bookkeeping', 'personal_status', 'witness_or_in_person', 'general'];
    private const OBJECT_ROLES = ['approval-input', 'consent-event', 'form-definition', 'rendition', 'signature-image', 'attachment', 'completion-certificate'];

    public static function validate(mixed $object): string
    {
        $data = self::object($object, '');
        $type = self::string($data['type'] ?? null, '/type');

        match ($type) {
            'formy.evidence.form-definition/v1' => self::formDefinition($data),
            'formy.evidence.approval-input/v1' => self::approvalInput($data),
            'formy.evidence.consent-event/v1' => self::consentEvent($data),
            'formy.evidence.manifest/v1' => self::manifest($data),
            'formy.evidence.archive-receipt/v1' => self::archiveReceipt($data),
            'formy.evidence.completion/v1' => self::completion($data),
            'formy.evidence.delivery/v1' => self::delivery($data),
            'formy.evidence.inventory-leaf/v1' => self::inventoryLeaf($data),
            'formy.evidence.inventory-root/v1' => self::inventoryRoot($data),
            'formy.evidence.inclusion-proof/v1' => self::inclusionProof($data),
            'formy.evidence.trust-bundle/v1' => TrustBundle::fromValue($data),
            'formy.evidence.legacy-leaf/v1' => self::legacyLeaf($data),
            'formy.evidence.legacy-root/v1' => self::legacyRoot($data),
            default => throw new EvidenceCoreException('schema', '/type: unknown type'),
        };

        return $type;
    }

    public static function assertEnvironment(mixed $value, string $path): void
    {
        self::oneOf($value, self::ENVIRONMENTS, $path);
    }

    /** @param array<string, mixed> $o */
    private static function formDefinition(array $o): void
    {
        self::closed($o, ['type', 'form_id', 'definition_digest', 'definition']);
        self::decimal($o['form_id'], '/form_id');
        self::digest($o['definition_digest'], '/definition_digest');
        self::object($o['definition'], '/definition');
    }

    /** @param array<string, mixed> $o */
    private static function approvalInput(array $o): void
    {
        self::closed($o, ['type', 'environment', 'profile', 'request_id', 'workspace_id', 'form', 'purpose', 'signer_capacity', 'binding', 'content', 'disclosure']);
        self::commonRequest($o);
        $form = self::object($o['form'], '/form');
        self::closed($form, ['id', 'title', 'language', 'direction', 'definition_digest', 'definition_object']);
        self::decimal($form['id'], '/form/id');
        self::string($form['title'], '/form/title');
        self::string($form['language'], '/form/language');
        self::oneOf($form['direction'], ['rtl', 'ltr'], '/form/direction');
        self::digest($form['definition_digest'], '/form/definition_digest');
        self::digest($form['definition_object'], '/form/definition_object');
        $purpose = self::object($o['purpose'], '/purpose');
        self::closed($purpose, ['code', 'allowlist_version']);
        self::oneOf($purpose['code'], self::PURPOSE_CODES, '/purpose/code');
        self::string($purpose['allowlist_version'], '/purpose/allowlist_version');
        $capacity = self::object($o['signer_capacity'], '/signer_capacity');
        self::closed($capacity, ['code', 'declared', 'statement']);
        self::oneOf($capacity['code'], self::CAPACITY_CODES, '/signer_capacity/code');
        self::bool($capacity['declared'], '/signer_capacity/declared');
        self::nullableString($capacity['statement'], '/signer_capacity/statement');
        $binding = self::object($o['binding'], '/binding');
        self::closed($binding, ['id', 'issued_at', 'origin']);
        self::uuid($binding['id'], '/binding/id');
        self::time($binding['issued_at'], '/binding/issued_at');
        self::string($binding['origin'], '/binding/origin');
        self::list($o['content'], '/content');
        foreach ($o['content'] as $i => $item) {
            self::contentItem($item, "/content/{$i}");
        }
        $disclosure = self::object($o['disclosure'], '/disclosure');
        self::closed($disclosure, ['version', 'text', 'locale']);
        self::string($disclosure['version'], '/disclosure/version');
        self::string($disclosure['text'], '/disclosure/text');
        self::string($disclosure['locale'], '/disclosure/locale');
    }

    /** @param array<string, mixed> $o */
    private static function consentEvent(array $o): void
    {
        self::closed($o, ['type', 'environment', 'request_id', 'event_id', 'action', 'approval_input', 'participant', 'verification', 'consent', 'capacity_acknowledged', 'platform_recorded_at', 'capture', 'context']);
        self::assertEnvironment($o['environment'], '/environment');
        self::uuid($o['request_id'], '/request_id');
        self::uuid($o['event_id'], '/event_id');
        self::oneOf($o['action'], ['approve'], '/action');
        self::digest($o['approval_input'], '/approval_input');
        $participant = self::object($o['participant'], '/participant');
        self::closed($participant, ['ref', 'role']);
        self::string($participant['ref'], '/participant/ref');
        self::oneOf($participant['role'], ['signer'], '/participant/role');
        $verification = self::object($o['verification'], '/verification');
        self::closed($verification, ['channel', 'email_masked', 'verified_at']);
        self::oneOf($verification['channel'], self::VERIFICATION_CHANNELS, '/verification/channel');
        if ($verification['channel'] === 'none') {
            if ($verification['email_masked'] !== null || $verification['verified_at'] !== null) {
                throw new EvidenceCoreException('schema', '/verification: channel none must not carry a destination or verification time');
            }
        } else {
            self::string($verification['email_masked'], '/verification/email_masked');
            self::time($verification['verified_at'], '/verification/verified_at');
        }
        $consent = self::object($o['consent'], '/consent');
        self::closed($consent, ['disclosure_version', 'accepted', 'client_reported_at']);
        self::string($consent['disclosure_version'], '/consent/disclosure_version');
        self::bool($consent['accepted'], '/consent/accepted');
        self::time($consent['client_reported_at'], '/consent/client_reported_at');
        self::bool($o['capacity_acknowledged'], '/capacity_acknowledged');
        self::time($o['platform_recorded_at'], '/platform_recorded_at');
        $capture = self::object($o['capture'], '/capture');
        self::closed($capture, ['lease_id', 'epoch']);
        self::uuid($capture['lease_id'], '/capture/lease_id');
        self::nonNegativeInt($capture['epoch'], '/capture/epoch');
        $context = self::object($o['context'], '/context');
        self::closed($context, ['ip_address', 'user_agent']);
        self::string($context['ip_address'], '/context/ip_address');
        self::string($context['user_agent'], '/context/user_agent');
    }

    /** @param array<string, mixed> $o */
    private static function manifest(array $o): void
    {
        self::closed($o, ['type', 'environment', 'profile', 'request_id', 'manifest_id', 'workspace_id', 'approval_input', 'consent_events', 'allowlist_version', 'objects', 'created_at']);
        self::commonRequest($o);
        self::uuid($o['manifest_id'], '/manifest_id');
        self::digest($o['approval_input'], '/approval_input');
        self::digestList($o['consent_events'], '/consent_events', true);
        self::string($o['allowlist_version'], '/allowlist_version');
        self::objectList($o['objects'], '/objects', true);
        $previous = null;
        foreach ($o['objects'] as $i => $entry) {
            $obj = self::manifestObject($entry, "/objects/{$i}");
            $current = [$obj['role'], $obj['digest']];
            if ($previous !== null && $previous > $current) {
                throw new EvidenceCoreException('schema', '/objects: not sorted by role,digest');
            }
            $previous = $current;
        }
        self::time($o['created_at'], '/created_at');
    }

    /** @param array<string, mixed> $o */
    private static function archiveReceipt(array $o): void
    {
        self::closed($o, ['type', 'environment', 'request_id', 'digest', 'bytes', 'media_type', 'archive', 'stored_at']);
        self::assertEnvironment($o['environment'], '/environment');
        self::uuid($o['request_id'], '/request_id');
        self::digest($o['digest'], '/digest');
        self::nonNegativeInt($o['bytes'], '/bytes');
        self::string($o['media_type'], '/media_type');
        $archive = self::object($o['archive'], '/archive');
        self::closed($archive, ['region', 'key', 'version_id', 'lock_mode', 'retain_until']);
        self::string($archive['region'], '/archive/region');
        self::string($archive['key'], '/archive/key');
        self::string($archive['version_id'], '/archive/version_id');
        self::oneOf($archive['lock_mode'], ['COMPLIANCE'], '/archive/lock_mode');
        self::time($archive['retain_until'], '/archive/retain_until');
        self::time($o['stored_at'], '/stored_at');
    }

    /** @param array<string, mixed> $o */
    private static function completion(array $o): void
    {
        self::closed($o, ['type', 'environment', 'profile', 'completion_id', 'request_id', 'workspace_id', 'outcome', 'manifest', 'manifest_attestation', 'approval_input', 'consent_events', 'receipts', 'participants', 'time_evidence', 'reserved_at']);
        self::commonRequest($o);
        self::uuid($o['completion_id'], '/completion_id');
        self::oneOf($o['outcome'], ['completed'], '/outcome');
        foreach (['manifest', 'manifest_attestation', 'approval_input'] as $field) {
            self::digest($o[$field], "/{$field}");
        }
        self::digestList($o['consent_events'], '/consent_events', true);
        self::digestList($o['receipts'], '/receipts', false);
        self::objectList($o['participants'], '/participants', true);
        foreach ($o['participants'] as $i => $participant) {
            $p = self::object($participant, "/participants/{$i}");
            self::closed($p, ['ref', 'role', 'action', 'verification']);
            self::string($p['ref'], "/participants/{$i}/ref");
            self::oneOf($p['role'], ['signer'], "/participants/{$i}/role");
            self::oneOf($p['action'], ['approve'], "/participants/{$i}/action");
            self::oneOf($p['verification'], self::VERIFICATION_CHANNELS, "/participants/{$i}/verification");
        }
        if ($o['time_evidence'] !== null) {
            throw new EvidenceCoreException('schema', '/time_evidence: must be null');
        }
        self::time($o['reserved_at'], '/reserved_at');
    }

    /** @param array<string, mixed> $o */
    private static function delivery(array $o): void
    {
        self::closed($o, ['type', 'environment', 'completion_id', 'completion', 'objects', 'created_at']);
        self::assertEnvironment($o['environment'], '/environment');
        self::uuid($o['completion_id'], '/completion_id');
        self::digest($o['completion'], '/completion');
        self::objectList($o['objects'], '/objects', true);
        foreach ($o['objects'] as $i => $entry) {
            self::manifestObject($entry, "/objects/{$i}");
        }
        self::time($o['created_at'], '/created_at');
    }

    /** @param array<string, mixed> $o */
    private static function inventoryLeaf(array $o): void
    {
        self::closed($o, ['type', 'completion_id', 'completion', 'nonce']);
        self::uuid($o['completion_id'], '/completion_id');
        self::digest($o['completion'], '/completion');
        self::hex64($o['nonce'], '/nonce');
    }

    /** @param array<string, mixed> $o */
    private static function inventoryRoot(array $o): void
    {
        self::closed($o, ['type', 'environment', 'date', 'tree_size', 'root', 'previous_root', 'published_at']);
        self::assertEnvironment($o['environment'], '/environment');
        self::date($o['date'], '/date');
        self::nonNegativeInt($o['tree_size'], '/tree_size');
        self::digest($o['root'], '/root');
        if ($o['previous_root'] !== null) {
            self::digest($o['previous_root'], '/previous_root');
        }
        self::time($o['published_at'], '/published_at');
    }

    /** @param array<string, mixed> $o */
    private static function inclusionProof(array $o): void
    {
        self::closed($o, ['type', 'environment', 'date', 'tree_size', 'leaf_index', 'leaf', 'audit_path']);
        self::assertEnvironment($o['environment'], '/environment');
        self::date($o['date'], '/date');
        self::nonNegativeInt($o['tree_size'], '/tree_size');
        self::nonNegativeInt($o['leaf_index'], '/leaf_index');
        self::inventoryLeaf(self::object($o['leaf'], '/leaf'));
        self::list($o['audit_path'], '/audit_path');
        foreach ($o['audit_path'] as $i => $node) {
            self::hex64($node, "/audit_path/{$i}");
        }
    }

    /** @param array<string, mixed> $o */
    private static function legacyLeaf(array $o): void
    {
        self::closed($o, ['type', 'submission_ref', 'evidence_digest', 'seal_status', 'nonce']);
        self::hex64($o['submission_ref'], '/submission_ref');
        self::digest($o['evidence_digest'], '/evidence_digest');
        self::oneOf($o['seal_status'], ['valid', 'invalid', 'unsealed'], '/seal_status');
        self::hex64($o['nonce'], '/nonce');
    }

    /** @param array<string, mixed> $o */
    private static function legacyRoot(array $o): void
    {
        self::closed($o, ['type', 'environment', 'snapshot_id', 'watermark', 'previous_watermark', 'taken_at', 'tree_size', 'root', 'counts', 'previous']);
        self::assertEnvironment($o['environment'], '/environment');
        self::uuid($o['snapshot_id'], '/snapshot_id');
        self::decimal($o['watermark'], '/watermark');
        self::decimal($o['previous_watermark'], '/previous_watermark');
        self::time($o['taken_at'], '/taken_at');
        self::nonNegativeInt($o['tree_size'], '/tree_size');
        self::digest($o['root'], '/root');
        $counts = self::object($o['counts'], '/counts');
        self::closed($counts, ['valid', 'invalid', 'unsealed']);
        foreach ($counts as $name => $count) {
            self::nonNegativeInt($count, "/counts/{$name}");
        }
        if ($o['previous'] !== null) {
            self::digest($o['previous'], '/previous');
        }
    }

    /** @param array<string, mixed> $o */
    private static function commonRequest(array $o): void
    {
        self::assertEnvironment($o['environment'], '/environment');
        self::oneOf($o['profile'], self::PROFILES, '/profile');
        self::uuid($o['request_id'], '/request_id');
        self::decimal($o['workspace_id'], '/workspace_id');
    }

    private static function contentItem(mixed $value, string $path): void
    {
        $item = self::object($value, $path);
        $kind = self::string($item['kind'] ?? null, "{$path}/kind");
        if ($kind === 'block') {
            self::closed($item, ['kind', 'id', 'block_type', 'text']);
            self::string($item['id'], "{$path}/id");
            self::string($item['block_type'], "{$path}/block_type");
            self::string($item['text'], "{$path}/text");
            return;
        }
        if ($kind === 'field') {
            self::closed($item, ['kind', 'id', 'field_type', 'label', 'value']);
            self::string($item['id'], "{$path}/id");
            self::string($item['field_type'], "{$path}/field_type");
            self::string($item['label'], "{$path}/label");
            self::jsonValue($item['value'], "{$path}/value");
            return;
        }
        throw new EvidenceCoreException('schema', "{$path}/kind: invalid kind");
    }

    /** @return array<string, mixed> */
    private static function manifestObject(mixed $value, string $path): array
    {
        $obj = self::object($value, $path);
        $allowed = ['role', 'media_type', 'bytes', 'digest'];
        if (array_key_exists('name', $obj)) {
            $allowed[] = 'name';
        }
        self::closed($obj, $allowed);
        self::oneOf($obj['role'], self::OBJECT_ROLES, "{$path}/role");
        self::string($obj['media_type'], "{$path}/media_type");
        self::nonNegativeInt($obj['bytes'], "{$path}/bytes");
        self::digest($obj['digest'], "{$path}/digest");
        if (array_key_exists('name', $obj)) {
            self::string($obj['name'], "{$path}/name");
        }

        return $obj;
    }

    private static function jsonValue(mixed $value, string $path): void
    {
        if ($value === null || is_bool($value) || is_string($value)) {
            return;
        }
        if (is_int($value)) {
            if (abs($value) > 9007199254740991) {
                throw new EvidenceCoreException('schema', "{$path}: unsafe integer");
            }
            return;
        }
        if (is_array($value)) {
            foreach ($value as $k => $v) {
                self::jsonValue($v, $path . '/' . $k);
            }
            return;
        }
        if ($value instanceof JsonObject) {
            self::jsonValue($value->toArray(), $path);
            return;
        }
        throw new EvidenceCoreException('schema', "{$path}: invalid JSON value");
    }

    /** @return array<string, mixed> */
    private static function object(mixed $value, string $path): array
    {
        if ($value instanceof JsonObject) {
            return $value->toArray();
        }
        if (! is_array($value) || array_is_list($value)) {
            throw new EvidenceCoreException('schema', ($path === '' ? '/' : $path) . ': expected object');
        }

        return $value;
    }

    private static function list(mixed $value, string $path): void
    {
        if (! is_array($value) || ! array_is_list($value)) {
            throw new EvidenceCoreException('schema', "{$path}: expected list");
        }
    }

    private static function objectList(mixed $value, string $path, bool $nonEmpty): void
    {
        self::list($value, $path);
        if ($nonEmpty && $value === []) {
            throw new EvidenceCoreException('schema', "{$path}: must be non-empty");
        }
        foreach ($value as $i => $item) {
            self::object($item, "{$path}/{$i}");
        }
    }

    private static function digestList(mixed $value, string $path, bool $nonEmpty): void
    {
        self::list($value, $path);
        if ($nonEmpty && $value === []) {
            throw new EvidenceCoreException('schema', "{$path}: must be non-empty");
        }
        foreach ($value as $i => $digest) {
            self::digest($digest, "{$path}/{$i}");
        }
    }

    /** @param array<string, mixed> $actual @param list<string> $allowed */
    private static function closed(array $actual, array $allowed): void
    {
        sort($allowed);
        $keys = array_keys($actual);
        sort($keys);
        if ($keys !== $allowed) {
            throw new EvidenceCoreException('schema', '/: unexpected members');
        }
    }

    private static function string(mixed $value, string $path): string
    {
        if (! is_string($value)) {
            throw new EvidenceCoreException('schema', "{$path}: expected string");
        }

        return $value;
    }

    private static function nullableString(mixed $value, string $path): void
    {
        if ($value !== null) {
            self::string($value, $path);
        }
    }

    private static function bool(mixed $value, string $path): void
    {
        if (! is_bool($value)) {
            throw new EvidenceCoreException('schema', "{$path}: expected bool");
        }
    }

    private static function nonNegativeInt(mixed $value, string $path): void
    {
        if (! is_int($value) || $value < 0 || abs($value) > 9007199254740991) {
            throw new EvidenceCoreException('schema', "{$path}: expected non-negative safe integer");
        }
    }

    /** @param list<string> $allowed */
    private static function oneOf(mixed $value, array $allowed, string $path): void
    {
        if (! is_string($value) || ! in_array($value, $allowed, true)) {
            throw new EvidenceCoreException('schema', "{$path}: invalid value");
        }
    }

    private static function digest(mixed $value, string $path): void
    {
        if (! Digest::isDigest($value)) {
            throw new EvidenceCoreException('schema', "{$path}: invalid digest");
        }
    }

    private static function uuid(mixed $value, string $path): void
    {
        if (! is_string($value) || preg_match('/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/', $value) !== 1) {
            throw new EvidenceCoreException('schema', "{$path}: invalid UUIDv7");
        }
    }

    private static function time(mixed $value, string $path): void
    {
        try {
            EvidenceTime::parse(self::string($value, $path));
        } catch (EvidenceCoreException) {
            throw new EvidenceCoreException('schema', "{$path}: invalid timestamp");
        }
    }

    private static function nullableTime(mixed $value, string $path): void
    {
        if ($value !== null) {
            self::time($value, $path);
        }
    }

    private static function date(mixed $value, string $path): void
    {
        if (! is_string($value) || preg_match('/^\d{4}-\d{2}-\d{2}$/', $value) !== 1) {
            throw new EvidenceCoreException('schema', "{$path}: invalid date");
        }
        $date = DateTimeImmutable::createFromFormat('!Y-m-d', $value, new DateTimeZone('UTC'));
        $errors = DateTimeImmutable::getLastErrors();
        if ($date === false || (is_array($errors) && ($errors['warning_count'] > 0 || $errors['error_count'] > 0)) || $date->format('Y-m-d') !== $value) {
            throw new EvidenceCoreException('schema', "{$path}: invalid date");
        }
    }

    private static function decimal(mixed $value, string $path): void
    {
        if (! is_string($value) || preg_match('/^(0|[1-9][0-9]*)$/', $value) !== 1) {
            throw new EvidenceCoreException('schema', "{$path}: invalid decimal id");
        }
    }

    private static function hex64(mixed $value, string $path): void
    {
        if (! is_string($value) || preg_match('/^[0-9a-f]{64}$/', $value) !== 1) {
            throw new EvidenceCoreException('schema', "{$path}: invalid hex");
        }
    }
}
