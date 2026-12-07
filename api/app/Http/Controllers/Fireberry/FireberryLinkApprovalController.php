<?php

namespace App\Http\Controllers\Fireberry;

use App\Http\Controllers\Controller;
use App\Models\Fireberry\FireberryConnectAttempt;
use App\Models\User;
use App\Models\Workspace;
use App\Service\Fireberry\Connect\FireberryConnectException;
use App\Service\Fireberry\Connect\FireberryConnectService;
use App\Service\Fireberry\FireberryAvailability;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * The first-party popup on formy.co.il where a signed-in Formy user approves
 * "this Fireberry user → this workspace". The page shows who is asking
 * before anything happens; approval needs a workspace the user administers.
 */
class FireberryLinkApprovalController extends Controller
{
    public function __construct(private readonly FireberryConnectService $service)
    {
    }

    public function show(Request $request, string $state): JsonResponse
    {
        $attempt = $this->service->findByState($state);

        if ($attempt === null) {
            return response()->json(['message' => trans('fireberry.errors.attempt_not_found'), 'code' => 'fireberry.attempt_not_found'], 404);
        }

        if (($closed = $this->closed($attempt)) !== null) {
            return $closed;
        }

        /** @var ?User $user */
        $user = auth('api')->user();

        return response()->json([
            'status' => $attempt->effectiveStatus(),
            'expires_at' => $attempt->expires_at?->toIso8601String(),
            'opener_origin' => $attempt->opener_origin,
            'fireberry' => [
                'user_name' => $attempt->full_name,
                'email' => $attempt->email,
                'org_id' => $attempt->fireberry_org_id,
            ],
            'workspaces' => $user === null ? [] : $user->workspaces()
                ->wherePivot('role', User::ROLE_ADMIN)
                ->orderByDesc('workspaces.id')
                ->get(['workspaces.id', 'workspaces.name', 'workspaces.icon'])
                ->map(fn (Workspace $w) => ['id' => (int) $w->id, 'name' => (string) $w->name, 'icon' => $w->icon])
                ->values(),
        ])->header('Cache-Control', 'no-store');
    }

    public function approve(Request $request, string $state): JsonResponse
    {
        $data = $request->validate(['workspace_id' => ['required', 'integer']]);
        $attempt = $this->service->findByState($state);
        if ($attempt !== null && ($closed = $this->closed($attempt)) !== null) {
            return $closed;
        }
        /** @var User $user */
        $user = $request->user();
        $workspace = Workspace::query()->find($data['workspace_id']);

        if ($workspace === null || ! $workspace->isAdminUser($user)) {
            return response()->json(['message' => trans('fireberry.errors.not_workspace_admin'), 'code' => 'fireberry.not_workspace_admin'], 403);
        }

        try {
            $approved = $this->service->approvePopup($state, $user, $workspace);
        } catch (FireberryConnectException $exception) {
            return response()->json(['message' => $exception->message(), 'code' => 'fireberry.' . $exception->reason], $exception->status);
        }

        // The page posts the code to the component window that opened it,
        // and only to that origin; nothing else can finish the connection.
        return response()->json([
            'status' => FireberryConnectAttempt::STATUS_APPROVED,
            'opener_origin' => $approved['attempt']->opener_origin,
            'exchange_code' => $approved['exchange_code'],
        ])->header('Cache-Control', 'no-store');
    }

    /** Off, paused or not open to this organization: nothing to show or approve. */
    private function closed(FireberryConnectAttempt $attempt): ?JsonResponse
    {
        if (FireberryAvailability::availableForOrg($attempt->fireberry_org_id)) {
            return null;
        }

        $reason = FireberryAvailability::enabled() ? 'org_not_allowed' : 'unavailable';

        return response()->json([
            'message' => trans('fireberry.errors.' . $reason),
            'code' => 'fireberry.' . $reason,
        ], $reason === 'unavailable' ? 503 : 403);
    }
}
