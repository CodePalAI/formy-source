<?php

namespace App\Service\Mcp\Auth;

use Illuminate\Contracts\Auth\Authenticatable;
use Illuminate\Http\Request;
use Laravel\Passport\AccessToken;
use Laravel\Passport\Guards\TokenGuard;
use League\OAuth2\Server\Exception\OAuthServerException;
use Symfony\Bridge\PsrHttpMessage\Factory\PsrHttpFactory;

final class McpGuard extends TokenGuard
{
    private ?McpCredentialContext $credentialContext = null;

    public function user(): ?Authenticatable
    {
        if (! config('mcp.formy.oauth.enabled')
            || preg_match('/^Bearer [A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/iD', (string) $this->request->header('Authorization')) !== 1) {
            return null;
        }
        if ($this->user !== null) {
            return $this->user;
        }
        try {
            $validated = $this->server->validateAuthenticatedRequest((new PsrHttpFactory())->createRequest($this->request));
            $context = app(McpCredentialValidator::class)->validatedRequest($validated);
        } catch (OAuthServerException|McpOAuthException) {
            return null;
        }
        $this->credentialContext = $context;
        $this->request->attributes->set(McpCredentialContext::REQUEST_ATTRIBUTE, $context);

        return $this->user = $context->principal()->withAccessToken(AccessToken::fromPsrRequest($validated));
    }

    public function setRequest(Request $request): static
    {
        $this->user = null;
        $this->client = null;
        $this->credentialContext = null;
        $request->attributes->remove(McpCredentialContext::REQUEST_ATTRIBUTE);

        return parent::setRequest($request);
    }
}
