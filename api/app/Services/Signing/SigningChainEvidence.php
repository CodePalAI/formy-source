<?php

namespace App\Services\Signing;

use App\Models\Forms\FormSubmission;
use App\Models\Forms\FormSubmissionParticipant;
use App\Services\Signature\SignatureEvidenceBuilder;
use Illuminate\Support\Collection;
use RuntimeException;

/**
 * Tamper-evidence for the approval chain.
 *
 * Without this the certificate is an assertion by our database rather than
 * evidence: anyone with write access could change a decision, a signature or
 * a timestamp after the fact and nothing would disagree with them. That is
 * exactly the claim a dispute turns on — "that was altered after I approved
 * it" — and it is the one claim a signature product must be able to answer.
 *
 * Each decision is hashed with its predecessor's hash, so the links form a
 * chain: altering any earlier decision changes every hash after it, and the
 * stored tips stop matching what the data re-derives to. The submission keeps
 * the head of the chain and its length, so removing the last decision — the
 * cheapest edit available to an insider, and often the most valuable one — is
 * detected too.
 *
 * The chain is anchored to the respondent's own signature evidence rather
 * than to a fresh genesis, so tampering with the original signature also
 * breaks every manager approval that followed it. The document and its
 * approvals stand or fall together, which is what people actually mean when
 * they say a signed document is intact.
 */
class SigningChainEvidence
{
    public const HASH_ALGORITHM = 'sha256';

    /**
     * Compute the tip for one decision, given its predecessor.
     *
     * The signature is bound by its own hash rather than embedded: a
     * half-megabyte data URL does not belong inside a chain link, and its
     * digest proves just as conclusively that the image was not swapped.
     */
    public static function link(FormSubmissionParticipant $participant, string $previousTip): string
    {
        return SigningEvidenceKey::sign(self::linkPayload($participant, $previousTip))['mac'];
    }

    private static function linkPayload(FormSubmissionParticipant $participant, string $previousTip): string
    {
        $payload = [
            'seq' => (int) $participant->evidence_seq,
            'participant_id' => (int) $participant->id,
            // Which document these approvals were given on. Without it a real
            // chain can simply be relocated: move the participant rows to
            // another submission, copy the heads across, and every link still
            // re-derives — manufacturing approvals nobody gave on that
            // document, which is worse than deleting ones they did.
            'submission_id' => (int) $participant->form_submission_id,
            'revision' => (int) $participant->revision,
            'routing_order' => (int) $participant->routing_order,
            'email' => (string) $participant->email,
            // Printed on the certificate beside the decision, so it has to be
            // bound: the name is who the document says agreed to it.
            'name' => $participant->name,
            'action' => (string) $participant->action,
            'decision' => (string) $participant->decision,
            'decided_at' => optional($participant->completed_at)->toIso8601String(),
            'comment' => $participant->decision_comment,
            // What they were shown. Binding this is what refutes "that clause
            // was added after I approved it".
            'content_hash' => $participant->content_hash,
            'signature_hash' => $participant->signature === null
                ? null
                : hash(self::HASH_ALGORITHM, $participant->signature),
            // Intent to sign is legally load-bearing, so it must not be
            // rewritable after the fact either.
            'consent' => $participant->meta['consent'] ?? null,
            'decided_ip' => $participant->meta['decided_ip'] ?? null,
        ];

        // Who a signer sharing a mailbox said they were. Bound only when one
        // was given, so every link sealed before statements existed — and
        // every decision that needed none — serialises to exactly the bytes
        // it was signed over.
        $statement = $participant->meta['identity_statement'] ?? null;
        if (is_array($statement)) {
            $payload['identity_statement'] = [
                'typed_name' => $statement['typed_name'] ?? null,
                'expected_name' => $statement['expected_name'] ?? null,
                'matches_expected' => $statement['matches_expected'] ?? null,
                'declared_at' => $statement['declared_at'] ?? null,
            ];
        }

        // The company stamp a signer placed under their signature. Bound
        // only when one was applied, for the same reason: every link sealed
        // without one serialises to exactly the bytes it was signed over.
        $stamp = $participant->meta['stamp'] ?? null;
        if (is_array($stamp)) {
            $payload['stamp'] = [
                'source' => $stamp['source'] ?? null,
                'applied_at' => $stamp['applied_at'] ?? null,
                'stamp_sha256' => $stamp['stamp_sha256'] ?? null,
                'signature_sha256' => $stamp['signature_sha256'] ?? null,
                'composite_sha256' => $stamp['composite_sha256'] ?? null,
            ];
        }

        return $previousTip . self::canonicalJson($payload);
    }

