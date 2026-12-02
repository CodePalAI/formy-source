<?php

use App\Jobs\Fireberry\FireberryWriteBackJob;
use App\Models\Fireberry\FireberryCredential;
use App\Models\Fireberry\FireberryIdentity;
use App\Models\Fireberry\FireberryReturn;
use App\Models\Forms\FillLink;
use App\Models\Partners\PartnerConnection;
use App\Service\Fireberry\FireberryPause;
use App\Service\Fireberry\Returns\FireberryWriteBack;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Str;

/*
|--------------------------------------------------------------------------
| Background write-back writes each return once
|--------------------------------------------------------------------------
|
| The job writes only while it holds the return's claim, the same one a
| component takes to write in the browser, so a component, a second job or a
| retry never writes the same fields, note or document twice to a real card.
|
*/

const CLAIM_ORG = '6faa241f-590b-47d8-bff9-9f61076c8ee2';
const CLAIM_RECORD = '9b48a43f-1597-430e-a61d-f5a5921b376e';

beforeEach(function () {
    config(['fireberry.enabled' => true, 'fireberry.org_allowlist' => [], 'pdf.enabled' => false]);

    $owner = $this->createUser(['email' => 'owner@example.test', 'email_verified_at' => now()]);
    $workspace = $this->createUserWorkspace($owner);
    $this->connection = PartnerConnection::query()->create([
        'partner' => 'fireberry', 'external_org_id' => CLAIM_ORG, 'workspace_id' => $workspace->id, 'owner_user_id' => $owner->id,
        'status' => 'verified', 'verified_at' => now(), 'session_version' => 1, 'test_completions' => 0,
    ]);
    $manager = FireberryIdentity::query()->create([
        'partner_connection_id' => $this->connection->id, 'fireberry_user_id' => 'a6a54dd6-9cfe-4a3e-9135-a9ffc3a662f6',
        'email' => 'owner@example.test', 'role' => 'owner', 'status' => 'active', 'user_id' => $owner->id, 'session_version' => 1,
    ]);
    FireberryCredential::query()->create([
        'partner_connection_id' => $this->connection->id, 'token' => str_repeat('t', 36), 'token_fingerprint' => 'fp',
        'status' => FireberryCredential::STATUS_VALID, 'verified_at' => now(), 'credential_version' => 1,
    ]);
    $form = $this->createForm($owner, $workspace);
    $this->makeReturn = function (array $attributes = []) use ($form, $workspace, $manager): FireberryReturn {
        $link = FillLink::query()->create([
            'form_id' => $form->id, 'workspace_id' => $workspace->id, 'token_hash' => FillLink::hashToken(Str::random(32)),
            'status' => FillLink::STATUS_COMPLETED, 'channel' => 'copy', 'is_test' => false, 'expires_at' => now()->addDays(30),
            'partner_connection_id' => $this->connection->id, 'external_partner' => 'fireberry', 'external_record_id' => CLAIM_RECORD,
            'sent_by_fireberry_identity_id' => $manager->id,
        ]);

        return FireberryReturn::query()->create(array_merge([
            'fill_link_id' => $link->id, 'partner_connection_id' => $this->connection->id, 'object_type' => 1, 'record_id' => CLAIM_RECORD,
            'targets' => [['target' => 'self', 'object_type' => 1, 'record_id' => CLAIM_RECORD, 'fields' => [
                ['fb_field' => 'telephone1', 'fb_type' => 'telephone', 'label' => 'טלפון', 'value' => '0501234567', 'display' => '050-1234567', 'action' => 'pending'],
            ]]],
            'status' => FireberryReturn::STATUS_PENDING, 'file_status' => 'skipped', 'note_status' => 'pending',
        ], $attributes));
    };
});

function claimRun(FireberryReturn $return): FireberryWriteBackJob
{
    $job = (new FireberryWriteBackJob($return->id))->withFakeQueueInteractions();
    $job->handle(app(FireberryWriteBack::class));

    return $job;
}

function claimFakeFireberry(?callable $during = null): void
{
    Http::fake(function (Request $request) use ($during) {
        if ($during !== null) {
            $during($request);
        }

        return match (true) {
            str_contains($request->url(), '/api/v3/query') => Http::response(['success' => true, 'data' => [['accountid' => CLAIM_RECORD, 'telephone1' => null]]]),
            str_contains($request->url(), '/api/record/note') => Http::response(['success' => true, 'data' => ['Record' => ['noteid' => 'note-1']]]),
            default => Http::response(['success' => true, 'data' => []]),
        };
    });
}

it('writes only while it holds the claim, and lets it go when done', function () {
    $return = ($this->makeReturn)();
    $held = [];
    claimFakeFireberry(function () use ($return, &$held) {
        $row = $return->fresh();
        $held[] = $row->claim_token_hash !== null && $row->claimIsLive();
    });

    claimRun($return)->assertNotReleased();

    expect($held)->not->toBeEmpty()
        ->and(array_unique($held))->toBe([true])
        ->and($return->fresh()->status)->toBe(FireberryReturn::STATUS_APPLIED)
        ->and($return->fresh()->note_status)->toBe('created')
        ->and($return->fresh()->claim_token_hash)->toBeNull();

    // A second run finds nothing left to write.
    Http::fake();
    claimRun($return);
    Http::assertNothingSent();
});

