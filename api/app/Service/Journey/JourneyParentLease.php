<?php

namespace App\Service\Journey;

use App\Models\Forms\Form;
use App\Models\Journey\JourneyContext;
use App\Models\User;
use App\Models\Workspace;
use App\Service\Auth\UserAuthorizationLock;
use Closure;
use Illuminate\Database\Eloquent\ModelNotFoundException;
use Illuminate\Support\Facades\DB;

final readonly class JourneyParentLease
{
    public function __construct(
        private UserAuthorizationLock $actors,
        private JourneyFormProof $proofs,
        private JourneyActor $eligibility,
    ) {
    }

    public function forActor(?User $user, Closure $callback): mixed
    {
        return DB::transaction(function () use ($user, $callback) {
            $current = $user ? $this->actor($user->id) : null;
            $this->eligibility->assertAllowed($current);

            return $callback($current);
        });
    }

    public function withContext(
        string $token,
        ?User $user,
        array $formProofs,
        array $visitIds,
        Closure $callback,
    ): mixed {
        abort_if(count($formProofs) > 50 || count($visitIds) > 50, 422);
        $hash = hash('sha256', $token);
        $outerLevel = DB::transactionLevel();
        for ($attempt = 0; $attempt < 3; $attempt++) {
            $result = DB::transaction(function () use ($hash, $user, $formProofs, $visitIds, $callback): ?array {
                $roots = $this->roots($hash, $user, $formProofs, $visitIds);
                $current = null;
                foreach ($roots['users'] as $id) {
                    $locked = $this->actor($id);
                    if ($user && $id === $user->id) {
                        $current = $locked;
                    }
                }
                $this->eligibility->assertAllowed($current);
                $workspaces = Workspace::whereIn('id', $roots['workspaces'])->orderBy('id')->sharedLock()->get(['id']);
                if ($this->roots($hash, $user, $formProofs, $visitIds) !== $roots) {
                    return null;
                }
                abort_unless($workspaces->count() === count($roots['workspaces']), 422);
                $forms = Form::withTrashed()->whereIn('id', $roots['form_ids'])->orderBy('id')
                    ->sharedLock()->get(['id', 'workspace_id', 'deleted_at']);
                $context = JourneyContext::where('token_hash', $hash)->lockForUpdate()->first();
                $this->assertOpen($context);
                if ($this->roots($hash, $user, $formProofs, $visitIds) !== $roots) {
                    return null;
                }
                abort_unless($forms->count() === count($roots['form_ids'])
                    && $forms->every(fn (Form $form) => !$form->trashed()), 422);

                return ['value' => $callback($context, $current)];
            }, 3);
            if ($result !== null) {
                return $result['value'];
            }
            // Replan only after releasing every old root, before running a collection callback.
            if ($outerLevel > 0) {
                break;
            }
        }
        abort(409);
    }

    private function roots(string $hash, ?User $user, array $formProofs, array $visitIds): array
    {
        $context = JourneyContext::where('token_hash', $hash)->first();
        $this->assertOpen($context);
        $users = array_values(array_unique(array_filter([$user?->id, $context->user_id])));
        sort($users, SORT_NUMERIC);
        $conflict = $context->user_id && $user && (int) $context->user_id !== $user->id;
        $visits = $conflict ? [] : $context->visits()->whereIn('id', $visitIds)->orderBy('id')
            ->get(['id', 'form_id'])->mapWithKeys(fn ($visit) => [$visit->id => $visit->form_id])->all();
        $formIds = $conflict ? [] : array_values(array_unique([
            ...array_map(fn (string $proof) => $this->proofs->targetId($proof), $formProofs),
            ...array_values(array_filter($visits)),
        ]));
        sort($formIds, SORT_NUMERIC);
        $forms = Form::withTrashed()->whereIn('id', $formIds)->orderBy('id')
            ->get(['id', 'workspace_id'])->mapWithKeys(fn (Form $form) => [$form->id => $form->workspace_id])->all();
        $workspaces = array_values(array_unique(array_values($forms)));
        sort($workspaces, SORT_NUMERIC);

        return [
            'context' => $context->id, 'users' => $users, 'context_user' => $context->user_id,
            'workspaces' => $workspaces, 'form_ids' => $formIds, 'forms' => $forms, 'visits' => $visits,
        ];
    }

    private function actor(int $id): User
    {
        try {
            return $this->actors->acquire($id);
        } catch (ModelNotFoundException) {
            abort(409);
        }
    }

    private function assertOpen(?JourneyContext $context): void
    {
        abort_unless($context && !$context->closed_at && $context->expires_at->isFuture(), 409);
    }
}
