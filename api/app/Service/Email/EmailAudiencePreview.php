<?php

namespace App\Service\Email;

use App\Models\Email\EmailBroadcast;
use App\Models\Email\EmailBroadcastRecipient;
use App\Models\Email\EmailSuppression;
use App\Models\Email\EmailTemplate;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Collection;

/**
 * Counts the whole cohort, but retains only the requested page and one render
 * identity. The two digests bind a review to people, not just a coincidental count.
 */
class EmailAudiencePreview
{
    public function __construct(
        private readonly EmailAudienceResolver $audience,
        private readonly EmailConsentService $consent,
    ) {
    }

    public function forFilter(array $filter, ?EmailTemplate $template, array $options = []): array
    {
        return $this->project($this->audience->matching($filter), $template?->category, $options);
    }

    public function forBroadcast(EmailBroadcast $broadcast, ?EmailTemplate $template, array $options = []): array
    {
        if ($broadcast->audience_locked_at === null) {
            return $this->forFilter($broadcast->audience(), $template, $options);
        }

        return $this->project(
            $broadcast->recipients()->getQuery()->whereIn('status', [
                EmailBroadcastRecipient::STATUS_PENDING,
                EmailBroadcastRecipient::STATUS_CLAIMED,
                EmailBroadcastRecipient::STATUS_UNCERTAIN,
            ])->with('user:id,name,email,blocked_at,created_at'),
            $template?->category,
            $options,
            true,
        );
    }

    public static function addIdentity(\HashContext $hash, ?int $id, string $email, ?string $name): void
    {
        hash_update($hash, json_encode([$id, $email, $name], JSON_THROW_ON_ERROR)."\n");
    }

    public function materializedDigest(EmailBroadcast $broadcast): string
    {
        $hash = hash_init('sha256');
        $broadcast->recipients()->orderBy('id')->chunkById(500, function ($rows) use ($hash) {
            foreach ($rows as $row) {
                self::addIdentity($hash, $row->user_id, $row->email, $row->name);
            }
        });

        return hash_final($hash);
    }

    private function project(Builder $query, ?string $category, array $options, bool $locked = false): array
    {
        $page = max(1, (int) ($options['page'] ?? 1));
        $perPage = min(100, max(1, (int) ($options['per_page'] ?? 25)));
        $term = mb_strtolower(trim((string) ($options['q'] ?? '')));
        $eligibility = $options['eligibility'] ?? 'all';
        $offset = ($page - 1) * $perPage;
        $rows = $sample = $reasons = $seen = [];
        $matched = $legacyCount = $eligible = $filtered = 0;
        $representative = null;
        $digest = hash_init('sha256');
        $recipientDigest = hash_init('sha256');

        if (! $locked) {
            $query->select(['users.id', 'users.name', 'users.email', 'users.blocked_at', 'users.created_at']);
        }

        $query->chunkById(500, function (Collection $chunk) use (
            $locked,
            $category,
            $term,
            $eligibility,
            $offset,
            $perPage,
            &$rows,
            &$sample,
            &$reasons,
            &$seen,
            &$matched,
            &$legacyCount,
            &$eligible,
            &$filtered,
            &$representative,
            $digest,
            $recipientDigest,
        ) {
            $users = $locked ? $chunk->pluck('user')->filter()->unique('id')->values() : $chunk;
            $consent = $category === null ? [] : $this->consent->blockReasonsForUsers($users, $category);

            foreach ($chunk as $record) {
                $user = $locked ? $record->user : $record;
                $email = EmailSuppression::normalize($locked ? $record->email : $user->email);
                $name = $user?->name ?? $record->name;
                $id = $locked ? $record->user_id : $user->id;
                $matched++;
                $legacyMatches = $locked || ($user->blocked_at === null && $user->email !== null);

                if ($legacyMatches) {
                    $legacyCount++;
                    if (count($sample) < 10) {
                        $sample[] = ['id' => $id, 'name' => $name, 'email' => $locked ? $record->email : $user->email];
                    }
                }

                $duplicate = isset($seen[$email]);
                if ($legacyMatches && $email !== '' && ! $duplicate) {
                    $seen[$email] = true;
                    self::addIdentity($recipientDigest, $id, $email, $locked ? $record->name : $name);
                }

                $reason = match (true) {
                    $user === null => 'user_unavailable',
                    $user->blocked_at !== null => 'user_blocked',
                    $email === '' => 'missing_email',
                    $locked && EmailSuppression::normalize($user->email) !== $email => 'user_email_changed',
                    $locked && $record->status === EmailBroadcastRecipient::STATUS_UNCERTAIN => 'acceptance_unknown',
                    filter_var($email, FILTER_VALIDATE_EMAIL) === false => 'invalid_email',
                    $duplicate => 'duplicate_email',
                    default => $consent[$user->id] ?? null,
                };
                $isEligible = $category === null ? null : $reason === null;
                if ($isEligible === true) {
                    $eligible++;
                    $representative ??= $user;
                } elseif ($isEligible === false) {
                    $reasons[$reason] = ($reasons[$reason] ?? 0) + 1;
                }

                $row = [
                    'id' => $id,
                    'name' => $name,
                    'email' => $email,
                    'eligible' => $isEligible,
                    'exclusion_reason' => $category === null ? null : $reason,
                ];
                hash_update($digest, json_encode([
                    $row, $user?->created_at?->toIso8601String(),
                    $locked ? [$record->id, $record->status, $record->claimed_at?->toIso8601String()] : null,
                ], JSON_THROW_ON_ERROR)."\n");

                if (($eligibility === 'eligible' && $isEligible !== true)
                    || ($eligibility === 'excluded' && $isEligible !== false)
                    || ($term !== '' && ! str_contains(mb_strtolower($email.' '.$name), $term))) {
                    continue;
                }

                if ($filtered >= $offset && count($rows) < $perPage) {
                    $rows[] = $row;
                }
                $filtered++;
            }
        });

        ksort($reasons);

        return [
            'payload' => [
                'count' => $legacyCount,
                'sample' => $sample,
                'category' => $category,
                'matched_count' => $matched,
                'eligible_count' => $category === null ? null : $eligible,
                'excluded_count' => $category === null ? null : $matched - $eligible,
                'excluded_by_reason' => (object) $reasons,
                'recipients' => [
                    'data' => $rows,
                    'current_page' => $page,
                    'last_page' => max(1, (int) ceil($filtered / $perPage)),
                    'per_page' => $perPage,
                    'total' => $filtered,
                ],
            ],
            'digest' => hash_final($digest),
            'recipient_digest' => hash_final($recipientDigest),
            'representative' => $representative,
        ];
    }
}
