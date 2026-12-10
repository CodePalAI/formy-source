<?php

namespace App\Listeners\Email;

use App\Models\User;
use App\Service\Email\EmailEventBus;
use Illuminate\Auth\Events\Verified;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Support\Facades\DB;

/**
 * Announces `user.email_verified` to the email engine.
 *
 * This is the moment the account becomes usable, and it is the honest starting
 * line for "you have not built a form yet". Counting from signup instead would
 * start the clock on people who never got past the confirmation email, and nag
 * them about a step they cannot reach.
 *
 * Verification arrives by more than one road:
 *
 *   The link or code path fires {@see Verified} through
 *   \App\Service\Auth\EmailVerificationService, and lands here.
 *
 *   Social signup does not. \App\Service\ExternalUserFactory writes
 *   `email_verified_at` straight onto the row, on the reasoning that a provider
 *   already proved the address. No event is fired, so this listener never runs
 *   and the claim below is made at registration instead — see
 *   {@see \App\Listeners\Email\AnnounceUserRegistered} and the sweep.
 *
 * The claim marker is what keeps those two roads from both announcing.
 */
class AnnounceUserVerified implements ShouldQueue
{
    public $afterCommit = true;

    public function __construct(private readonly EmailEventBus $events)
    {
    }

    public function handle(Verified $event): void
    {
        $user = $event->user;

        if (! $user instanceof User) {
            return;
        }

        self::announce($user);
    }

    /**
     * Announce verification once and only once for this user.
     *
     * Shared with the sweep, which has to cover accounts that were verified
     * before this listener existed and social signups that never fire the
     * event. Both call here rather than dispatching directly, so the one-shot
     * marker is the single arbiter of whether the journey already opened.
     */
    public static function announce(User $user): bool
    {
        $bus = app(EmailEventBus::class);

        // insertOrIgnore plus a claiming update, the same shape the form
        // lifecycle uses. Two workers racing — the listener and the sweep, say
        // — both attempt the claim and exactly one wins, without either needing
        // to know the other exists.
        DB::table('user_email_events')->insertOrIgnore([
            'user_id' => $user->id,
            'event_key' => 'user.email_verified',
            'created_at' => $user->email_verified_at ?? now(),
            'updated_at' => now(),
        ]);

        return (bool) DB::transaction(function () use ($user, $bus) {
            $claimed = DB::table('user_email_events')
                ->where('user_id', $user->id)
                ->where('event_key', 'user.email_verified')
                ->whereNull('processed_at')
                ->update(['processed_at' => now(), 'updated_at' => now()]);

            if ($claimed) {
                $bus->dispatch('user.email_verified', $user);
            }

            return $claimed;
        });
    }
}
