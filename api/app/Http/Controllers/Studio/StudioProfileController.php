<?php

namespace App\Http\Controllers\Studio;

use App\Http\Requests\Studio\UpdateStudioProfileRequest;
use App\Models\User;
use App\Models\Workspace;
use App\Service\Enterprise\EnterpriseContracts;
use App\Service\Studio\StudioAudit;
use App\Service\Studio\StudioProfile;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Gate;

/**
 * The organisation's profile in the studio: the example requests the
 * request bar offers (the workspace's own, else the generic set any form
 * library can ask), the statutory phrases a change of its names keeps and
 * the names counted whenever they occur.
 *
 * Anyone with the studio reads it. Its admins change the lists when an
 * enterprise contract covers the workspace; the emblem stays with Formy's
 * staff (the admin console), since only an emblem the studio ships can be
 * named.
 */
class StudioProfileController extends StudioController
{
    public function examples(Workspace $workspace, StudioProfile $profile): JsonResponse
    {
        $examples = $profile->examples($workspace);

        return response()->json([
            'examples' => array_map(static fn (string $text) => ['text_he' => $text], $examples['examples']),
            'source' => $examples['source'],
        ]);
    }

    public function show(Request $request, Workspace $workspace, StudioProfile $profile, EnterpriseContracts $contracts): JsonResponse
    {
        return response()->json($this->payload($this->user($request), $workspace, $profile, $contracts));
    }

    public function update(UpdateStudioProfileRequest $request, Workspace $workspace, StudioProfile $profile, EnterpriseContracts $contracts): JsonResponse
    {
        $user = $this->user($request);
        abort_unless(self::canEdit($user, $workspace, $contracts), 403, trans('studio.profile.not_editable'));

        $changes = $request->changes();
        $before = $profile->get($workspace);
        // The request holds the profile's own limits, so a validated list always fits.
        $stored = $changes === [] ? $before : $profile->put($workspace, $changes);

        $changed = array_values(array_filter(
            StudioProfile::EDITABLE,
            static fn (string $key) => ($before[$key] ?? null) !== ($stored[$key] ?? null),
        ));
        if ($changed !== []) {
            StudioAudit::record(StudioAudit::PROFILE_UPDATED, $workspace->id, $user, null, ['fields' => $changed]);
        }

        return response()->json($this->payload($user, $workspace, $profile, $contracts));
    }

    /**
     * Its admins, while a contract that includes the studio covers it: the
     * term or its grace, never once only exports are left.
     */
    public static function canEdit(User $user, Workspace $workspace, EnterpriseContracts $contracts): bool
    {
        return Gate::forUser($user)->allows('adminAction', $workspace)
            && $contracts->grantsFeature($workspace, 'document_studio');
    }

    /** @return array<string, mixed> */
    private function payload(User $user, Workspace $workspace, StudioProfile $profile, EnterpriseContracts $contracts): array
    {
        $editor = $profile->forEditor($workspace);
        $logo = $editor['profile']['logo'];
        unset($editor['profile']['logo']);
        // Whether an emblem is set, not which file: the console names it.
        $editor['profile']['has_logo'] = $logo !== null;

        return $editor + ['can_edit' => self::canEdit($user, $workspace, $contracts)];
    }
}
