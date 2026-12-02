<?php

namespace App\Service\Mcp\Artifacts;

enum ArtifactFailure: string
{
    case Expired = 'expired';
    case Revoked = 'revoked';
    case SourceErased = 'source_erased';
    case SourceChanged = 'source_changed';
    case StorageFailure = 'storage_failure';
    case OriginUnavailable = 'origin_unavailable';
    case ExecutionIncomplete = 'execution_incomplete';
}
