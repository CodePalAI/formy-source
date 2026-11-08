<?php

namespace App\Service\Auth;

use App\Events\Auth\UserPhoneAdded;
use App\Models\User;
use App\Services\Messaging\AccountConsent;
use App\Services\Messaging\PhoneNumber;
use Illuminate\Contracts\Database\Query\Builder;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/**
 * The account holder's own mobile number.
 *
 * Mobile-capable only: the number exists so Formy can reach the person on
 * WhatsApp and recognise them when they call support, and a landline does
 * neither. There is no one-time code; the format is checked, the number is
 * not proven.
 */
final class AccountPhone
{
    public const PROBLEM_INVALID = 'invalid';

    public const PROBLEM_NOT_MOBILE = 'not_mobile';

    public const SOURCE_KEY = 'phone_source';

    public function __construct(private readonly AccountConsent $consents)
    {
    }

    /** The number as an account mobile, or null when it cannot be one. */
    public static function parse(mixed $raw): ?PhoneNumber
    {
        if (! is_string($raw) || mb_strlen($raw) > 64) {
            return null;
        }

        $phone = PhoneNumber::parse($raw);

        return $phone?->smsCapable ? $phone : null;
    }

    /** Why a typed number cannot be an account mobile, or null when it can. */
    public static function problem(mixed $raw): ?string
    {
        if (self::parse($raw) !== null) {
            return null;
        }

        // A real number of another line type (a landline, VoIP, toll-free)
        // was typed on purpose; say what is wrong with it rather than that it
        // is not a number at all.
        return is_string($raw) && mb_strlen($raw) <= 64 && PhoneNumber::recognised($raw)
            ? self::PROBLEM_NOT_MOBILE
            : self::PROBLEM_INVALID;
    }

    /** How the number reads on screen: national for Israeli numbers, international otherwise. */
    public static function display(?string $e164): ?string
    {
        $phone = $e164 === null ? null : PhoneNumber::parse($e164);

        if ($phone === null) {
            return null;
        }

        return $phone->region === 'IL' ? $phone->national : $phone->international();
    }

    /**
     * The pair every staff surface sends with a user's identity: the stored
     * E.164 (what is copied and dialled) and how it reads on screen. Both are
     * null for an account without a number.
     *
     * @return array{phone: string|null, phone_display: string|null}
     */
    public static function fields(?string $e164): array
    {
        $e164 = $e164 === '' ? null : $e164;

        return [
            'phone' => $e164,
            // A stored value libphonenumber no longer accepts still reads as
            // itself rather than vanishing from the console.
            'phone_display' => $e164 === null ? null : (self::display($e164) ?? $e164),
        ];
    }

    /** Whether {@see self::orWhereMatches()} would add anything for this term. */
    public static function isSearchTerm(string $term): bool
    {
        return PhoneNumber::parse($term) !== null || PhoneNumber::searchPattern($term) !== null;
    }

    /**
     * Add "the account mobile matches this term" to an OR group of a user
     * search. The full number is matched exactly once it parses; a partial
     * number in any of the ways people write one is matched as a prefix (or a
     * long-enough fragment) of the stored E.164.
     */
    public static function orWhereMatches(Builder $query, string $term, string $column = 'phone'): void
    {
        if (($phone = PhoneNumber::parse($term)) !== null) {
            $query->orWhere($column, $phone->e164);
        }

        if (($pattern = PhoneNumber::searchPattern($term)) !== null) {
            $query->orWhere($column, 'like', $pattern);
        }
    }

    /**
     * Save the account's number.
     *
     * A first number (the account had none) raises UserPhoneAdded once the
     * write commits; that is what queues the welcome. A changed number
     * withdraws the permission given for the old one and never raises it
     * again, so nobody is welcomed twice. Consent is recorded only when the
     * notice shown grants it.
     */
    public function save(User $user, PhoneNumber $phone, mixed $notice, string $source, ?Request $request = null): User
    {
        DB::transaction(function () use ($user, $phone, $notice, $source, $request): void {
            /** @var User $locked */
            $locked = User::query()->whereKey($user->getKey())->lockForUpdate()->firstOrFail();
            $previous = $locked->phone;

            if ($previous !== $phone->e164) {
                if ($previous !== null) {
                    $this->consents->revokeAll($locked, 'phone_changed');
                }

                $locked->forceFill([
                    'phone' => $phone->e164,
                    'phone_added_at' => now(),
                    'meta' => array_merge($locked->meta ?? [], [self::SOURCE_KEY => $source]),
                ])->save();
            }

            $this->consents->record($locked, $phone, $notice, $source, $request);

            if ($previous === null) {
                UserPhoneAdded::dispatch($locked->id, $source);
            }
        });

        return $user->refresh();
    }

    /** Remove the number and every permission given for it. */
    public function clear(User $user): User
    {
        DB::transaction(function () use ($user): void {
            /** @var User $locked */
            $locked = User::query()->whereKey($user->getKey())->lockForUpdate()->firstOrFail();

            if ($locked->phone === null) {
                return;
            }

            $this->consents->revokeAll($locked, 'phone_removed');
            $meta = $locked->meta ?? [];
            unset($meta[self::SOURCE_KEY]);
            $locked->forceFill(['phone' => null, 'phone_added_at' => null, 'meta' => $meta])->save();
        });

        return $user->refresh();
    }
}
