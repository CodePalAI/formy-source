<?php

namespace App\Http\Controllers;

use App\Http\Resources\UserResource;
use App\Models\Forms\Form;
use App\Models\User;
use App\Service\Audit\AuditLogger;
use App\Service\Auth\CurrentActor;
use App\Service\Plans\PlanPolicy;
use App\Service\Plans\PlanTrialService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;

/**
 * The owner's answer to the signature-form trial offer: start it, or "not now".
 * Plus closing the one-time "your trial ended" notice.
 *
 * The trial is the signed-in user's own: they start it for their account, and
 * it covers the workspaces they administer. Nobody starts one for somebody
 * else, which is what an opt-in means.
 */
class PlanTrialController extends Controller
{
    /** Where the offer was answered, for the audit entry and analytics. */
    public const SURFACES = [
        'share_page',
        'sidebar',
        'quota_banner',
        'landing',
        'signer_blocked_email',
        'quota_warning_email',
        'quota_exhausted_email',
        'storage_blocked_email',
        'storage_warning_email',
        'storage_exhausted_email',
        // The upgrade dialog any plan wall opens, and the question cap's own
        // dialog when a draft is too long to publish on Free.
        'plan_gate',
        'field_cap',
        // The AI composer, before it builds: Free's question cap and its
        // missing uploads, said up front with the trial beside them.
        PlanTrialService::SURFACE_AI_CREATE,
    ];

    public function start(Request $request, PlanTrialService $trials): JsonResponse
    {
        $data = $request->validate([
            'surface' => ['nullable', 'string', Rule::in(self::SURFACES)],
            'form_id' => ['nullable', 'integer'],
        ]);
        $user = $this->actor($request);

        if ($user->isOnPlanTrial()) {
            return $this->alreadyStarted($request, $user);
        }

        $offer = $trials->startByOffer($user, $this->administeredForm($user, $data['form_id'] ?? null), $data['surface'] ?? null);

        if ($offer === null) {
            // A second tab, or a double click, that lost the race under the
            // user lock: the trial is on, which is what they asked for.
            $fresh = User::query()->find($user->id);
            $fresh?->flushCache();
            if ($fresh?->isOnPlanTrial()) {
                return $this->alreadyStarted($request, $fresh);
            }

            return response()->json([
                'message' => trans('messages.plan_trial.unavailable'),
                'user' => $this->userPayload($request, $user),
            ], 422);
        }

        return response()->json([
            'started' => true,
            'message' => trans('messages.plan_trial.started', [
                'plan' => PlanPolicy::tierLabel($offer->tier()),
                'date' => $offer->access_ends_at?->copy()->setTimezone(config('email.send_window.timezone', 'Asia/Jerusalem'))->isoFormat('LL'),
            ]),
            'user' => $this->userPayload($request, $user),
        ], 201);
    }

    /**
     * "Not now." Recorded so the share page stops asking; the trial itself
     * stays available, and the sidebar keeps a quiet way back to it.
     */
    public function dismissOffer(Request $request): JsonResponse
    {
        $data = $request->validate([
            'surface' => ['nullable', 'string', Rule::in(self::SURFACES)],
        ]);
        $user = $this->actor($request);

        $this->writeMeta($user, ['offer_dismissed_at' => Carbon::now()->toIso8601String()]);
        $user->forget('plan_trial_offer');

        AuditLogger::record('plan.trial_offer_dismissed', [
            'actor' => $user,
            'target' => $user,
            'summary' => 'The owner set the signature-form trial offer aside.',
            'meta' => array_filter(['surface' => $data['surface'] ?? null]),
        ]);

        return response()->json(['user' => $this->userPayload($request, $user)]);
    }

    /** Close the "your trial ended" notice for good. */
    public function dismissEnded(Request $request): JsonResponse
    {
        $user = $this->actor($request);
        $ended = $user->plan_trial_ended;

        if ($ended !== null) {
            $this->writeMeta($user, ['ended_notice_dismissed_offer_id' => (int) $ended['offer_id']]);
            $user->forget('plan_trial_ended');
        }

        return response()->json(['user' => $this->userPayload($request, $user)]);
    }

    private function actor(Request $request): User
    {
        $user = app(CurrentActor::class)->user() ?? $request->user();
        abort_unless($user instanceof User, 401);

        return $user;
    }

    /** The form the offer was answered from, if this user administers it. */
    private function administeredForm(User $user, mixed $formId): ?Form
    {
        if (! $formId) {
            return null;
        }

        $form = Form::query()->find((int) $formId);
        if (! $form || ! $user->workspaces()->wherePivot('role', 'admin')->whereKey($form->workspace_id)->exists()) {
            return null;
        }

        return $form;
    }

    private function alreadyStarted(Request $request, User $user): JsonResponse
    {
        $grant = $user->active_plan_grant;

        return response()->json([
            'started' => false,
            'message' => trans('messages.plan_trial.already_started', [
                'plan' => PlanPolicy::tierLabel((string) ($grant['tier'] ?? PlanTrialService::tier())),
            ]),
            'user' => $this->userPayload($request, $user),
        ]);
    }

    /**
     * Merged under the row lock: `meta` also carries the blocking history,
     * and a read-modify-write without the lock could drop an entry.
     *
     * @param  array<string, mixed>  $values
     */
    private function writeMeta(User $user, array $values): void
    {
        DB::transaction(function () use ($user, $values): void {
            $locked = User::query()->whereKey($user->id)->lockForUpdate()->first();
            if (! $locked) {
                return;
            }
            $meta = (array) ($locked->meta ?? []);
            $meta['plan_trial'] = array_merge((array) ($meta['plan_trial'] ?? []), $values);
            $locked->meta = $meta;
            $locked->save();
            $user->setRawAttributes($locked->getAttributes(), true);
        });
    }

    /** The same snapshot `GET /user` returns, so the app can swap it in. */
    private function userPayload(Request $request, User $user): array
    {
        $fresh = User::query()
            ->whereKey($user->getKey())
            ->with([
                'licenses' => fn ($query) => $query->active(),
                'workspaces' => fn ($query) => $query->withPivot('role'),
            ])
            ->first();

        return (new UserResource($fresh ?? $user))->toArray($request);
    }
}
