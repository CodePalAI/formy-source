<?php

namespace App\Http\Middleware;

use App\Models\User;
use App\Models\Workspace;
use App\Service\Auth\CurrentActor;
use App\Service\Enterprise\EnterpriseAlerts;
use App\Service\Enterprise\EnterpriseContracts;
use App\Service\Studio\StudioAccess;
use Closure;
use Illuminate\Http\Exceptions\HttpResponseException;
use Illuminate\Http\Request;

/**
 * The single gate in front of every `/studio/{workspace}` route.
 *
 * Four questions, in order: is the caller a member of this workspace, may
 * this workspace use the studio (listed in `studio_workspace_access`, or the
 * caller is Formy staff), is Studio open to customers (its power switch is
 * not `off`; staff pass), and — for anything that writes — is the member
 * allowed to write. The client asks the same {@see StudioAccess} through
 * `GET /studio/{workspace}/access`, so the menu entry and the API cannot
 * disagree.
 */
class EnsureDocumentStudioAccess
{
    /** The error code of a request refused because Studio's power switch is `off`. */
    public const PAUSED = 'studio_paused';

    public function __construct(private StudioAccess $access)
    {
    }

    public function handle(Request $request, Closure $next)
    {
        $workspace = $request->route('workspace');

        if (! $workspace instanceof Workspace) {
            abort(404);
        }

        $user = self::user($request);

        if ($user === null) {
            abort(401);
        }

        abort_unless($user->ownsWorkspace($workspace), 403, trans('studio.not_member'));
        abort_unless($this->access->userCanUse($user, $workspace), 403, trans('studio.not_available'));
        if ($this->access->pausedFor($user)) {
            throw new HttpResponseException(response()->json([
                'message' => trans('studio.paused'),
                'code' => self::PAUSED,
            ], 403));
        }

        // Asking for an engine to be woken changes nothing in the library.
        $writes = ! $request->isMethodSafe() && ! self::waking($request);
        abort_if($writes && $workspace->isReadonlyUser($user), 403, trans('studio.read_only'));
        if ($writes && ! self::exporting($request) && $this->access->readOnlyAfterTerm($user, $workspace)) {
            $until = app(EnterpriseContracts::class)->contractForWorkspace($workspace)?->exportEndsAt();
            abort(403, trans('enterprise.studio.read_only', [
                'date' => $until === null ? '' : EnterpriseAlerts::lastDay($until),
            ]));
        }

        return $next($request);
    }

    private static function waking(Request $request): bool
    {
        return $request->route()?->getName() === 'studio.wake';
    }

    /** What stays open after a contract's term: taking the library away, whole or as a list. */
    private static function exporting(Request $request): bool
    {
        return in_array($request->route()?->getName(), ['studio.exports.store', 'studio.exports.list'], true);
    }

    public static function user(Request $request): ?User
    {
        $actor = app(CurrentActor::class)->user();

        if ($actor instanceof User) {
            return $actor;
        }

        $user = $request->user();

        return $user instanceof User ? $user : null;
    }
}
