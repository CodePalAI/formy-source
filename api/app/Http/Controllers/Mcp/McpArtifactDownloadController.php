<?php

namespace App\Http\Controllers\Mcp;

use App\Service\Mcp\Artifacts\McpArtifactAccess;
use App\Service\Mcp\Auth\McpCredentialContext;
use App\Service\Mcp\Auth\McpOAuthException;
use App\Service\Mcp\Http\McpArtifactHttpException;
use App\Service\Mcp\Operations\OperationException;
use App\Service\Mcp\Operations\OperationFailure;
use App\Service\Mcp\Schemas\ContractViolation;
use App\Service\Mcp\Schemas\ErrorCode;
use Illuminate\Contracts\Container\Container;
use Illuminate\Http\Request;
use League\Flysystem\UnableToReadFile;
use LogicException;
use Symfony\Component\HttpFoundation\Response;

final readonly class McpArtifactDownloadController
{
    private const CONCEALED = [
        OperationFailure::NotFound,
        OperationFailure::Forbidden,
        OperationFailure::Revoked,
        OperationFailure::Expired,
        OperationFailure::Cancelled,
        OperationFailure::StaleProposal,
        OperationFailure::InvalidState,
        OperationFailure::ResultExpired,
        OperationFailure::PayloadUnavailable,
    ];

    public function __construct(private Container $container)
    {
    }

    public function __invoke(Request $request, string $artifact): Response
    {
        $context = McpCredentialContext::fromRequest($request);
        if (! $this->container->bound(McpArtifactAccess::class)) {
            throw new McpArtifactHttpException(503);
        }
        $access = $this->container->make(McpArtifactAccess::class);
        if (! $access instanceof McpArtifactAccess) {
            throw new LogicException('Artifact retrieval requires the actual composed access service.');
        }

        try {
            return $access->download($context, $artifact)->response();
        } catch (OperationException $exception) {
            if (! in_array($exception->failure, self::CONCEALED, true)) {
                throw $exception;
            }

            throw new McpArtifactHttpException(404);
        } catch (McpOAuthException $exception) {
            if ($exception->status !== 403 || ! in_array($exception->error, ['access_denied', 'insufficient_scope'], true)) {
                throw $exception;
            }

            throw new McpArtifactHttpException(404);
        } catch (ContractViolation $exception) {
            if ($exception->errorCode !== ErrorCode::Forbidden) {
                throw $exception;
            }

            throw new McpArtifactHttpException(404);
        } catch (UnableToReadFile $exception) {
            report($exception);

            throw new McpArtifactHttpException(404);
        }
    }
}