it('leaves a return alone while a component or another job holds its claim', function () {
    $return = ($this->makeReturn)(['claim_token_hash' => hash('sha256', 'someone'), 'claim_expires_at' => now()->addSeconds(50)]);
    Http::fake();

    claimRun($return)->assertReleased(90);

    Http::assertNothingSent();
    expect($return->fresh()->claim_token_hash)->toBe(hash('sha256', 'someone'))
        ->and($return->fresh()->note_status)->toBe('pending');
});

it('refuses a component\'s claim while the job writes', function () {
    $return = ($this->makeReturn)();
    $claimed = null;
    claimFakeFireberry(function () use ($return, &$claimed) {
        if ($claimed !== null) {
            return;
        }
        // The panel opens on the card mid-write and tries to claim it.
        $claimed = \Illuminate\Support\Facades\DB::transaction(function () use ($return) {
            $locked = FireberryReturn::query()->lockForUpdate()->find($return->id);

            return $locked->claimIsLive() ? 'refused' : 'taken';
        });
    });

    claimRun($return);

    expect($claimed)->toBe('refused');
});

it('keeps one queued job per return across every wait between attempts', function () {
    $job = new FireberryWriteBackJob(1);

    expect($job->uniqueFor)->toBeGreaterThanOrEqual(900 * $job->tries)
        ->and($job->uniqueFor)->toBeGreaterThanOrEqual(max($job->backoff()) * ($job->tries - 1));
});

it('hands back expired claims on resume, and nothing while the deployment switch is off', function () {
    $pending = ($this->makeReturn)();
    $partly = ($this->makeReturn)(['status' => FireberryReturn::STATUS_PARTIALLY_APPLIED]);
    $abandoned = ($this->makeReturn)(['status' => FireberryReturn::STATUS_CLAIMED, 'claim_token_hash' => 'x', 'claim_expires_at' => now()->subMinute()]);
    $live = ($this->makeReturn)(['status' => FireberryReturn::STATUS_CLAIMED, 'claim_token_hash' => 'y', 'claim_expires_at' => now()->addMinute()]);
    ($this->makeReturn)(['status' => FireberryReturn::STATUS_APPLIED]);
    $admin = $this->createUser();

    Queue::fake();
    config(['fireberry.enabled' => false]);
    expect(FireberryPause::switch(false, $admin, 'switch still off')['redispatched'])->toBe(0);
    Queue::assertNothingPushed();

    config(['fireberry.enabled' => true]);
    expect(FireberryPause::switch(false, $admin, 'back on')['redispatched'])->toBe(3);
    $pushed = collect(Queue::pushed(FireberryWriteBackJob::class))->map(fn (FireberryWriteBackJob $job) => $job->returnId)->sort()->values()->all();
    expect($pushed)->toBe(collect([$pending->id, $partly->id, $abandoned->id])->sort()->values()->all())
        ->and($pushed)->not->toContain($live->id);
});

it('writes no document and no note once it has lost the claim mid-run', function () {
    $return = ($this->makeReturn)(['file_status' => 'pending']);
    $taken = false;
    // The fields take long enough for the job's claim to run out, and the
    // panel, opened on the card meanwhile, claims the return for itself.
    claimFakeFireberry(function (Request $request) use ($return, &$taken) {
        if (! $taken && $request->method() === 'PUT') {
            $taken = true;
            FireberryReturn::query()->whereKey($return->id)->update([
                'claim_token_hash' => hash('sha256', 'the panel'), 'claim_expires_at' => now()->addSeconds(60),
            ]);
        }
    });

    claimRun($return);

    expect($taken)->toBeTrue();
    Http::assertNotSent(fn (Request $request) => str_contains($request->url(), '/api/record/note'));
    $fresh = $return->fresh();
    expect($fresh->note_status)->toBe('pending')
        ->and($fresh->file_status)->toBe('pending')
        // The panel's claim is untouched: it writes the note and the document itself.
        ->and($fresh->claim_token_hash)->toBe(hash('sha256', 'the panel'));
});

it('extends its own claim before the document and the note', function () {
    $return = ($this->makeReturn)();
    $this->travelTo(now()->startOfSecond());
    $started = now();
    $expiry = null;
    claimFakeFireberry(function (Request $request) use ($return, &$expiry) {
        if ($request->method() === 'PUT') {
            // The fields take 200 seconds.
            test()->travel(200)->seconds();
        }
        if (str_contains($request->url(), '/api/record/note')) {
            $expiry = $return->fresh()->claim_expires_at;
        }
    });

    claimRun($return);

    // Taken at the start for 300 seconds, it was extended for another 300 from 200 seconds in.
    expect($expiry)->not->toBeNull()
        ->and($started->diffInSeconds($expiry))->toBeGreaterThanOrEqual(500);
});