    /**
     * Seal a decision into the chain.
     *
     * Must be called inside the transaction that recorded the decision, which
     * already holds the submission lock — that lock is what makes the
     * sequence number safe to assign by reading the current maximum.
     */
    public static function seal(FormSubmission $submission, FormSubmissionParticipant $participant): void
    {
        // Fail before any evidence writes, even when appending to a legacy
        // chain. Legacy keys never mint new links or standalone artifacts.
        SigningEvidenceKey::currentKeyId();

        $previous = self::chained($submission, $submission->revision)->last();
        $seq = $previous ? ((int) $previous->evidence_seq + 1) : 1;

        if (! self::verify($submission)['intact']) {
            throw new RuntimeException('Cannot append to signing evidence that does not verify.');
        }

        $participant->forceFill(['evidence_seq' => $seq]);
        $signed = SigningEvidenceKey::sign(self::linkPayload(
            $participant,
            $previous?->evidence_chain_tip ?: self::anchor($submission)
        ));
        $participant->forceFill([
            'evidence_chain_tip' => $signed['mac'],
            'meta' => array_merge($participant->meta ?? [], ['evidence_key_id' => $signed['key_id']]),
        ])->save();

        // The head is what makes truncation visible. Dropping the last
        // decision would otherwise leave a shorter chain that still verifies.
        // Recorded per revision, because a superseded round is evidence in
        // its own right and must stay just as hard to quietly shorten.
        // Assigned rather than array_merge'd: revision keys are numeric, and
        // array_merge renumbers numeric keys instead of overwriting them —
        // which silently files every revision's head under a fresh index and
        // leaves the live revision looking tampered with.
        $heads = $submission->evidence_chain_heads ?? [];
        $headSeal = SigningEvidenceKey::sign(self::headPayload(
            (int) $submission->id,
            (int) $submission->revision,
            $seq,
            (string) $participant->evidence_chain_tip
        ));
        $heads[(string) $submission->revision] = [
            'tip' => $participant->evidence_chain_tip,
            'count' => $seq,
            // Keyed like the links themselves. A plain copy of the last tip
            // would leave truncation — the very edit the head exists to catch,
            // and the one an insider most wants, since the record they drop is
            // usually a refusal — forgeable with two SELECTs and an UPDATE.
            'seal' => $headSeal['mac'],
            'key_id' => $headSeal['key_id'],
        ];

        $submission->forceFill(['evidence_chain_heads' => $heads])->save();
    }

    /**
     * The keyed commitment to a revision's chain length and head.
     */
    private static function headPayload(int $submissionId, int $revision, int $count, string $tip): string
    {
        return $submissionId . ':' . $revision . ':' . $count . ':' . $tip;
    }

    /**
     * Where the chain starts: the respondent's own signature evidence, when
     * they signed, so their signature is inside the same chain.
     */
    public static function anchor(FormSubmission $submission): string
    {
        $tip = $submission->meta['signature_evidence']['audit_trail']['chain_tip'] ?? null;

        return is_string($tip) && $tip !== ''
            ? $tip
            : SignatureEvidenceBuilder::CHAIN_GENESIS;
    }

    /**
     * The sealed decisions of a revision, in the order they were sealed.
     *
     * Ordered by the recorded sequence rather than by timestamp: two people in
     * a parallel group can decide within the same second, and any order we
     * inferred afterwards could disagree with the order the links were built
     * in — reporting tampering on a record nobody had touched.
     *
     * Reads the already-loaded relation when there is one. The submissions
     * listing eager-loads participants and then verifies every row, so
     * querying here would reintroduce exactly the N+1 the listing avoids.
     *
     * @return Collection<int,FormSubmissionParticipant>
     */
    public static function chained(FormSubmission $submission, ?int $revision = null): Collection
    {
        $revision ??= $submission->revision;

        if ($submission->relationLoaded('participants')) {
            return $submission->participants
                ->where('revision', $revision)
                ->filter(fn (FormSubmissionParticipant $p) => $p->evidence_seq !== null)
                ->sortBy('evidence_seq')
                ->values();
        }

        return $submission->participants()
            ->where('revision', $revision)
            ->whereNotNull('evidence_seq')
            ->orderBy('evidence_seq')
            ->get();
    }

