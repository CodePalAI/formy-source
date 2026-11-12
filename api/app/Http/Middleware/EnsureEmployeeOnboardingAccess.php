<?php

namespace App\Http\Middleware;

use App\Models\User;
use App\Models\Workspace;
use App\Service\Auth\CurrentActor;
use App\Service\Employees\EmployeesAccess;
use Closure;
use Illuminate\Http\Request;

/**
 * The single gate in front of every `/employees/{workspace}` route.
 *
 * A non-member gets 403. A member of a workspace without the
 * `employee_onboarding` feature gets 404, as if the product did not exist;
 * the access route alone answers 200 with `enabled: false` so the client can
 * hide its entry points. With `employees.access:<ability>` the member's
 * product role must also grant that ability (see EmployeesAccess::ABILITIES).
 */
class EnsureEmployeeOnboardingAccess
{
    public function __construct(private EmployeesAccess $access)
    {
    }

    public function handle(Request $request, Closure $next, ?string $ability = null)
    {
        $workspace = $request->route('workspace');

        if (! $workspace instanceof Workspace) {
            abort(404);
        }

        $user = self::user($request);

        if ($user === null) {
            abort(401);
        }

        abort_unless($user->ownsWorkspace($workspace), 403, trans('employees.not_member'));

        if ($request->route()?->getName() !== 'employees.access') {
            abort_unless($this->access->workspaceEnabled($workspace), 404);
        }

        if ($ability !== null) {
            abort_unless($this->access->can($user, $workspace, $ability), 403, trans('employees.forbidden'));
        }

        return $next($request);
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
