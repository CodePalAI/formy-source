<?php

namespace App\Service\Email;

use App\Models\Email\EmailMessage;
use App\Models\Email\EmailPreference;
use App\Models\Email\EmailSuppression;
use App\Models\User;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\URL;

/**
 * The one place that answers "may we send this address this kind of mail".
 *
 * Every path into sending goes through here — the `MessageSending` gate, the
 * automation engine, broadcasts, the admin's test send. One implementation
 * because consent that is enforced in three places is consent that is enforced
 * in two places after the next refactor.
 *
 * The rule the whole design turns on: **transactional mail is not suppressible
 * by choice, only by breakage.** Somebody who unsubscribes from product tips
 * still needs their password reset to arrive. So an unsubscribe writes the
 * `optional` scope, and only a hard bounce — an address that provably does not
 * receive mail — writes `all`.
 */
class EmailConsentService
{
    /**
     * Why this address may not be mailed, or null if it may.
     *
     * Returns the reason rather than a boolean because the caller records it:
     * a ledger row saying "suppressed" without saying why is a support ticket.
     */
    public function blockReason(?string $email, ?string $category, ?User $user = null): ?string
    {
        $email = EmailSuppression::normalize($email);

        if ($email === '') {
            return null;
        }

        $suppression = EmailSuppression::query()
            ->active()
            ->where('email', $email)
            ->orderBy('id')
            ->get()
            ->first(fn (EmailSuppression $row) => $row->blocks($category));

        if ($suppression !== null) {
            return $suppression->reason;
        }

        if ($this->isOptional($category) && $user !== null && ! $this->prefers($user, $category)) {
            return 'preference';
        }

        return null;
    }

    public function allows(?string $email, ?string $category, ?User $user = null): bool
    {
        return $this->blockReason($email, $category, $user) === null;
    }

    /**
     * The same consent verdict for a page of accounts, without per-user queries.
     *
     * @return array<int, string|null>
     */
    public function blockReasonsForUsers(Collection $users, string $category): array
    {
        $emails = $users->map(fn (User $user) => EmailSuppression::normalize($user->email))
            ->filter()->unique()->values();
        $suppressions = EmailSuppression::query()->active()->whereIn('email', $emails)
            ->orderBy('id')->get()->groupBy('email');
        $preferences = $this->isOptional($category)
            ? EmailPreference::query()->whereIn('user_id', $users->pluck('id'))
                ->where('topic', $category)->get()->keyBy('user_id')
            : collect();

        return $users->mapWithKeys(function (User $user) use ($category, $suppressions, $preferences) {
            $suppression = ($suppressions[EmailSuppression::normalize($user->email)] ?? collect())
                ->first(fn (EmailSuppression $row) => $row->blocks($category));

            return [$user->id => $suppression?->reason
                ?? (isset($preferences[$user->id]) && ! $preferences[$user->id]->subscribed ? 'preference' : null)];
        })->all();
    }

    /**
     * Whether the category is one a person is allowed to decline.
     *
     * `operational` is excluded along with `transactional`: it is mail to us,
     * about abuse reports and integrity alerts, and is not addressed to a
     * customer who could have an opinion about it.
     */
    public function isOptional(?string $category): bool
    {
        return in_array($category, [
            EmailMessage::CATEGORY_LIFECYCLE,
            EmailMessage::CATEGORY_MARKETING,
        ], true);
    }

    private function prefers(User $user, string $topic): bool
    {
        $preference = EmailPreference::query()
            ->where('user_id', $user->id)
            ->where('topic', $topic)
            ->first();

        // No row means no decision, and no decision means subscribed.
        return $preference === null || $preference->subscribed;
    }

    /**
     * Record a suppression, or widen one that already exists.
     *
     * Idempotent by (email, scope) because the events that call this repeat:
     * SES re-delivers notifications, and a person who unsubscribes twice has
     * not changed their mind twice.
     */
    public function suppress(
        string $email,
        string $scope,
        string $reason,
        ?string $source = null,
        ?int $createdBy = null,
        ?int $emailMessageId = null,
        ?string $note = null,
    ): EmailSuppression {
        $attributes = [
            'reason' => $reason,
            'source' => $source,
            'created_by' => $createdBy,
            'email_message_id' => $emailMessageId,
            'note' => $note,
            // A re-suppression clears any expiry: the address broke again.
            'expires_at' => null,
        ];

        return DB::transaction(function () use ($email, $scope, $reason, $attributes) {
            $suppression = EmailSuppression::query()->lockForUpdate()->firstOrCreate(
                ['email' => EmailSuppression::normalize($email), 'scope' => $scope],
                $attributes,
            );

            if (! $suppression->wasRecentlyCreated) {
                // A signed self-service link must not turn an independent
                // block into an unsubscribe that the same link can then undo.
                if ($reason === EmailSuppression::REASON_UNSUBSCRIBE
                    && $suppression->reason !== EmailSuppression::REASON_UNSUBSCRIBE
                    && ($suppression->expires_at === null || $suppression->expires_at->isFuture())) {
                    $attributes = ['expires_at' => null];
                }

                $suppression->fill($attributes)->save();
            }

            return $suppression;
        });
    }

