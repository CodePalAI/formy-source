<?php

namespace App\Http\Controllers\Auth;

use App\Http\Controllers\Controller;
use Illuminate\Http\Request;

class SsoController extends Controller
{
    public function redirect(string $slug)
    {
        return $this->disabledResponse();
    }

    public function callback(Request $request, string $slug)
    {
        return $this->disabledResponse();
    }

    public function getOptionsForEmail(Request $request)
    {
        $request->validate([
            'email' => ['required', 'email'],
        ]);

        return response()->json([
            'action' => 'fallback',
        ]);
    }

    private function disabledResponse()
    {
        return response()->json([
            'error' => 'sso_disabled',
            'message' => trans('messages.sso.disabled'),
        ], 404);
    }
}