    /**
     * Re-derive the whole chain and report whether it still matches.
     *
     * @return array{intact:bool,checked:int,broken_at:?int,reason:?string}
     */
    public static function verify(FormSubmission $submission, ?int $revision = null): array
    {
        $revision ??= $submission->revision;
        $chained = self::chained($submission, $revision);

        $previous = self::anchor($submission);
        $checked = 0;

        foreach ($chained as $participant) {
            $meta = $participant->meta ?? [];
            $hasKeyId = array_key_exists('evidence_key_id', $meta);
            $keyId = $meta['evidence_key_id'] ?? null;

            if (($hasKeyId && ! is_string($keyId))
                || ! is_string($participant->evidence_chain_tip)
                || ! SigningEvidenceKey::verify(
                    self::linkPayload($participant, $previous),
                    $keyId,
                    $participant->evidence_chain_tip
                )) {
                return [
                    'intact' => false,
                    'checked' => $checked,
                    'broken_at' => (int) $participant->id,
                    'reason' => 'chain_broken',
                ];
            }

            $previous = $participant->evidence_chain_tip;
            $checked++;
        }

        $head = $submission->evidence_chain_heads[(string) $revision] ?? null;

        // Fails closed: once anything has been sealed, a missing head is
        // itself the tampering. Gating on the head being present would let an
        // insider delete the last decision and then delete the head, which is
        // one more UPDATE than the edit they already made.
        if ($checked > 0 || $head !== null) {
            $headMatches = is_array($head)
                && $checked === (int) ($head['count'] ?? -1)
                && is_string($head['tip'] ?? null)
                && hash_equals($head['tip'], $previous)
                // The seal is what makes the head unforgeable without the key.
                && is_string($head['seal'] ?? null)
                && (! array_key_exists('key_id', $head) || is_string($head['key_id']))
                && SigningEvidenceKey::verify(
                    self::headPayload((int) $submission->id, $revision, $checked, $previous),
                    $head['key_id'] ?? null,
                    $head['seal']
                );

            if (! $headMatches) {
                return [
                    'intact' => false,
                    'checked' => $checked,
                    'broken_at' => null,
                    'reason' => 'chain_broken',
                ];
            }
        }

        // The links prove the decisions were not rewritten. They say nothing
        // about the document those decisions were given on still saying the
        // same thing — and the text can be edited by ordinary means once the
        // chain finishes. A signature attesting to words nobody saw is the
        // failure this whole feature exists to prevent, so it is checked
        // rather than assumed.
        if ($checked > 0
            && $revision === $submission->revision
            && ! self::contentStillMatches($submission, $chained)) {
            return [
                'intact' => false,
                'checked' => $checked,
                'broken_at' => null,
                'reason' => 'content_changed',
            ];
        }

        return ['intact' => true, 'checked' => $checked, 'broken_at' => null, 'reason' => null];
    }

    /**
     * Does the document still say what the people who signed it were shown?
     *
     * Only asked of the live revision. A superseded round's snapshot is
     * *supposed* to differ from the current text — it is the record of what
     * the person who objected was shown before the correction — so comparing
     * it to live data would condemn the feature's own history to reading as
     * forged. Its links and head still verify, which is what protects it.
     *
     * Skipped while a correction round is open, for the same reason: that
     * state exists precisely so the owner can change the text, and the next
     * revision's signatures are taken against the corrected version.
     */
    private static function contentStillMatches(FormSubmission $submission, Collection $chained): bool
    {
        if ($submission->routing_status === FormSubmission::ROUTING_CHANGES_REQUESTED) {
            return true;
        }

        $signed = $chained->first()?->content_hash;

        if (! is_string($signed) || $signed === '') {
            return true;
        }

        return hash_equals($signed, FormSubmission::computeDocumentHash($submission->data ?? []));
    }

    private static function canonicalJson(array $value): string
    {
        self::canonicalize($value);

        return (string) json_encode($value, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    }

    /**
     * Sort keys at every depth so the same record always serialises to the
     * same bytes, whatever order the fields happen to arrive in.
     */
    private static function canonicalize(array &$data): void
    {
        foreach ($data as &$value) {
            if (is_array($value)) {
                self::canonicalize($value);
            }
        }
        unset($value);

        ksort($data);
    }
}
