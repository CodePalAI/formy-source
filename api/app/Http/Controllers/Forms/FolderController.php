<?php

namespace App\Http\Controllers\Forms;

use App\Http\Controllers\Controller;
use App\Http\Resources\FolderResource;
use App\Models\Folder;
use App\Models\Workspace;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * Dashboard form folders — workspace-scoped CRUD.
 *
 * Folders are a lightweight organising layer over the dashboard list. Every
 * action authorises against `ownsWorkspace` and every nested folder is verified
 * to belong to the route's workspace, so one workspace can never read or mutate
 * another's folders.
 */
class FolderController extends Controller
{
    /**
     * Palette tokens the client knows how to render. Kept server-side too so an
     * arbitrary colour string can't be persisted.
     */
    public const COLORS = ['brand', 'accent', 'amber', 'emerald', 'rose', 'violet', 'slate'];

    public function __construct()
    {
        $this->middleware('auth');
    }

    public function index(Workspace $workspace): JsonResponse
    {
        $this->authorize('ownsWorkspace', $workspace);

        $folders = $workspace->folders()->withCount('forms')->get();

        return FolderResource::collection($folders)->response();
    }

    public function store(Request $request, Workspace $workspace): JsonResponse
    {
        $this->authorize('ownsWorkspace', $workspace);

        $data = $request->validate([
            'name' => ['required', 'string', 'min:1', 'max:80'],
            'color' => ['sometimes', 'nullable', 'string', \Illuminate\Validation\Rule::in(self::COLORS)],
        ]);

        $folder = $workspace->folders()->create([
            'name' => $data['name'],
            'color' => $data['color'] ?? 'brand',
            'position' => (int) $workspace->folders()->max('position') + 1,
        ]);

        $folder->loadCount('forms');

        return (new FolderResource($folder))->response()->setStatusCode(201);
    }

    public function update(Request $request, Workspace $workspace, Folder $folder): JsonResponse
    {
        $this->authorize('ownsWorkspace', $workspace);
        $this->assertFolderBelongsToWorkspace($folder, $workspace);

        $data = $request->validate([
            'name' => ['sometimes', 'required', 'string', 'min:1', 'max:80'],
            'color' => ['sometimes', 'nullable', 'string', \Illuminate\Validation\Rule::in(self::COLORS)],
            'position' => ['sometimes', 'integer', 'min:0'],
        ]);

        $folder->fill(array_filter([
            'name' => $data['name'] ?? null,
            'color' => $data['color'] ?? null,
            'position' => $data['position'] ?? null,
        ], fn ($v) => $v !== null));
        $folder->save();

        $folder->loadCount('forms');

        return (new FolderResource($folder))->response();
    }

    public function destroy(Workspace $workspace, Folder $folder): JsonResponse
    {
        $this->authorize('ownsWorkspace', $workspace);
        $this->assertFolderBelongsToWorkspace($folder, $workspace);

        // Forms in this folder are unfiled (folder_id → null) via the model's
        // `deleting` hook, never deleted.
        $folder->delete();

        return response()->json(['deleted' => true]);
    }

    private function assertFolderBelongsToWorkspace(Folder $folder, Workspace $workspace): void
    {
        abort_if((int) $folder->workspace_id !== (int) $workspace->id, 404);
    }
}
