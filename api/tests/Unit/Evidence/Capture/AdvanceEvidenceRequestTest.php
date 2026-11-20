<?php

use App\Jobs\Evidence\AdvanceEvidenceRequest;
use Illuminate\Contracts\Queue\ShouldBeUniqueUntilProcessing;

uses(Tests\TestCase::class);

it('uses a unique lock only until processing so retry dispatches are not dropped', function (): void {
    $job = new AdvanceEvidenceRequest('01995b46-f4ca-73b0-bfd7-2a1fb0c80f82');

    expect($job)->toBeInstanceOf(ShouldBeUniqueUntilProcessing::class)
        ->and($job->uniqueId())->toBe('01995b46-f4ca-73b0-bfd7-2a1fb0c80f82')
        ->and($job->uniqueFor)->toBe(600);
});
