<?php

namespace App\Http\Middleware;

use App\Service\Auth\CurrentActor;
use App\Service\Auth\CurrentActorProvider;
use Closure;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Auth;

class ResolveActor
{
    public function __construct(private CurrentActorProvider $actorProvider)
    {
    }

    /**
     * Resolve and bind current actor for route scopes that opt into actor mode.
     */
    public function handle(Request $request, Closure $next)
    {
        $actor = $this->actorProvider->resolve($request);

        if ($this->isLocalModeMisconfigured($actor)) {
            Log::warning('Local actor mode is enabled but no actor context could be resolved.', [
                'route' => $request->route()?->getName(),
                'path' => $request->path(),
                'provider' => config('formy.actor_provider'),
                'configured_email' => config('formy.local_actor.email'),
            ]);

            return response()->json([
                'message' => trans('messages.workspace.local_actor_unresolved'),
                'hint' => trans('messages.workspace.local_actor_hint'),
            ], 503);
        }

        app()->instance(CurrentActor::class, $actor);

        if ($actor->hasUser()) {
            Auth::shouldUse(config('auth.defaults.guard', 'api'));
            Auth::setUser($actor->user());
            $request->setUserResolver(fn () => $actor->user());
        }

        return $next($request);
    }

    private function isLocalModeMisconfigured(CurrentActor $actor): bool
    {
        if (config('formy.actor_provider') !== 'local') {
            return false;
        }

        return !$actor->hasUser() || !$actor->workspace();
    }
}
