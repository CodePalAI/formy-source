<?php

namespace App\Service\Mcp\Schemas;

use stdClass;

final class JobReceiptRules
{
    /** Apply after the closed job shape has been validated. */
    public static function assertConsistent(stdClass $data, int $version, string $path = '$.data'): void
    {
        if ($data->operation_version !== $version
            || $data->completed + $data->failed + $data->accepted + $data->uncertain > $data->total
            || ($data->state === 'succeeded' && ($data->completed !== $data->total || $data->failed !== 0 || $data->accepted !== 0 || $data->uncertain !== 0))
            || ($data->state === 'partially_succeeded' && ($data->completed === 0 || $data->completed >= $data->total
                || ($data->failed === 0 && ! $data->cancel_requested) || $data->accepted !== 0 || $data->uncertain !== 0))
            || (in_array($data->state, ['awaiting_approval', 'queued', 'denied', 'stale'], true)
                && ($data->completed !== 0 || $data->failed !== 0 || $data->accepted !== 0 || $data->uncertain !== 0 || $data->artifact_ids !== []))) {
            throw ContractViolation::at(ErrorCode::InvalidOutput, $path, ViolationCode::Inconsistent);
        }

        $items = [];
        $counts = ['completed' => 0, 'failed' => 0, 'accepted' => 0, 'uncertain' => 0];
        foreach ($data->outcomes as $outcome) {
            if (isset($items[$outcome->item_id])) {
                throw ContractViolation::at(ErrorCode::InvalidOutput, $path.'.outcomes', ViolationCode::Duplicate);
            }
            $items[$outcome->item_id] = true;
            if ($outcome->item_id > $data->total
                || (in_array($outcome->state, ['queued', 'running', 'accepted', 'delivered', 'succeeded'], true) && $outcome->code !== null)
                || ($outcome->state === 'failed' && $outcome->code === null)
                || ($outcome->state === 'uncertain' && $outcome->code !== 'unknown_effect')) {
                throw ContractViolation::at(ErrorCode::InvalidOutput, $path.'.outcomes', ViolationCode::Inconsistent);
            }
            $counter = match ($outcome->state) {
                'delivered', 'succeeded' => 'completed',
                'failed', 'accepted', 'uncertain' => $outcome->state,
                default => null,
            };
            if ($counter !== null) {
                $counts[$counter]++;
            }
        }
        foreach ($counts as $key => $count) {
            if ($count > $data->{$key}) {
                throw ContractViolation::at(ErrorCode::InvalidOutput, $path.'.outcomes', ViolationCode::Inconsistent);
            }
        }
    }
}
