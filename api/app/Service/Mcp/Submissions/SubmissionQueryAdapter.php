<?php

namespace App\Service\Mcp\Submissions;

use App\Service\Forms\Submissions\ScopedSubmissionReader;
use App\Service\Mcp\Auth\McpCredentialContext;
use App\Service\Mcp\Auth\McpCredentialValidator;
use App\Service\Mcp\Auth\McpOperationAuthorization;
use App\Service\Mcp\Runtime\McpEntitledReadAdapter;
use App\Service\Mcp\Runtime\McpLiveEntitlements;
use App\Service\Mcp\Runtime\McpReadAccess;
use App\Service\Mcp\Runtime\McpReadOperation;
use App\Service\Mcp\Runtime\McpReadResult;
use App\Service\Mcp\Runtime\McpRuntimeFailure;
use App\Service\Mcp\Runtime\McpRuntimeLimits;
use App\Service\Mcp\Schemas\CursorBinding;
use App\Service\Mcp\Schemas\CursorCodec;
use App\Service\Mcp\Schemas\OperationSchemaRegistry;
use App\Service\Mcp\Schemas\SafeContractValidator;
use stdClass;

final class SubmissionQueryAdapter extends SubmissionReadAdapter implements McpEntitledReadAdapter
{
    public function __construct(
        ScopedSubmissionReader $reader,
        SubmissionReadFields $fields,
        McpReadAccess $access,
        OperationSchemaRegistry $schemas,
        SafeContractValidator $contracts,
        McpLiveEntitlements $entitlements,
        private readonly McpCredentialValidator $credentials,
        private readonly McpRuntimeLimits $limits,
        private readonly ?CursorCodec $cursors,
    ) {
        parent::__construct($reader, $fields, $access, $schemas, $contracts, $entitlements);
    }

    public function operation(): McpReadOperation
    {
        return McpReadOperation::Submissions;
    }

    public function ready(): bool
    {
        return $this->cursors !== null && parent::ready();
    }

    public function read(McpCredentialContext $credential, stdClass $arguments, McpOperationAuthorization $authorization): McpReadResult
    {
        if ($this->cursors === null) {
            throw McpRuntimeFailure::unavailable();
        }
        [$form, $definitions, $selection, $input] = $this->prepare($credential, $arguments, $authorization);
        $query = clone $input;
        unset($query->cursor);
        $fresh = $this->credentials->revalidate($credential);
        $fingerprint = $fresh->authorityFingerprint();
        $binding = new CursorBinding(
            $this->operation()->value,
            $this->schemas->operationVersion($this->operation()->value),
            $fingerprint,
            $query,
            $selection,
        );
        $after = $input->cursor === null ? null : $this->cursors->decode($input->cursor, $binding);
        $page = $this->reader->page($form, $selection, $input, $definitions, $after);
        $current = $this->credentials->revalidate($credential);
        if (! hash_equals($fingerprint, $current->authorityFingerprint())) {
            throw McpRuntimeFailure::denied();
        }
        $next = $page->nextPosition === null ? null : $this->cursors->encode($binding, $page->nextPosition, $this->limits->cursorTtlSeconds);

        return new McpReadResult((object) ['items' => $page->items, 'next_cursor' => $next], $selection);
    }
}
