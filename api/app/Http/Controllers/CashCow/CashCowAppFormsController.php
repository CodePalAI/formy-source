<?php

namespace App\Http\Controllers\CashCow;

use App\Http\Controllers\Controller;
use App\Models\Forms\Form;
use App\Service\CashCow\CashCowFormFields;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * The linked workspace's forms, as the settings page's pickers need them.
 *
 * Titles, addresses and answerable fields only — never responses. Whoever can
 * open the app inside the store can see which forms the workspace has; reading
 * what people answered stays behind a Formy sign-in.
 */
class CashCowAppFormsController extends Controller
{
    use ResolvesLinkedCashCowStore;

    private const LIMIT = 200;

    public function index(Request $request): JsonResponse
    {
        $store = $this->linkedStore($request);
        $search = trim((string) $request->query('q', ''));

        $forms = Form::query()
            ->where('workspace_id', $store->workspace_id)
            ->when($search !== '', fn ($query) => $query->where('title', 'like', '%'.addcslashes($search, '%_\\').'%'))
            ->orderByDesc('updated_at')
            ->limit(self::LIMIT)
            ->get(['id', 'slug', 'title', 'visibility', 'closes_at', 'custom_domain', 'workspace_id', 'updated_at']);

        return response()->json([
            'forms' => $forms->map(fn (Form $form) => [
                'id' => $form->id,
                'slug' => $form->slug,
                'title' => $form->title,
                'visibility' => $form->visibility,
                'is_closed' => (bool) $form->is_closed,
                'updated_at' => $form->updated_at?->toIso8601String(),
                'url' => $form->share_url,
                'edit_url' => front_url('/forms/'.$form->slug.'/edit'),
            ])->values(),
            'create_url' => front_url('/forms/create'),
        ]);
    }

    public function fields(Request $request, int $formId): JsonResponse
    {
        $store = $this->linkedStore($request);

        $found = Form::query()->where('workspace_id', $store->workspace_id)->findOrFail($formId);

        return response()->json([
            'form' => [
                'id' => $found->id,
                'title' => $found->title,
                'revision' => (int) ($found->definition_revision ?? 0),
            ],
            'fields' => CashCowFormFields::answerable($found),
            'has_signature' => CashCowFormFields::collectsSignature($found),
        ]);
    }
}
