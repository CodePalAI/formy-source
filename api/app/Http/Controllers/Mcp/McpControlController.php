<?php

namespace App\Http\Controllers\Mcp;

use App\Http\Controllers\Controller;
use App\Service\Mcp\Auth\McpOAuthErrors;
use App\Service\Mcp\Auth\McpOAuthException;
use Illuminate\Auth\Access\AuthorizationException;
use Illuminate\Database\Eloquent\ModelNotFoundException;
use Illuminate\Validation\ValidationException;
use League\OAuth2\Server\Exception\OAuthServerException;

abstract class McpControlController extends Controller
{
    public function callAction($method, $parameters)
    {
        try {
            return parent::callAction($method, $parameters);
        } catch (McpOAuthException|OAuthServerException|ValidationException|AuthorizationException|ModelNotFoundException $exception) {
            return McpOAuthErrors::response($exception);
        }
    }
}
