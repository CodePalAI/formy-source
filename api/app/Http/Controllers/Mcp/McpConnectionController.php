<?php

namespace App\Http\Controllers\Mcp;

use App\Models\Mcp\McpConnection;
use App\Models\Mcp\McpOAuthClient;
use App\Models\Mcp\McpRefreshToken;
use App\Service\Mcp\Auth\McpConsentService;
use App\Service\Mcp\Auth\McpGrantSet;
use App\Service\Mcp\Auth\McpOAuthConfig;
use App\Service\Mcp\Auth\McpOAuthException;
use App\Service\Mcp\Auth\McpPrincipalValidator;
use App\Service\Mcp\Auth\McpRevocationService;
use App\Service\Mcp\Clients\McpClientIdentifiers;
use App\Service\Mcp\Runtime\McpOperationConfiguration;
use App\Service\Plans\EntitlementProfile;
use App\Service\Plans\NativeEntitlementCapabilities;
use Illuminate\Http\Request;
use InvalidArgumentException;

final class McpConnectionController extends McpControlController
{
    public function index(Request $request)
    {
        $input = $request->validate(['page' => 'sometimes|integer|min:1|max:10000']);
        $connections = McpConnection::query()->where('user_id', $request->user()->id)
            ->orderByDesc('created_at')->orderBy('id')->simplePaginate(25, ['*'], 'page', $input['page'] ?? 1);

        return response()->json([
            'connections' => $connections->getCollection()->map($this->summary(...))->all(),
            'has_more' => $connections->hasMorePages(),
            'capabilities' => ['draft_authoring' => $this->draftAuthoringAvailable()],
        ]);
    }

    /**
     * Whether assistants can currently create and edit drafts, so the connection
     * page only promises form creation when the server offers it. Both tool families
     * also need the native entitlement authority (see DraftAuthoringTool::ready()).
     */
    private function draftAuthoringAvailable(): bool
    {
        try {
            $operations = app(McpOperationConfiguration::class);
            // Creating a draft (formy_create_draft) ships in form_lifecycle; editing it in draft_authoring.
            if (array_diff(['draft_authoring', 'form_lifecycle'], $operations->modules()) !== []
                || ! $operations->admissionsEnabled()) {
                return false;
            }
        } catch (InvalidArgumentException) {
            return false;
        }

        return app()->bound(NativeEntitlementCapabilities::class)
            && app(NativeEntitlementCapabilities::class)->supports(EntitlementProfile::FormDefinition);
    }

    public function show(Request $request, string $connection)
    {
        return response()->json($this->summary(
            McpConnection::query()->where('user_id', $request->user()->id)->findOrFail($connection)
        ));
    }

    public function destroy(Request $request, string $connection, McpRevocationService $revocation)
    {
        $model = McpConnection::query()->where('user_id', $request->user()->id)->findOrFail($connection);
        $revocation->connection($model->id);

        return response()->noContent();
    }

    public function reduce(Request $request, string $connection, McpConsentService $consents)
    {
        $input = $request->validate([
            'consent_version' => 'required|integer|min:1',
            'authority' => 'required|array',
        ]);
        $model = $consents->reduce($request->user(), $connection, $input['consent_version'], $input['authority']);

        return response()->json($this->summary($model));
    }

    private function summary(McpConnection $connection): array
    {
        $client = McpOAuthClient::query()->findOrFail($connection->client_id);
        $consent = $connection->consents()->where('version', $connection->consent_version)->firstOrFail();
        $principal = $connection->principals()->where('consent_id', $consent->id)->whereNull('revoked_at')->first();
        $reauthorization = true;
        if ($principal) {
            try {
                app(McpPrincipalValidator::class)->validate($principal->id, $client->id);
                $reauthorization = ! McpRefreshToken::query()
                    ->join('mcp_refresh_families as family', 'family.id', '=', 'mcp_oauth_refresh_tokens.family_id')
                    ->where('family.principal_id', $principal->id)->whereNull('family.revoked_at')
                    ->where('family.expires_at', '>', now())
                    ->where('family.last_used_at', '>', now()->subSeconds(app(McpOAuthConfig::class)->seconds('refresh_idle_seconds')))
                    ->where('mcp_oauth_refresh_tokens.revoked', false)
                    ->where('mcp_oauth_refresh_tokens.expires_at', '>', now())->exists();
            } catch (McpOAuthException) {
                $reauthorization = true;
            }
        }

        return [
            'id' => $connection->id,
            'client' => [
                'id' => $client->id, 'name' => $client->name, 'revoked' => $client->revoked,
                ...app(McpClientIdentifiers::class)->provenance($client),
            ],
            'consent_version' => $consent->version,
            'authority' => McpGrantSet::restore($consent->authority)->selection(),
            'consented_at' => $consent->created_at->toIso8601String(),
            'consent_expires_at' => $consent->expires_at->toIso8601String(),
            'revoked_at' => $connection->revoked_at?->toIso8601String(),
            'last_used_at' => $connection->last_used_at?->toIso8601String(),
            'reauthorization_required' => $reauthorization,
        ];
    }
}
