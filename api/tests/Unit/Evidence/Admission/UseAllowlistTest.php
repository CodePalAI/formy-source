<?php

use App\Services\Evidence\Admission\UseAllowlist;

uses(Tests\TestCase::class);

it('I-20 classifies allowlist groups and capacities in order', function (): void {
    $allowlist = new UseAllowlist();

    expect($allowlist->groupOf('business_agreement'))->toBe('allowed')
        ->and($allowlist->groupOf('will'))->toBe('blocked')
        ->and($allowlist->groupOf('unknown-purpose'))->toBe('unlisted')
        ->and($allowlist->isBlocked('will'))->toBeTrue()
        ->and($allowlist->capacityOptions('business_agreement'))->toBe(['self', 'organization_representative'])
        ->and($allowlist->capacityOptions('health_intake'))->toBe(['self', 'organization_representative', 'parent_or_guardian'])
        ->and($allowlist->capacityOptions('general'))->toBe(['self']);
});
