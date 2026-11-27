<?php

namespace App\Service\Mcp\Runtime;

use App\Service\Mcp\Schemas\ContractViolation;
use App\Service\Mcp\Schemas\ErrorCode;
use App\Service\Mcp\Schemas\Scalars;
use App\Service\Mcp\Schemas\SchemaValidator;
use App\Service\Mcp\Schemas\ValueSchema;
use App\Service\Mcp\Schemas\ViolationCode;
use Closure;
use DateTimeImmutable;
use InvalidArgumentException;
use LogicException;
use stdClass;

final readonly class McpApprovalContinuation
{
    private string $prefix;

    public function __construct(
        string $frontendUrl,
        string $browserOrigin,
        private Closure $unixClock,
    ) {
        $parts = parse_url($frontendUrl);
        if (! is_array($parts) || strlen($frontendUrl) > 2048
            || ! filter_var($frontendUrl, FILTER_VALIDATE_URL)
            || ($parts['scheme'] ?? null) !== 'https'
            || empty($parts['host'])
            || isset($parts['user']) || isset($parts['pass'])
            || isset($parts['query']) || isset($parts['fragment'])
            || preg_match('/[\x00-\x20\x7f\\\\%]/', $frontendUrl)
            || str_contains($parts['path'] ?? '', '//')
            || preg_match('~(?:^|/)\.{1,2}(?:/|$)~', $parts['path'] ?? '')) {
            throw new InvalidArgumentException('Approval continuations require a configured HTTPS frontend.');
        }
        $origin = 'https://'.$parts['host'].(isset($parts['port']) ? ':'.$parts['port'] : '');
        if (! hash_equals($browserOrigin, $origin)) {
            throw new InvalidArgumentException('Approval continuations must use the authenticated browser origin.');
        }
        $this->prefix = rtrim($frontendUrl, '/').'/settings/mcp/approvals/';
    }

    public function schema(): ValueSchema
    {
        return ValueSchema::object([
            'approval_id' => Scalars::uuid(),
            'expires_at' => Scalars::timestamp(),
            'url' => ValueSchema::text(4096, 1),
        ]);
    }

    /** Validates the core-issued link; it neither creates a challenge nor proves approval. */
    public function validate(mixed $value): stdClass
    {
        $approval = (new SchemaValidator())->validate($this->schema(), $value, ErrorCode::InvalidOutput);
        $prefix = $this->prefix.$approval->approval_id.'#handoff=';
        if (! str_starts_with($approval->url, $prefix)
            || ! preg_match('/\A[0-9a-f]{64}\z/', substr($approval->url, strlen($prefix)))) {
            throw ContractViolation::at(ErrorCode::InvalidOutput, '$.data.approval.url', ViolationCode::Inconsistent);
        }
        $now = ($this->unixClock)();
        if (! is_int($now) || $now < 0) {
            throw new LogicException('The approval clock must return a nonnegative Unix timestamp.');
        }
        if ((new DateTimeImmutable($approval->expires_at))->getTimestamp() <= $now) {
            throw ContractViolation::at(ErrorCode::ApprovalExpired, '$.data.approval.expires_at', ViolationCode::Inconsistent);
        }

        return $approval;
    }
}