    /**
     * Lift voluntary unsubscribes, not independent delivery or admin blocks.
     *
     * Bounces, complaints and manual blocks require an admin decision. A signed
     * link reverses the unsubscribe it created; it is not a suppression override.
     */
    public function resubscribe(string $email): int
    {
        return EmailSuppression::query()
            ->where('email', EmailSuppression::normalize($email))
            ->where('reason', EmailSuppression::REASON_UNSUBSCRIBE)
            ->delete();
    }

    public function setPreference(User $user, string $topic, bool $subscribed, ?string $source = null): EmailPreference
    {
        return EmailPreference::query()->updateOrCreate(
            ['user_id' => $user->id, 'topic' => $topic],
            ['subscribed' => $subscribed, 'source' => $source],
        );
    }

    /**
     * The address's own unsubscribe link.
     *
     * Signed rather than tokenised in a table. A one-click unsubscribe has to
     * work from a mail client that will not send cookies, months after the mail
     * was sent, without a session — and a signed URL does that without a row
     * per recipient per send. The signature covers the address, so one cannot
     * be edited into another.
     */
    public function unsubscribeUrl(string $email, ?string $category = null): string
    {
        return URL::signedRoute('email.unsubscribe', [
            'email' => EmailSuppression::normalize($email),
            'category' => $category,
        ]);
    }

    /**
     * The RFC 8058 endpoint mail clients POST to from the native unsubscribe UI.
     *
     * The signature is still minted for Laravel's route (`/email/unsubscribe`).
     * Production only forwards `/api/*` to the API and strips that prefix before
     * Laravel sees the request, so adding `/api` here gets Gmail to the API
     * without changing the URL Laravel validates.
     */
    public function oneClickUnsubscribeUrl(string $email, ?string $category = null): string
    {
        return $this->withApiPrefix($this->unsubscribeUrl($email, $category));
    }

    /**
     * The link the footer shows for a given send, or null when the category is
     * one the reader may not decline.
     */
    public function unsubscribeUrlFor(?string $email, ?string $category): ?string
    {
        if ($email === null || $email === '' || ! $this->isOptional($category)) {
            return null;
        }

        return $this->unsubscribeUrl($email, $category);
    }

    public function oneClickUnsubscribeUrlFor(?string $email, ?string $category): ?string
    {
        if ($email === null || $email === '' || ! $this->isOptional($category)) {
            return null;
        }

        return $this->oneClickUnsubscribeUrl($email, $category);
    }

    /**
     * The link to somebody's own notification settings.
     *
     * Signed and unauthenticated for the same reason the unsubscribe link is:
     * the reader is in a mail client with no session, and a preferences link
     * that lands on a login form is a preferences link that becomes an
     * unsubscribe — or, worse, a spam complaint.
     *
     * This is why it exists at all. Sixteen shipped templates rendered a
     * "manage your preferences" link built by string-concatenating
     * `/settings/notifications` onto the front-end URL, and that route had
     * never been written. Every one of those footers pointed at a 404: the
     * gentlest way we offered people to ask for less mail was the one that did
     * not work.
     */
    public function preferencesUrl(string $email): string
    {
        return URL::signedRoute('email.preferences', [
            'email' => EmailSuppression::normalize($email),
        ]);
    }

    /**
     * The link a footer should show, or null when we do not know who we are
     * writing to.
     */
    public function preferencesUrlFor(?string $email): ?string
    {
        $email = $email === null ? '' : trim($email);

        return $email === '' ? null : $this->preferencesUrl($email);
    }

    /**
     * The way back, handed to the landing page after an unsubscribe.
     *
     * Signed separately rather than reusing the unsubscribe signature, so the
     * link that undoes the action cannot be produced by anyone holding only the
     * link that performs it.
     */
    public function resubscribeUrl(string $email): string
    {
        return URL::signedRoute('email.resubscribe', [
            'email' => EmailSuppression::normalize($email),
        ]);
    }

    private function withApiPrefix(string $url): string
    {
        $parts = parse_url($url);
        $path = (string) ($parts['path'] ?? '');

        if ($path === '/api' || str_starts_with($path, '/api/')) {
            return $url;
        }

        $prefixedPath = '/api/'.ltrim($path, '/');
        $query = isset($parts['query']) ? '?'.$parts['query'] : '';
        $fragment = isset($parts['fragment']) ? '#'.$parts['fragment'] : '';

        if (! isset($parts['scheme'], $parts['host'])) {
            return $prefixedPath.$query.$fragment;
        }

        $auth = isset($parts['user'])
            ? $parts['user'].(isset($parts['pass']) ? ':'.$parts['pass'] : '').'@'
            : '';
        $port = isset($parts['port']) ? ':'.$parts['port'] : '';

        return $parts['scheme'].'://'.$auth.$parts['host'].$port.$prefixedPath.$query.$fragment;
    }
}
