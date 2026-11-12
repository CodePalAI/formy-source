<?php

namespace App\Service\Email\Recovery;

use App\Http\Middleware\TrackUserActivity;
use App\Models\Forms\Form;
use App\Models\Forms\FormSubmission;
use App\Models\User;
use Illuminate\Support\Carbon;

/**
 * Works out which of the stuck stages somebody is in.
 *
 * Deliberately reads the same facts the admin user list reads — forms the user
 * authored (never an untouched draft the editor kept by itself), completed submissions across them — so the console and the mail
 * never disagree about whether somebody is stuck. If the list says "0 responses"
 * and the email says "we noticed you got your first response", one of them is
 * lying to an operator who is about to make a decision based on it.
 */
class RecoveryStateResolver
{
    /**
     * Resolve one user's stage.
     *
     * Verification comes first even when the person has already built
     * something. It is the lowest rung and the one that breaks everything
     * above it — an unverified account cannot reliably receive the response
     * notifications that make a published form worth having — so "finish
     * signing up" is the honest next step regardless of what else they did.
     */
    public function resolve(User $user): RecoveryState
    {
        if ($user->email_verified_at === null) {
            return new RecoveryState(
                user: $user,
                stage: RecoveryStage::Unverified,
                stageSince: $user->created_at,
                formCount: $this->formCount($user),
            );
        }

        $forms = $this->forms($user);

        if ($forms->isEmpty()) {
            return new RecoveryState(
                user: $user,
                // From verification, not signup: somebody who confirmed their
                // address two minutes ago is at the start of this stage even if
                // they registered last week.
                stage: RecoveryStage::NoForm,
                stageSince: $user->email_verified_at,
            );
        }

        $completed = $this->completedResponseCount($user);

        if ($completed > 0) {
            return new RecoveryState(
                user: $user,
                stage: RecoveryStage::Activated,
                stageSince: null,
                formCount: $forms->count(),
                completedResponses: $completed,
            );
        }

        $published = $forms
            ->filter(fn (Form $form) => $form->visibility === 'public' && ! $form->is_closed)
            // Oldest first: the one that has been waiting longest for an
            // answer is the one worth talking about.
            ->sortBy(fn (Form $form) => $form->published_at ?? $form->created_at)
            ->first();

        if ($published !== null) {
            return new RecoveryState(
                user: $user,
                stage: RecoveryStage::PublishedNoResponses,
                stageSince: $published->published_at ?? $published->created_at,
                form: $published,
                formCount: $forms->count(),
            );
        }

        // Everything they have is a draft or closed. Newest first here: the
        // draft they touched last is the one they were trying to finish.
        $draft = $forms
            ->sortByDesc(fn (Form $form) => $form->updated_at ?? $form->created_at)
            ->first();

        return new RecoveryState(
            user: $user,
            stage: RecoveryStage::DraftForm,
            stageSince: $draft?->created_at,
            form: $draft,
            formCount: $forms->count(),
        );
    }

    /**
     * The stage a run was scheduled for, compared against where the person is
     * now. Progress past the reminder's rung makes it pointless to send.
     */
    public function hasMovedPast(RecoveryState $state, RecoveryStage $scheduledFor): bool
    {
        return $state->stage->rank() > $scheduledFor->rank();
    }

    /**
     * @return \Illuminate\Support\Collection<int, Form>
     */
    private function forms(User $user)
    {
        return $user->forms()
            ->authored()
            ->select(['id', 'title', 'slug', 'visibility', 'published_at', 'closes_at', 'created_at', 'updated_at', 'creator_id', 'workspace_id'])
            ->orderByDesc('created_at')
            // A person with forty forms is not in an onboarding stage; the cap
            // keeps this a bounded read on the send path.
            ->limit(50)
            ->get();
    }

    private function formCount(User $user): int
    {
        return $user->forms()->authored()->count();
    }

    /**
     * Completed responses only.
     *
     * A partial submission is somebody who started typing and left; counting it
     * as activation would mean the person who most needs the "nobody has
     * answered yet" nudge is exactly the one excluded from it.
     */
    private function completedResponseCount(User $user): int
    {
        return $user->submissions()
            ->where('form_submissions.status', FormSubmission::STATUS_COMPLETED)
            ->count();
    }

    /**
     * Is the account in a state where any recovery mail is appropriate?
     *
     * Kept here rather than in the policy because these are facts about the
     * person, not preferences about the campaign.
     */
    public function isContactable(User $user): bool
    {
        if ($user->blocked_at !== null) {
            return false;
        }

        if (method_exists($user, 'trashed') && $user->trashed()) {
            return false;
        }

        return filled($user->email);
    }

    /**
     * Is somebody at the keyboard right now?
     *
     * Three grades of evidence, in order:
     *
     *   1. `last_present_at` — a deliberate browser signal, gated on real human
     *      input and a visible tab. When it exists it is the answer.
     *   2. `last_seen_at` — an API request happened. A weak proxy, and read at
     *      its own resolution: see below.
     *   3. Nothing at all — treated as away.
     *
     * The third case is the important one. Absence of evidence must resolve to
     * "away", not to an indefinite hold: an account that never reports presence
     * (an old browser, a blocked request, a user who signed up and closed the
     * tab) would otherwise be protected from every reminder forever, which is
     * precisely the person the reminders exist for.
     */
    public function isActiveNow(User $user, RecoveryPolicy $policy, ?Carbon $now = null): bool
    {
        $now = $now?->copy() ?? now();
        $threshold = $now->copy()->subMinutes($policy->inactivityGraceMinutes());

        if ($user->last_present_at !== null) {
            return $user->last_present_at->greaterThan($threshold);
        }

        // No first-party presence has ever been recorded for this account, so
        // fall back to the analytics signal — but read it at the resolution it
        // actually has. TrackUserActivity writes it at most once every
        // THROTTLE_MINUTES, so a value of X does not mean "last request at X";
        // it means "a request happened somewhere in [X, X + throttle]".
        // Comparing that to the same short threshold as a real presence ping
        // calls somebody away who is demonstrably still reading the page, and
        // since a new account now lands directly in form creation, that person
        // would be told "need a hand getting started?" while getting started.
        //
        // The pad is the throttle itself rather than a number written here, so
        // it tracks that constant: it was a quarter of an hour and is now a
        // minute, and the day somebody changes it again this stays correct
        // without anyone remembering to visit.
        //
        // This only ever applies to accounts that have never once reported
        // presence — a single click, keypress or scroll replaces it with the
        // precise signal above. So it lengthens the wait for people we have no
        // interaction evidence about at all, and for nobody else.
        if ($user->last_seen_at !== null) {
            $stale = $now->copy()->subMinutes(
                TrackUserActivity::THROTTLE_MINUTES + $policy->inactivityGraceMinutes()
            );

            return $user->last_seen_at->greaterThan($stale);
        }

        return false;
    }

    /**
     * Whether the "they are busy" answer above is a guess.
     *
     * True only when the account has never reported presence and we are
     * leaning on the throttled request signal instead. The hold is the same
     * either way; what differs is what an operator should be told, and
     * "possibly on the site" is a different sentence from "on the site".
     */
    public function activityIsInferred(User $user): bool
    {
        return $user->last_present_at === null && $user->last_seen_at !== null;
    }

    /**
     * The last credible sign of life, for display. Best-effort by
     * construction: a closed laptop reports nothing.
     */
    public function lastSeenAt(User $user): ?Carbon
    {
        return $user->last_present_at ?? $user->last_seen_at;
    }
}
