<?php

declare(strict_types=1);

namespace App\Services\AnnualReport;

use App\Models\AnnualReport\AnnualReportEvent;
use App\Models\AnnualReport\AnnualReportRequest;
use App\Services\Signing\SigningEvidenceKey;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use InvalidArgumentException;

/**
 * The event log (דוח אירועים, LOG) of an annual report request — rules 2.3.2
 * and 2.4.5: every action by any party, with the server's timestamp, kept in
 * the system, so an original can be told apart from a changed document.
 *
 * Each entry is hash-chained to the one before it (anchored at a per-request
 * genesis) and authenticated with the signing-evidence key, so deleting,
 * reordering or editing an entry — even by someone with database access but
 * without the key — fails {@see verify()}. Appends are serialised by a row
 * lock on the request, which also holds the chain tip.
 *
 * Nothing secret is ever written here: no code, no pre-agreed answer, no full
 * phone number, no signature image. The meta of an event is a small bag of
 * scalars.
 */
final class AnnualReportEventLog
{
    public const HASH_ALGORITHM = 'sha256';

    private const MAX_META_ENTRIES = 16;
    private const MAX_STRING = 300;

    /** Event types, in roughly the order a request lives through them. */
    public const TYPES = [
        'request_created',
        'representative_attested',
        'invitation_sent',
        'invitation_resent',
        'link_opened',
        'code_sent',
        'code_send_refused',
        'code_verified',
        'code_failed',
        'passcode_verified',
        'passcode_failed',
        'access_locked',
        'document_opened',
        'document_source_served',
        'read_confirmed',
        'signature_submitted',
        'signed',
        'signature_rejected',
        'signed_copy_emailed_to_signer',
        'signed_copy_emailed_to_representative',
        'signed_copy_downloaded',
        'request_cancelled',
        'document_change_detected',
        'response_edit_refused',
    ];

    public const ACTORS = [
        AnnualReportEvent::ACTOR_REPRESENTATIVE,
        AnnualReportEvent::ACTOR_SIGNER,
        AnnualReportEvent::ACTOR_SYSTEM,
    ];

    /**
     * The request's IP and user agent, as the server saw them.
     *
     * @return array{ip:?string,user_agent:?string}
     */
    public static function context(?Request $request): array
    {
        if ($request === null) {
            return ['ip' => null, 'user_agent' => null];
        }

        $agent = $request->userAgent();

        return [
            'ip' => $request->ip() ?: null,
            'user_agent' => $agent !== null && trim($agent) !== '' ? Str::limit(trim($agent), 500, '') : null,
        ];
    }

    /**
     * Append one event. Runs in its own (nested) transaction under a row lock
     * on the request, so two writers can never chain onto the same tip.
     *
     * @param  array{ip?:?string,user_agent?:?string,user_id?:?int}  $context
     * @param  array<string, scalar|null>  $meta
     */
    public function append(
        AnnualReportRequest $request,
        string $type,
        string $actor,
        array $context = [],
        array $meta = [],
    ): AnnualReportEvent {
        if (! in_array($type, self::TYPES, true)) {
            throw new InvalidArgumentException("Unknown annual report event type: {$type}");
        }
        if (! in_array($actor, self::ACTORS, true)) {
            throw new InvalidArgumentException("Unknown annual report event actor: {$actor}");
        }

        $event = DB::transaction(function () use ($request, $type, $actor, $context, $meta) {
            $locked = AnnualReportRequest::query()->whereKey($request->id)->lockForUpdate()->firstOrFail();
            $seq = (int) $locked->event_count;
            $previous = $locked->chain_tip ?: self::genesis($locked);

            $record = [
                'request' => (string) $locked->uuid,
                'seq' => $seq,
                'type' => $type,
                'actor' => $actor,
                'actor_user_id' => isset($context['user_id']) ? (int) $context['user_id'] : null,
                'at' => self::now(),
                'ip' => self::clip($context['ip'] ?? null, 45),
                'user_agent' => self::clip($context['user_agent'] ?? null, 500),
                'meta' => self::sanitizeMeta($meta),
            ];
            $hash = self::hash($previous, $record);
            $mac = SigningEvidenceKey::sign(self::macPayload($hash));

            $event = AnnualReportEvent::create([
                'annual_report_request_id' => $locked->id,
                'seq' => $seq,
                'type' => $type,
                'actor' => $actor,
                'actor_user_id' => $record['actor_user_id'],
                'occurred_at' => $record['at'],
                'ip' => $record['ip'],
                'user_agent' => $record['user_agent'],
                'meta' => $record['meta'] === [] ? null : $record['meta'],
                'prev_hash' => $previous,
                'hash' => $hash,
                'mac_key_id' => $mac['key_id'],
                'mac' => $mac['mac'],
            ]);

            $locked->forceFill(['event_count' => $seq + 1, 'chain_tip' => $hash])->save();

            return $event;
        });

        $request->forceFill(['event_count' => $event->seq + 1, 'chain_tip' => $event->hash])->syncOriginalAttributes(['event_count', 'chain_tip']);

        return $event;
    }

