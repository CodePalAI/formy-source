<?php

use App\Service\Mcp\Operations\ProjectedOperationOutcome;

it('deep detaches admission projections from caller and persisted payload objects', function () {
    $receipt = (object) ['state' => 'succeeded', 'operation_version' => 1];
    $approval = (object) ['id' => 'approval', 'links' => (object) ['browser' => '/settings/mcp/approve']];
    $result = (object) ['data' => (object) ['revision' => 9, 'changed_fields' => ['amount']]];
    $outcome = new ProjectedOperationOutcome($receipt, $approval, $result);
    $receipt->state = 'awaiting_approval';
    $approval->links->browser = '/changed';
    $result->data->revision = 100;
    expect($outcome->receipt)->toEqual((object) ['state' => 'succeeded', 'operation_version' => 1])
        ->and($outcome->approval->links->browser)->toBe('/settings/mcp/approve')
        ->and($outcome->result->data->revision)->toBe(9)
        ->and($outcome->result->data->changed_fields)->toBe(['amount'])
        ->and($outcome->result->data)->not->toBe($result->data);
    $outcome->result->data->changed_fields[] = 'detached';
    expect($result->data->changed_fields)->toBe(['amount']);
});

it('preserves explicit absent projections without inferring commitment from receipt state', function () {
    $outcome = new ProjectedOperationOutcome((object) ['state' => 'awaiting_approval'], null, null);
    expect($outcome->approval)->toBeNull()
        ->and($outcome->result)->toBeNull()
        ->and(fn () => $outcome->result = (object) [])->toThrow(Error::class);
});
