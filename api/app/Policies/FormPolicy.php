<?php

namespace App\Policies;

use App\Models\Forms\Form;
use App\Models\User;
use App\Models\Workspace;
use Illuminate\Auth\Access\HandlesAuthorization;

class FormPolicy
{
    use HandlesAuthorization;

    /**
     * Determine whether the user can view any models.
     *
     * @return mixed
     */
    public function viewAny(User $user)
    {
        // Check if authenticated via Sanctum token
        if ($token = $user->currentAccessToken()) {
            return $token->can('forms-read');
        }

        return true;
    }

    /**
     * Determine whether the user can view the model.
     *
     * @return mixed
     */
    public function view(User $user, Form $form)
    {
        // Check if authenticated via Sanctum token
        if ($token = $user->currentAccessToken()) {
            $canAccess = $token->can('forms-read') || $token->can('manage-integrations');
            if (! $canAccess) {
                // Valid token, wrong scope: same-tenant-or-not is irrelevant,
                // this is a 403 either way.
                return false;
            }

            return $this->requireOwnedForm($user, $form);
        }

        // Fallback to JWT / session logic
        return $user->ownsForm($form);
    }

    /**
     * Determine whether the user can create models.
     *
     * Active-form quota enforcement intentionally lives in the controllers
     * (`FormController::store`, `MvpDashboardFormController::setVisibility`,
     * `FormController::duplicate`, `FormController::updateWorkspace`, and
     * `TrashedFormsController::restore`) rather than here, because the quota
     * only applies to `visibility = public` forms — drafts are always
     * allowed. Letting the policy block all creates by total count would
     * prevent Free users from authoring drafts while at the active cap,
     * which is the exact UX problem this flow exists to fix.
     *
     * @return mixed
     */
    public function create(User $user, Workspace $workspace)
    {
        // `isReadonlyUser()` is false for a non-member, so membership is
        // checked here too rather than left to every caller.
        $canWrite = $user->ownsWorkspace($workspace) && !$workspace->isReadonlyUser($user);

        // If using Sanctum token, ensure the token has write ability
        if ($token = $user->currentAccessToken()) {
            return $token->can('forms-write') && $canWrite;
        }

        return $canWrite;
    }

    /**
     * Determine whether the user can access the form as a writable workspace member.
     */
    private function canAccessWritableForm(User $user, Form $form): bool
    {
        return $user->ownsForm($form) && !$form->workspace->isReadonlyUser($user);
    }

    /**
     * Sanctum-only counterpart to `canAccessWritableForm()`, called only
     * after the token's ability has already been confirmed by the caller.
     * Splits what a single boolean used to conflate:
     *   - the form belongs to a workspace outside the token's tenant => 404
     *     (concealment — a bearer token must not learn the form even exists);
     *   - the form is in-tenant but the token's user is a `readonly` member
     *     => 403 (a real, same-tenant permission shortfall).
     * JWT/browser sessions never call this — they keep using
     * `canAccessWritableForm()` directly, unchanged.
     */
    private function requireOwnedWritableForm(User $user, Form $form): bool
    {
        if (! $user->ownsForm($form)) {
            abort(404);
        }

        return !$form->workspace->isReadonlyUser($user);
    }

    /**
     * Sanctum-only counterpart to a bare `ownsForm()` check (used by `view()`,
     * which has no `readonly`-member concept). Same 404-vs-403 split as
     * `requireOwnedWritableForm()` above, minus the role check.
     */
    private function requireOwnedForm(User $user, Form $form): bool
    {
        if (! $user->ownsForm($form)) {
            abort(404);
        }

        return true;
    }

    /**
     * Determine whether the user can perform write operations on the model.
     */
    private function canPerformWriteOperation(User $user, Form $form): bool
    {
        // If using Sanctum token, ensure the token has write ability
        if ($token = $user->currentAccessToken()) {
            if (! $token->can('forms-write')) {
                return false;
            }

            return $this->requireOwnedWritableForm($user, $form);
        }

        return $this->canAccessWritableForm($user, $form);
    }

    /**
     * Determine whether the user can update the model.
     *
     * @return mixed
     */
    public function update(User $user, Form $form)
    {
        return $this->canPerformWriteOperation($user, $form);
    }

    /**
     * Determine whether the user can delete the model.
     *
     * @return mixed
     */
    public function delete(User $user, Form $form)
    {
        return $this->canPerformWriteOperation($user, $form);
    }

    /**
     * Determine whether the user can restore the model.
     *
     * @return mixed
     */
    public function restore(User $user, Form $form)
    {
        return $this->canPerformWriteOperation($user, $form);
    }

    public function restoreAsModerator(User $user, Form $form): bool
    {
        return (bool) $user->moderator;
    }

    public function cloneAsAdmin(User $user, Form $form): bool
    {
        return (bool) $user->admin;
    }

    /**
     * Determine whether the user can manage integrations on the model.
     * For Sanctum tokens, requires the manage-integrations ability.
     * For other auth methods, allows if user has write permission.
     *
     * @return mixed
     */
    public function manageIntegrations(User $user, Form $form)
    {
        // If using Sanctum token, check ability first (403), then whether
        // the form is even in the token's tenant (404), before falling back
        // to the same writable-membership check JWT/session use.
        if ($token = $user->currentAccessToken()) {
            if (! $token->can('manage-integrations')) {
                return false;
            }

            return $this->requireOwnedWritableForm($user, $form);
        }

        // For non-Sanctum auth (JWT/session), allow if they can write
        return $this->canAccessWritableForm($user, $form);
    }

    /**
     * Determine whether the user can permanently delete the model.
     *
     * @return mixed
     */
    public function forceDelete(User $user, Form $form)
    {
        return $this->canPerformWriteOperation($user, $form);
    }

    /**
     * Determine whether a user can answer/submit to the form.
     * This method checks if the form is open for public submissions.
     *
     * @param  \App\Models\User|null  $user
     * @param  \App\Models\Forms\Form  $form
     * @return bool
     */
    public function answer(?User $user, Form $form)
    {
        return !$form->is_closed
            && !$form->max_number_of_submissions_reached
            && $form->visibility === 'public';
    }
}
