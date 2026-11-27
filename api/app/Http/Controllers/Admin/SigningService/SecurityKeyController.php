<?php

declare(strict_types=1);

namespace App\Http\Controllers\Admin\SigningService;

use App\Models\AdminSecurityKey;
use App\Models\Evidence\EvidenceStepUp;
use App\Services\Evidence\SecurityKeys\SecurityKeyService;
use App\Services\Evidence\StepUp\StepUpService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

final class SecurityKeyController extends SigningServiceController
{
    public function index(Request $request): JsonResponse
    {
        $this->authorizeEvidence($request, 'security-keys');

        return response()->json(AdminSecurityKey::query()->where('user_id', $request->user()->id)->whereNull('revoked_at')->latest()->get()->map(fn (AdminSecurityKey $key): array => [
            'id' => $key->id,
            'name' => $key->name,
            'created_at' => optional($key->created_at)->toJSON(),
            'last_used_at' => optional($key->last_used_at)->toJSON(),
        ])->values());
    }

    public function options(Request $request, SecurityKeyService $keys): JsonResponse
    {
        $this->authorizeEvidence($request, 'security-keys.options');
        $data = $request->validate(['password' => ['required', 'string'], 'step_up_id' => ['nullable', 'string']]);
        $this->audit->record($request, 'security_key.options');

        return response()->json($keys->options($request, $data['password'], $data['step_up_id'] ?? null));
    }

    public function store(Request $request, SecurityKeyService $keys): JsonResponse
    {
        $this->authorizeEvidence($request, 'security-keys.store');
        $data = $request->validate(['challenge_id' => ['required', 'string'], 'name' => ['required', 'string', 'max:80'], 'credential' => ['required', 'array']]);
        $key = $keys->store($request, $data['challenge_id'], $data['name'], $data['credential']);
        $this->audit->record($request, 'security_key.store', ['key_id' => $key->id], targetId: $key->id);

        return response()->json(['id' => $key->id, 'name' => $key->name, 'created_at' => $key->created_at->toJSON(), 'last_used_at' => null], 201);
    }

    public function destroy(Request $request, string $id, SecurityKeyService $keys, StepUpService $stepUp): JsonResponse
    {
        $this->authorizeEvidence($request, 'security-keys.delete');
        $key = AdminSecurityKey::query()->findOrFail($id);
        $stepUp->consume($request, EvidenceStepUp::PURPOSE_SECURITY_KEY_DELETE, ['id' => $id, 'step_up_id' => $request->input('step_up_id')]);
        $keys->destroy($request, $key);
        $this->audit->record($request, 'security_key.destroy', ['key_id' => $id], targetId: $id);

        return response()->json(null, 204);
    }
}