    /**
     * Re-derive the chain from the stored rows and check every MAC.
     *
     * @return array{intact:bool,event_count:int,chain_tip:?string,broken_at:?int}
     */
    public function verify(AnnualReportRequest $request): array
    {
        [$tip, $events] = $this->read($request);
        $previous = self::genesis($request);
        $expectedSeq = 0;
        $brokenAt = null;

        foreach ($events as $event) {
            $record = self::recordOf($request, $event);
            $hash = self::hash($previous, $record);
            $valid = $event->seq === $expectedSeq
                && hash_equals($previous, (string) $event->prev_hash)
                && hash_equals($hash, (string) $event->hash)
                && SigningEvidenceKey::verify(self::macPayload($hash), (string) $event->mac_key_id, (string) $event->mac);
            if (! $valid) {
                $brokenAt = $event->seq;
                break;
            }
            $previous = $hash;
            $expectedSeq++;
        }

        $intact = $brokenAt === null
            && $expectedSeq === $tip['event_count']
            && ($expectedSeq === 0 ? $tip['chain_tip'] === null : hash_equals((string) $tip['chain_tip'], $previous));

        return [
            'intact' => $intact,
            'event_count' => $tip['event_count'],
            'chain_tip' => $tip['chain_tip'],
            'broken_at' => $brokenAt ?? ($intact ? null : $expectedSeq),
        ];
    }

    /**
     * The log as it stands, for the sealed signing evidence and the
     * certificate. Bounded: a request that somehow collected more entries keeps
     * its first and last ones and says so; the full log stays in the database.
     *
     * @return array<string,mixed>
     */
    public function snapshot(AnnualReportRequest $request, int $limit = 200): array
    {
        [$tip, $events] = $this->read($request);
        $truncated = $events->count() > $limit;
        if ($truncated) {
            $head = (int) floor($limit / 4);
            $events = $events->take($head)->concat($events->slice($events->count() - ($limit - $head)));
        }

        return array_filter([
            'algorithm' => self::HASH_ALGORITHM,
            'genesis' => self::genesis($request),
            'event_count' => $tip['event_count'],
            'chain_tip' => $tip['chain_tip'],
            'truncated' => $truncated ?: null,
            'events' => $events->map(fn (AnnualReportEvent $event) => array_filter([
                'seq' => $event->seq,
                'type' => $event->type,
                'actor' => $event->actor,
                'at' => $event->occurred_at,
                'ip' => $event->ip,
                'hash' => $event->hash,
            ], fn ($value) => $value !== null))->values()->all(),
        ], fn ($value) => $value !== null);
    }

