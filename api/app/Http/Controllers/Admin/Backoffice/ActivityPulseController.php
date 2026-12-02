<?php

namespace App\Http\Controllers\Admin\Backoffice;

use App\Http\Controllers\Controller;
use App\Models\Forms\Form;
use App\Models\Forms\FormSubmission;
use App\Models\User;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;

/**
 * "What happened since I last looked" for the backoffice users console.
 *
 * The users table already refetches on a timer, but a diff of the rows it
 * happens to be showing cannot answer this: the list is filtered, sorted and
 * paginated, so a sign-up that lands on page 4 — or a response to a form owned
 * by somebody the current filter excludes — is invisible. Operators watching
 * the console want to *hear* those events regardless of where the table is
 * parked, so the cursor lives here instead: the client passes back the
 * timestamp it was last told about and gets the events that happened after it.
 *
 * Design notes:
 *
 * - **The first call is a baseline.** Without `since` nothing is returned but
 *   `generated_at`, so opening the page does not replay the last hour as a
 *   burst of notifications.
 * - **The cursor is server time.** The client echoes `generated_at` back as
 *   the next `since`, which keeps the window continuous even when the
 *   operator's clock is wrong.
 * - **Bounded work, bounded payload.** One indexed range query per event type,
 *   each capped; the counts stay truthful past the cap so a spike still reads
 *   as a spike.
 * - **A stale cursor cannot replay history.** `since` is clamped to
 *   MAX_LOOKBACK_MINUTES, so a laptop that slept overnight resumes with the
 *   recent window instead of a thousand toasts.
 */
class ActivityPulseController extends Controller
{
    /** Events returned per type. Beyond this the counts still tell the truth. */
    public const TYPE_LIMIT = 15;

    /** How far back a client-supplied cursor may reach. */
    public const MAX_LOOKBACK_MINUTES = 60;

    public function __construct()
    {
        // Admin-only, matching the rest of the backoffice surface.
        $this->middleware(['auth:api', 'admin']);
    }

    public function index(Request $request): JsonResponse
    {
        $request->validate([
            'since' => 'nullable|date',
        ]);

        $now = Carbon::now();
        $since = $this->resolveSince($request->input('since'), $now);

        if ($since === null) {
            // Baseline call: hand back the cursor and nothing else.
            return response()->json([
                'generated_at' => $now->toIso8601String(),
                'since' => null,
                'events' => [],
                'counts' => $this->emptyCounts(),
            ]);
        }

        $events = array_merge(
            $this->registrations($since, $now),
            $this->verifications($since, $now),
            $this->forms($since, $now),
            $this->submissions($since, $now),
        );

        // Oldest first: the client plays them in the order they happened.
        usort($events, fn ($a, $b) => strcmp($a['at'], $b['at']));

        return response()->json([
            'generated_at' => $now->toIso8601String(),
            'since' => $since->toIso8601String(),
            'events' => $events,
            'counts' => $this->counts($since, $now),
        ]);
    }

    /**
     * The window start, or null when this is a baseline call.
     */
    private function resolveSince(?string $raw, Carbon $now): ?Carbon
    {
        if ($raw === null || trim($raw) === '') {
            return null;
        }

        $since = Carbon::parse($raw);
        $floor = $now->copy()->subMinutes(self::MAX_LOOKBACK_MINUTES);

        if ($since->lt($floor)) {
            $since = $floor;
        }

        // A cursor from the future (clock skew) would silently swallow every
        // event until the client's clock caught up.
        return $since->gt($now) ? $now->copy() : $since;
    }

    /**
     * @return array<int, array<string, mixed>>
     */
    private function registrations(Carbon $since, Carbon $now): array
    {
        return User::query()
            ->whereBetween('created_at', [$since, $now])
            ->orderBy('created_at')
            ->limit(self::TYPE_LIMIT)
            ->get(['id', 'name', 'email', 'created_at'])
            ->map(fn (User $user) => [
                'type' => 'user_registered',
                'key' => 'user_registered:' . $user->id,
                'at' => $user->created_at->toIso8601String(),
                'user_id' => $user->id,
                'label' => $this->personLabel($user),
            ])
            ->all();
    }

