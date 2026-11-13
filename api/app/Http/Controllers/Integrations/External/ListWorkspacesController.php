<?php

namespace App\Http\Controllers\Integrations\External;

use App\Http\Resources\External\WorkspaceResource;
use App\Models\Workspace;
use Illuminate\Foundation\Auth\Access\AuthorizesRequests;
use Illuminate\Support\Facades\Auth;

class ListWorkspacesController
{
    use AuthorizesRequests;

    public function __invoke()
    {
        $this->authorize('viewAny', Workspace::class);

        return WorkspaceResource::collection(
            Auth::user()->workspaces()->get()
        );
    }
}
