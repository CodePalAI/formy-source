<?php

namespace App\Http\Controllers\Auth;

use App\Http\Controllers\Controller;
use Illuminate\Http\Request;

class OidcLinkController extends Controller
{
    public function link(Request $request)
    {
        $request->validate([
            'link_token' => ['required', 'string'],
        ]);

        return response()->json([
            'error' => 'sso_disabled',
            'message' => trans('messages.sso.disabled'),
        ], 404);
    }
}