    /**
     * Re-derive a snapshot taken by {@see snapshot()} — the check the
     * verification page runs on sealed evidence, which no longer needs the
     * database rows. Only the hashes of the entries can be checked here; each
     * entry's own content is authenticated by the evidence seal around it.
     */
    public static function snapshotIsConsistent(?array $snapshot): bool
    {
        if (! is_array($snapshot) || ! is_array($snapshot['events'] ?? null)) {
            return false;
        }
        if (($snapshot['truncated'] ?? false) === true) {
            return is_string($snapshot['chain_tip'] ?? null);
        }
        $events = $snapshot['events'];
        if ($events === []) {
            return ($snapshot['event_count'] ?? null) === 0;
        }
        foreach ($events as $index => $event) {
            if (! is_array($event) || ($event['seq'] ?? null) !== $index || ! is_string($event['hash'] ?? null)) {
                return false;
            }
        }
        $last = end($events);

        return ($snapshot['event_count'] ?? null) === count($events)
            && is_string($snapshot['chain_tip'] ?? null)
            && hash_equals($snapshot['chain_tip'], $last['hash']);
    }

    /**
     * The tip and the entries, read together under the row lock that
     * serialises appends, so an event written meanwhile can never leave the
     * count or the tip out of step with the entries read.
     *
     * @return array{0:array{event_count:int,chain_tip:?string},1:\Illuminate\Support\Collection<int,AnnualReportEvent>}
     */
    private function read(AnnualReportRequest $request): array
    {
        return DB::transaction(function () use ($request) {
            $locked = AnnualReportRequest::query()->whereKey($request->id)->lockForUpdate()->firstOrFail();

            return [
                ['event_count' => (int) $locked->event_count, 'chain_tip' => $locked->chain_tip],
                AnnualReportEvent::query()->where('annual_report_request_id', $locked->id)->orderBy('seq')->get(),
            ];
        });
    }

    private static function genesis(AnnualReportRequest $request): string
    {
        return hash(self::HASH_ALGORITHM, 'formy-annual-report-log-v1:' . $request->uuid);
    }

    private static function recordOf(AnnualReportRequest $request, AnnualReportEvent $event): array
    {
        return [
            'request' => (string) $request->uuid,
            'seq' => $event->seq,
            'type' => $event->type,
            'actor' => $event->actor,
            'actor_user_id' => $event->actor_user_id,
            'at' => $event->occurred_at,
            'ip' => $event->ip,
            'user_agent' => $event->user_agent,
            'meta' => $event->meta ?? [],
        ];
    }

    private static function hash(string $previous, array $record): string
    {
        return hash(self::HASH_ALGORITHM, $previous . "\n" . self::canonicalJson($record));
    }

    private static function macPayload(string $hash): string
    {
        return 'formy-annual-report-event-v1:' . $hash;
    }

    /** UTC, microseconds, fixed width: the same text on every driver. */
    private static function now(): string
    {
        return now()->utc()->format('Y-m-d\TH:i:s.u\Z');
    }

    private static function canonicalJson(array $value): string
    {
        self::canonicalize($value);

        return (string) json_encode($value, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    }

    private static function canonicalize(array &$data): void
    {
        foreach ($data as &$value) {
            if (is_array($value)) {
                self::canonicalize($value);
            }
        }
        unset($value);

        if (! array_is_list($data)) {
            ksort($data, SORT_STRING);
        }
    }

    /**
     * Strings and integers and booleans only. Floats are left out on purpose:
     * their JSON spelling is not guaranteed to survive a round trip, and a
     * chain that cannot be re-derived is indistinguishable from a tampered one.
     *
     * @return array<string, string|int|bool>
     */
    private static function sanitizeMeta(array $meta): array
    {
        $clean = [];
        foreach ($meta as $key => $value) {
            if (count($clean) >= self::MAX_META_ENTRIES) {
                break;
            }
            if (! is_string($key) || $key === '' || $value === null) {
                continue;
            }
            if (is_string($value)) {
                $clean[$key] = self::clip($value, self::MAX_STRING) ?? '';
            } elseif (is_int($value) || is_bool($value)) {
                $clean[$key] = $value;
            }
        }
        ksort($clean, SORT_STRING);

        return $clean;
    }

    private static function clip(mixed $value, int $max): ?string
    {
        if (! is_string($value)) {
            return null;
        }
        $value = trim($value);

        return $value === '' ? null : Str::limit($value, $max, '');
    }
}
