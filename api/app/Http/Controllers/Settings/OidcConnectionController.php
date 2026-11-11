<?php

namespace App\Http\Controllers\Settings;

use App\Http\Controllers\Controller;
use App\Models\Workspace;
use Illuminate\Http\Request;

class OidcConnectionController extends Controller
{
    public function index(Workspace $workspace)
    {
        return $this->disabledResponse();
    }

    public function store(Request $request, Workspace $workspace)
    {
        return $this->disabledResponse();
    }

    public function show(Workspace $workspace, string $connection)
    {
        return $this->disabledResponse();
    }

    public function update(Request $request, Workspace $workspace, string $connection)
    {
        return $this->disabledResponse();
    }

    public function destroy(Workspace $workspace, string $connection)
    {
        return $this->disabledResponse();
    }

    private function disabledResponse()
    {
        return response()->json([
            'error' => 'sso_disabled',
            'message' => trans('messages.sso.disabled'),
        ], 404);
    }
}
