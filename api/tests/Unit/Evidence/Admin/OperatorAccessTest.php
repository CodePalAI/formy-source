<?php

declare(strict_types=1);

use App\Services\Evidence\Admin\OperatorAccess;

it('I-18 limits emergency operators to the documented abilities', function () {
    $access = new OperatorAccess();

    foreach (['status', 'pause', 'notices.post', 'incident.view', 'incident.mark_sent', 'security-keys', 'security-keys.options', 'security-keys.store', 'security-keys.delete', 'step-up'] as $ability) {
        expect($access->can('emergency', $ability))->toBeTrue();
    }

    foreach (['resume', 'retry', 'changes', 'changes.store', 'changes.approve', 'changes.execute', 'changes.cancel', 'holds', 'holds.place', 'notices', 'notices.clear', 'requests', 'audit'] as $ability) {
        expect($access->can('emergency', $ability))->toBeFalse();
    }

    expect($access->can('admin', 'resume'))->toBeTrue()
        ->and($access->can('unknown', 'status'))->toBeFalse();
});
