<?php

namespace App\Service\Auth;

use Illuminate\Http\Exceptions\HttpResponseException;

final class NativeOAuthLoginException extends HttpResponseException
{
    public function __construct(public readonly string $reason = 'oauth_login_changed')
    {
        parent::__construct(response()->json([
            'message' => __('messages.oauth.authentication_changed'),
            'error' => $reason,
        ], 409));
    }
}
