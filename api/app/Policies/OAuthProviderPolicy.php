<?php

namespace App\Policies;

use App\Integrations\OAuth\OAuthProviderService;
use App\Models\Integration\FormIntegration;
use App\Models\OAuthProvider;
use App\Models\User;
use Illuminate\Auth\Access\HandlesAuthorization;

class OAuthProviderPolicy
{
    use HandlesAuthorization;

    /**
     * Determine whether the user can view any models.
     *
     * @return mixed
     */
    public function viewAny(User $user)
    {
        return true;
    }

    /**
     * Determine whether the user can view the model.
     *
     * @return mixed
     */
    public function view(User $user, OAuthProvider $provider)
    {
        return $provider->user()->is($user);
    }

    /**
     * Determine whether the user can create models.
     *
     * @return mixed
     */
    public function create(User $user)
    {
        return true;
    }

    /**
     * Determine whether the user can update the model.
     *
     * @return mixed
     */
    public function update(User $user, OAuthProvider $provider)
    {
        return $provider->user()->is($user);
    }

    /**
     * Determine whether the user can delete the model.
     *
     * @return mixed
     */
    public function delete(User $user, OAuthProvider $provider)
    {
        // Ownership first. The refusals below say where the connection is in
        // use, which only its owner may learn; checked after them, a stranger
        // probing provider ids got that 400 instead of a plain 403.
        if (!$provider->user()->is($user)) {
            return false;
        }

        $integrations = FormIntegration::where('oauth_id', $provider->id)->get();
        if ($integrations->count() > 0) {
            return $this->denyWithStatus(400, trans('messages.policy.oauth_in_use_by_integration'));
        }

        if ($provider->provider->value === OAuthProviderService::Stripe->value) {
            $formsUsingStripe = $user->forms()
                ->get()
                ->filter(function ($form) use ($provider) {
                    return collect($form->properties)
                        ->some(fn ($prop) => ($prop['stripe_account_id'] ?? null) === $provider->id);
                })
                ->isNotEmpty();
            if ($formsUsingStripe) {
                return $this->denyWithStatus(400, trans('messages.policy.oauth_stripe_in_use_by_payment'));
            }
        }

        // Check if this is the user's primary OAuth provider and they don't have a password
        if (
            isset($user->meta['signup_provider']) &&
            isset($user->meta['signup_provider_user_id']) &&
            str_starts_with($user->meta['signup_provider'], $provider->provider->value) &&
            $user->meta['signup_provider_user_id'] === $provider->provider_user_id &&
            is_null($user->password)
        ) {
            return $this->denyWithStatus(400, trans('messages.policy.oauth_primary_signin_remove_forbidden'));
        }

        return true;
    }

    /**
     * Determine whether the user can restore the model.
     *
     * @return mixed
     */
    public function restore(User $user, OAuthProvider $provider)
    {
        return $provider->user()->is($user);
    }

    /**
     * Determine whether the user can permanently delete the model.
     *
     * @return mixed
     */
    public function forceDelete(User $user, OAuthProvider $provider)
    {
        return $provider->user()->is($user);
    }
}