    /**
     * @return array<int, array<string, mixed>>
     */
    private function verifications(Carbon $since, Carbon $now): array
    {
        return User::query()
            ->whereNotNull('email_verified_at')
            ->whereBetween('email_verified_at', [$since, $now])
            // A brand new account that verifies within the same window is a
            // sign-up, not a separate "confirmed their email" moment; firing
            // both would double-notify a single person.
            ->where('created_at', '<', $since)
            ->orderBy('email_verified_at')
            ->limit(self::TYPE_LIMIT)
            ->get(['id', 'name', 'email', 'email_verified_at'])
            ->map(fn (User $user) => [
                'type' => 'email_verified',
                'key' => 'email_verified:' . $user->id,
                'at' => $user->email_verified_at->toIso8601String(),
                'user_id' => $user->id,
                'label' => $this->personLabel($user),
            ])
            ->all();
    }

    /**
     * @return array<int, array<string, mixed>>
     */
    private function forms(Carbon $since, Carbon $now): array
    {
        return Form::query()
            ->whereBetween('forms.created_at', [$since, $now])
            ->with('creator:id,name,email')
            ->orderBy('forms.created_at')
            ->limit(self::TYPE_LIMIT)
            ->get(['id', 'title', 'slug', 'creator_id', 'created_at'])
            ->map(fn (Form $form) => [
                'type' => 'form_created',
                'key' => 'form_created:' . $form->id,
                'at' => $form->created_at->toIso8601String(),
                'form_id' => $form->id,
                'form_slug' => $form->slug,
                'user_id' => $form->creator_id,
                'label' => $form->title ?: null,
                'actor' => $form->creator ? $this->personLabel($form->creator) : null,
            ])
            ->all();
    }

    /**
     * Completed responses only — a partial row is a respondent still typing,
     * which is not an event anybody wants announced.
     *
     * The owning account rides along in `actor`, as it does for forms: a
     * response announced with only a form title tells an operator that
     * *something* landed but not whose console it landed in, which is the first
     * thing they need in order to act on it.
     *
     * @return array<int, array<string, mixed>>
     */
    private function submissions(Carbon $since, Carbon $now): array
    {
        return FormSubmission::query()
            ->where('status', FormSubmission::STATUS_COMPLETED)
            ->whereBetween('form_submissions.created_at', [$since, $now])
            ->with(['form:id,title,slug,creator_id', 'form.creator:id,name,email'])
            ->orderBy('form_submissions.created_at')
            ->limit(self::TYPE_LIMIT)
            ->get(['id', 'form_id', 'created_at'])
            ->map(fn (FormSubmission $submission) => [
                'type' => 'submission_received',
                'key' => 'submission_received:' . $submission->id,
                'at' => $submission->created_at->toIso8601String(),
                'submission_id' => $submission->id,
                'form_id' => $submission->form_id,
                'form_slug' => $submission->form?->slug,
                'user_id' => $submission->form?->creator_id,
                'label' => $submission->form?->title ?: null,
                'actor' => $submission->form?->creator ? $this->personLabel($submission->form->creator) : null,
            ])
            ->all();
    }

    /**
     * Truthful totals for the window, independent of the per-type cap.
     *
     * @return array<string, int>
     */
    private function counts(Carbon $since, Carbon $now): array
    {
        return [
            'user_registered' => User::query()
                ->whereBetween('created_at', [$since, $now])
                ->count(),
            'email_verified' => User::query()
                ->whereNotNull('email_verified_at')
                ->whereBetween('email_verified_at', [$since, $now])
                ->where('created_at', '<', $since)
                ->count(),
            'form_created' => Form::query()
                ->whereBetween('forms.created_at', [$since, $now])
                ->count(),
            'submission_received' => FormSubmission::query()
                ->where('status', FormSubmission::STATUS_COMPLETED)
                ->whereBetween('form_submissions.created_at', [$since, $now])
                ->count(),
        ];
    }

    /**
     * @return array<string, int>
     */
    private function emptyCounts(): array
    {
        return [
            'user_registered' => 0,
            'email_verified' => 0,
            'form_created' => 0,
            'submission_received' => 0,
        ];
    }

    private function personLabel(User $user): string
    {
        $name = trim((string) $user->name);

        return $name !== '' ? $name : (string) $user->email;
    }
}
