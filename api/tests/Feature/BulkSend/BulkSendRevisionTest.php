<?php

use App\Exceptions\FormRevisionException;
use App\Models\BulkSend;
use App\Services\BulkSend\BulkSendService;
use Illuminate\Auth\Access\AuthorizationException;
use Illuminate\Support\Facades\Mail;

beforeEach(function () {
    config(['feature-flags.enabled' => true, 'formy.pricing_enabled' => true]);
    Mail::fake();
    $this->batchActor = $this->actingAsEnterpriseUser();
    $this->batchWorkspace = $this->createUserWorkspace($this->batchActor);
    $this->batchForm = $this->createForm($this->batchActor, $this->batchWorkspace, [
        'visibility' => 'public',
        'properties' => [['id' => 'answer', 'name' => 'Answer', 'type' => 'text']],
    ]);
});

it('requires the exact reviewed form before preparing a native batch', function () {
    $url = "/open/workspaces/{$this->batchWorkspace->id}/bulk-sends";
    $body = [
        'form_id' => $this->batchForm->id, 'mode' => BulkSend::MODE_FILL,
        'recipients' => [['email' => 'recipient@example.test']], 'send_now' => false,
    ];
    $this->postJson($url, $body)->assertStatus(428);
    $base = $this->batchForm->definition_revision;
    $this->batchForm->update(['title' => 'Changed definition']);
    $this->postJson($url, $body + ['expected_form_revision' => $base])->assertStatus(412);
    expect(BulkSend::count())->toBe(0);
    Mail::assertNothingOutgoing();
});

it('keeps the admitted form version immutable and refuses changed definitions on send', function () {
    $base = $this->batchForm->definition_revision;
    $bulk = BulkSendService::make()->prepare(
        $this->batchForm,
        [['email' => 'recipient@example.test']],
        'Reviewed batch',
        $this->batchActor,
        $base,
        BulkSend::MODE_FILL,
    );
    expect($bulk->form_revision)->toBe($base);
    $bulk->form_revision = $base + 1;
    expect(fn () => $bulk->save())->toThrow(LogicException::class);
    $bulk->refresh();
    $this->batchForm->update(['title' => 'Changed after preparation']);
    expect(fn () => BulkSendService::make()->dispatch($this->batchActor, $bulk))
        ->toThrow(FormRevisionException::class);
    expect($bulk->fresh()->status)->toBe(BulkSend::STATUS_DRAFT)
        ->and($bulk->fresh()->form_revision)->toBe($base)
        ->and($this->batchForm->submissions()->count())->toBe(0);
    Mail::assertNothingOutgoing();
});

it('does not adopt a current form revision for a legacy batch or scheduled release', function () {
    $bulk = BulkSend::create([
        'workspace_id' => $this->batchWorkspace->id, 'form_id' => $this->batchForm->id,
        'created_by' => $this->batchActor->id, 'mode' => BulkSend::MODE_FILL,
        'status' => BulkSend::STATUS_SCHEDULED, 'scheduled_at' => now()->subMinute(),
    ]);
    expect(fn () => BulkSendService::make()->dispatch($this->batchActor, $bulk))
        ->toThrow(FormRevisionException::class);
    $this->artisan('formy:release-scheduled-bulk-sends')->assertSuccessful();
    expect($bulk->fresh()->form_revision)->toBeNull()
        ->and($bulk->fresh()->status)->toBe(BulkSend::STATUS_FAILED)
        ->and($this->batchForm->submissions()->count())->toBe(0);
    Mail::assertNothingOutgoing();
});

it('rechecks a real creator membership rather than treating the prepared model as authority', function () {
    $bulk = BulkSendService::make()->prepare(
        $this->batchForm,
        [['email' => 'recipient@example.test']],
        'Reviewed batch',
        $this->batchActor,
        $this->batchForm->definition_revision,
        BulkSend::MODE_FILL,
    );
    $this->batchWorkspace->users()->updateExistingPivot($this->batchActor->id, ['role' => 'readonly']);
    expect(fn () => BulkSendService::make()->dispatch($this->batchActor, $bulk))
        ->toThrow(AuthorizationException::class);
    expect($bulk->fresh()->status)->toBe(BulkSend::STATUS_DRAFT);
    Mail::assertNothingOutgoing();
});
