<?php

use App\Models\Forms\Form;
use App\Models\Forms\FormSubmission;
use App\Models\Forms\SigningReminderPublication;
use App\Models\Messaging\MessagingDelivery;
use App\Models\User;
use App\Service\Forms\FormDefinitionOperations;
use App\Service\Forms\FormRevision;
use App\Service\Forms\Submissions\SigningFlowOperations;
use App\Service\Forms\Submissions\SubmissionRevision;
use App\Service\Plans\EntitlementException;
use App\Service\Plans\EntitlementProfile;
use App\Service\Plans\EntitlementReadSet;
use App\Service\Plans\NativeEntitlementRoots;
use App\Service\Plans\PlanPolicy;
use App\Services\Messaging\PhoneNumber;
use App\Services\Messaging\RecipientConsent;
use App\Services\Signing\SigningReminderAttempt;
use App\Services\Signing\SigningReminderPublisher;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Facades\Http;
use Tests\Helpers\NativeSigningReminder;
use Tests\Helpers\NativeSigningReminderProbe;

require __DIR__.'/../../vendor/autoload.php';

$input = json_decode(trim(fgets(STDIN)), true, 32, JSON_THROW_ON_ERROR);
$app = NativeSigningReminder::boot($input['config'] ?? []);
$payload = $input['payload'];
$action = $input['action'];
if (isset($payload['test_now'])) {
    \Illuminate\Support\Carbon::setTestNow($payload['test_now']);
    CarbonImmutable::setTestNow($payload['test_now']);
}
$actor = User::findOrFail($payload['actor_id']);
$form = Form::findOrFail($payload['form_id']);
$row = $form->submissions()->findOrFail($payload['row_id']);
$fixture = [
    'actor' => $actor, 'form' => $form, 'workspace' => $form->workspace, 'row' => $row,
    'participant' => $row->participants()->find($payload['participant_id'] ?? null),
];
$probe = new NativeSigningReminderProbe($fixture);
$providerCalls = 0;
Http::fake(static function ($request) use (&$providerCalls, $action, $fixture) {
    \App\Service\Forms\Submissions\Files\SubmissionFileStripes::assertEntry();
    $providerCalls++;
    if ($action === 'provider_crash') {
        echo json_encode([
            'result' => ['controlled_edge_reached' => true],
            'observed' => ['provider_calls' => $providerCalls],
        ], JSON_THROW_ON_ERROR)."\n";
        exit(0);
    }
    return match (true) {
        str_contains($request->url(), 'micropay.co.il') => Http::response([
            'status' => 1, 'message' => 'OK',
            'data' => ['taskId' => (string) MessagingDelivery::where('workspace_id', $fixture['workspace']->id)->sole()->id],
        ], 200),
        str_contains($request->url(), 'graph.facebook.com') => Http::response([
            'messages' => [['id' => 'wamid.native_reminder_'.str_replace('-', '', $request->data()['biz_opaque_callback_data'])]],
        ], 200),
        str_contains($request->url(), 'greenapi.com') => Http::response(['idMessage' => 'BAE5F4886F6F2D05'], 200),
        default => Http::response(['sid' => 'SM'.str_repeat('1', 32)], 201),
    };
});
$hold = static function (): void {
    fwrite(STDERR, "STAGE:holding\n");
    echo "HELD\n";
    flush();
    if (trim(fgets(STDIN)) !== 'CONTINUE') {
        throw new RuntimeException('Missing owned reminder barrier release.');
    }
};
if ($action === 'prepare_crash') {
    Event::listen('eloquent.created: '.SigningReminderPublication::class, static function (): void {
        DB::afterCommit(static function (): never {
            \App\Service\Forms\Submissions\Files\SubmissionFileStripes::assertEntry();
            echo json_encode(['result' => ['committed' => true]], JSON_THROW_ON_ERROR)."\n";
            exit(0);
        });
    });
}
if ($action === 'remind_hold') {
    Event::listen('eloquent.updated: '.FormSubmission::class, static function (FormSubmission $saved) use ($row, $hold): void {
        if ($saved->id === $row->id) {
            $hold();
        }
    });
}
if (in_array($action, ['publish_hold', 'admit_hold'], true)) {
    Event::listen('eloquent.updated: '.SigningReminderPublication::class, static function (SigningReminderPublication $publication) use ($payload, $hold): void {
        if ($publication->uuid === $payload['publication_uuid']
            && $publication->wasChanged('state') && $publication->state === SigningReminderPublication::ATTEMPT_STARTED) {
            $hold();
        }
    });
}
if ($action === 'settle_hold') {
    Event::listen('eloquent.updated: '.SigningReminderPublication::class, static function (SigningReminderPublication $publication) use ($payload, $hold): void {
        if ($publication->uuid === $payload['publication_uuid']
            && $publication->wasChanged('state') && $publication->state === SigningReminderPublication::REFUSED) {
            $hold();
        }
    });
}
echo 'READY:'.DB::selectOne('SELECT pg_backend_pid() AS pid')->pid."\n";
flush();
if (trim(fgets(STDIN)) !== 'GO') {
    throw new RuntimeException('Missing owned reminder worker start.');
}
try {
    $result = match ($action) {
        'remind_http' => NativeSigningReminder::closedHttp(NativeSigningReminder::http($fixture, [
            'expected_form_revision' => $payload['form_revision'],
            'expected_submission_revision' => $payload['row_revision'],
        ])),
        'prepare_crash', 'remind', 'remind_hold' => app(SigningFlowOperations::class)->remind(
            $actor,
            $form,
            $row->id,
            $payload['form_revision'],
            $payload['row_revision'],
        ),
        'row_edit', 'row_edit_hold' => app(FormDefinitionOperations::class)->locked(
            $actor,
            $form,
            $payload['form_revision'],
            static function (Form $lockedForm) use ($actor, $row, $payload, $action, $hold): array {
                $locked = $lockedForm->submissions()->whereKey($row->id)->lockForUpdate()->firstOrFail();
                $locked->setRelation('form', $lockedForm);
                Gate::forUser($actor)->authorize('update', $locked);
                SubmissionRevision::check($locked, $payload['row_revision']);
                $locked->data = [...$locked->data, 'answer' => 'Competing native reminder row writer'];
                $locked->save();
                if ($action === 'row_edit_hold') {
                    $hold();
                }

                return ['data' => SubmissionRevision::ownerMetadata($lockedForm, $locked)];
            },
        ),
        'quota_write', 'quota_write_hold' => app(NativeEntitlementRoots::class)->run(
            new EntitlementReadSet(EntitlementProfile::SubmissionQuota, [$form->workspace_id], [$form->id => $form->workspace_id]),
            [$actor->id],
            static function ($scope) use ($actor, $form, $row, $payload, $action, $hold): array {
                $workspace = $scope->workspace($form->workspace_id);
                $form = Form::whereKey($form->id)->where('workspace_id', $workspace->id)->firstOrFail();
                $form->setRelation('workspace', $workspace);
                Gate::forUser($actor)->authorize('update', $form);
                FormRevision::check($form, $payload['form_revision']);
                $before = PlanPolicy::signedSubmissionsUsed($workspace);
                $locked = $form->submissions()->whereKey($row->id)->lockForUpdate()->firstOrFail();
                $locked->setRelation('form', $form);
                Gate::forUser($actor)->authorize('update', $locked);
                SubmissionRevision::check($locked, $payload['row_revision']);
                $locked->is_signed = true;
                $locked->save();
                if ($action === 'quota_write_hold') {
                    $hold();
                }
                PlanPolicy::assertSignedUsageAfterWrite($workspace, $before);

                return ['data' => SubmissionRevision::ownerMetadata($form, $locked)];
            },
        ),
        'role_loss_hold' => DB::transaction(static function () use ($actor, $form, $hold): array {
            // Controlled generation-zero pivot drift, not a membership-service qualification.
            $form->workspace->users()->updateExistingPivot($actor->id, ['role' => 'readonly']);
            $hold();
            return ['changed' => true];
        }),
        'publish', 'publish_hold', 'provider_crash', 'settle_hold' => get_object_vars(app(SigningReminderPublisher::class)->publish($payload['publication_uuid'])),
        'admit_hold' => (static function () use ($payload): array {
            fwrite(STDERR, "STAGE:claim\n");
            $publication = NativeSigningReminder::claim(SigningReminderPublication::where('uuid', $payload['publication_uuid'])->firstOrFail());
            fwrite(STDERR, "STAGE:prepare\n");
            $attempt = SigningReminderAttempt::prepare($publication, $publication->claim_token);
            fwrite(STDERR, "STAGE:admit\n");
            $admitted = $attempt->admit();
            fwrite(STDERR, $admitted ? "STAGE:admitted\n" : "STAGE:refused\n");
            return ['admitted' => $admitted];
        })(),
        'consent_revoke', 'consent_revoke_hold', 'consent_optout', 'consent_optout_hold', 'consent_restore', 'consent_restore_hold' =>
            DB::transaction(static function () use ($fixture, $action, $hold): array {
                $phone = PhoneNumber::parse($fixture['participant']->phone);
                $channel = $fixture['participant']->delivery_channel;
                $consent = app(RecipientConsent::class);
                if (str_contains($action, 'revoke')) {
                    $consent->revoke($fixture['workspace']->id, $phone, $channel);
                } elseif (str_contains($action, 'optout')) {
                    $consent->recordOptOutHash(RecipientConsent::fingerprint($phone), $channel, CarbonImmutable::now());
                } else {
                    $consent->grant($fixture['workspace']->id, $phone, $channel, 'Native reminder qualification', restore: true);
                }
                if (str_ends_with($action, '_hold')) {
                    $hold();
                }
                return ['changed' => true];
            }),
        'queue_worker', 'queue_worker_drain' => [
            'exit' => Artisan::call('queue:work', [
                'connection' => 'database', '--queue' => config('queue.connections.database.queue'),
                '--once' => $action === 'queue_worker', '--stop-when-empty' => true,
                '--max-jobs' => SigningReminderPublisher::MAX_MAINTENANCE_BATCH,
                '--sleep' => 0, '--tries' => 1, '--timeout' => 120,
            ]),
        ],
        default => throw new RuntimeException('Unknown native reminder qualification action.'),
    };
    $output = ['result' => $result];
} catch (Throwable $exception) {
    $output = [
        'exception' => $exception::class,
        'failure' => $exception instanceof EntitlementException ? $exception->failure->value : null,
        'status' => method_exists($exception, 'getStatusCode') ? $exception->getStatusCode() : null,
    ];
}
$output['observed'] = [
    'model_count' => count($probe->models),
    'effect_count' => count($probe->effects),
    'effects' => $probe->effects,
    'provider_calls' => $providerCalls,
    'mail_calls' => count(NativeSigningReminder::$mailCalls),
    'publications' => SigningReminderPublication::where('submission_id', $row->id)->orderBy('id')->get()
        ->map(static fn ($publication) => [
            'state' => $publication->state,
            'channel' => $publication->channel,
            'reason' => $publication->outcome['reason'] ?? null,
        ])->all(),
    'exit' => $probe->boundary(),
];
$probe->enabled = false;
echo json_encode($output, JSON_THROW_ON_ERROR)."\n";
DB::disconnect();
$app->flush();
