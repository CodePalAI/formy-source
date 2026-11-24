<?php

use App\Listeners\Billing\HandleSubscriptionCreated;
use Illuminate\Events\CallQueuedListener;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Str;
use Tests\TestHelpers\McpCommittedDatabase;

uses(McpCommittedDatabase::class);

it('can hide branding on upgrade', function () {
    Queue::fake();
    $user = $this->actingAsUser();
    // Create workspaces and forms
    for ($i = 0; $i < 3; $i++) {
        $workspace = $this->createUserWorkspace($user);
        for ($j = 0; $j < 3; $j++) {
            $this->createForm($user, $workspace);
        }
    }

    // Forms don't have branding removed when created
    $forms = $user->workspaces()->with('forms')->get()->pluck('forms')->flatten();
    $forms->each(function ($form) {
        $this->assertEquals($form->no_branding, false);
    });

    // User subscribes
    $user->subscriptions()->create([
        'type' => 'default',
        'paddle_id' => Str::random(),
        'status' => 'active',
    ]);

    Queue::assertPushed(CallQueuedListener::class, fn ($job) => $job->class === HandleSubscriptionCreated::class);
    expect(DB::transactionLevel())->toBe(0);
    foreach (Queue::pushed(CallQueuedListener::class) as $queued) {
        if ($queued->class === HandleSubscriptionCreated::class) {
            app(HandleSubscriptionCreated::class)->handle($queued->data[0]);
        }
    }

    // Run the real after-commit listener, not a placeholder for its effect.
    $forms = $user->workspaces()->with('forms')->get()->pluck('forms')->flatten();
    $forms->each(function ($form) {
        $this->assertEquals($form->no_branding, true);
    });
});
