<?php

namespace App\Http\Controllers\Mcp;

use App\Http\Middleware\Mcp\AuthenticateMcpBrowser;
use App\Http\Requests\Mcp\McpConsentDecisionRequest;
use App\Service\Mcp\Auth\McpAuthorizationService;
use Illuminate\Http\Request;

final class McpConsentController extends McpControlController
{
    public function bind(Request $request, string $consentRequest, McpAuthorizationService $authorization)
    {
        $input = $request->validate(['handoff' => 'required|string|size:64']);

        return response()->json($authorization->bind(
            $request->user(),
            $consentRequest,
            $input['handoff'],
            $request->attributes->get(AuthenticateMcpBrowser::TOKEN_HASH)
        ));
    }

    public function decide(McpConsentDecisionRequest $request, string $consentRequest, McpAuthorizationService $authorization)
    {
        return response()->json($authorization->decide(
            $request->user(),
            $consentRequest,
            $request->attributes->get(AuthenticateMcpBrowser::TOKEN_HASH),
            $request->validated()
        ));
    }
}
