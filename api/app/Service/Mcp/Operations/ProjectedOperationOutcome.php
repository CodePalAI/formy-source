<?php

namespace App\Service\Mcp\Operations;

use App\Service\Mcp\Schemas\ContractLimits;
use App\Service\Mcp\Schemas\JsonValue;
use stdClass;

/** Projection only; core must establish whether an operation has committed. */
final readonly class ProjectedOperationOutcome
{
    public stdClass $receipt;
    public ?stdClass $approval;
    public ?stdClass $result;

    public function __construct(stdClass $receipt, ?stdClass $approval, ?stdClass $result)
    {
        $encoded = JsonValue::canonical(
            (object) ['receipt' => $receipt, 'approval' => $approval, 'result' => $result],
            new ContractLimits(bytes: 131072, stringBytes: 16384),
        );
        $copy = json_decode($encoded, false, 64, JSON_THROW_ON_ERROR);
        $this->receipt = $copy->receipt;
        $this->approval = $copy->approval;
        $this->result = $copy->result;
    }
}
