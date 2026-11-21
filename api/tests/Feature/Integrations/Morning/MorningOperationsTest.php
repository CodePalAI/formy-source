<?php

use App\Models\Forms\FormSubmission;
use App\Models\Integration\FormIntegration;
use App\Models\Morning\MorningConnection;
use App\Models\Morning\MorningDocumentIssuance;
use App\Notifications\Morning\MorningConnectionInvalidNotification;
use App\Notifications\Morning\MorningUncertainIssuanceNotification;
use App\Service\Morning\MorningIssuanceAlerter;
use App\Service\Morning\MorningTelemetry;
use Illuminate\Database\Events\TransactionCommitted;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Facades\Notification;

/**
 * What an operator sees, and what wakes them up.
 *
 * The rest of this integration is built so a duplicate tax document is close to
 * impossible. "Close to" is carried entirely by a human noticing an uncertain
 * outcome, which makes the alert below load-bearing rather than decorative.
 */
beforeEach(function () {
    config(['morning.enabled' => true]);
    cache()->flush();
});

/**
 * A workspace with a verified connection and an active Morning integration.
 *
 * Deliberately local to this file rather than shared with the issuance tests:
 * nothing here goes near the provider, so the fixture stays small enough to
 * read in one screen.
 */
function morningOpsFixture(): array
{
    $user = test()->actingAsTierUser('enterprise');
    $workspace = test()->createUserWorkspace($user);
    $form = test()->createForm($user, $workspace);
    $connection = MorningConnection::factory()->verified()->create(['workspace_id' => $workspace->id]);

    $integration = FormIntegration::create([
        'form_id' => $form->id,
        'integration_id' => 'morning',
        'status' => FormIntegration::STATUS_ACTIVE,
        'logic' => [],
        'data' => ['connection_id' => $connection->id],
    ]);

    return [$user, $workspace, $form, $integration, $connection];
}

function morningOpsIssuance(array $fixture, array $attributes = []): MorningDocumentIssuance
{
    [, $workspace, $form, $integration, $connection] = $fixture;

    $submission = $form->submissions()->create([
        'data' => ['x' => 'y'],
        'status' => FormSubmission::STATUS_COMPLETED,
    ]);

    return MorningDocumentIssuance::create(array_merge([
        'form_integration_id' => $integration->id,
        'form_submission_id' => $submission->id,
        'morning_connection_id' => $connection->id,
        'workspace_id' => $workspace->id,
        'state' => MorningDocumentIssuance::STATE_UNCERTAIN,
        'reference' => 'FORMY-' . $integration->id . '-' . $submission->id,
    ], $attributes));
}

// --- telemetry -----------------------------------------------------------

it('names every event so it can be counted', function () {
    // Log pipelines aggregate by message. Prose produces a series nobody can
    // chart, and rewording it silently breaks the alert built on it.
    $events = collect((new ReflectionClass(MorningTelemetry::class))->getConstants())
        ->filter(fn ($value) => is_string($value))
        ->values();

    expect($events)->not->toBeEmpty();

    foreach ($events as $event) {
        expect($event)->toMatch('/^morning\.[a-z_]+\.[a-z_]+$/');
    }
});

it('keeps customer data out of the log pipeline', function () {
    $written = [];
    Log::listen(function ($message) use (&$written) {
        $written[] = $message->context;
    });

    app(MorningTelemetry::class)->record(MorningTelemetry::ISSUED, [
        'issuance_id' => 7,
        'client_email' => ['buyer@example.com'],
        'payload' => ['income' => [['price' => 100]]],
        'note' => (object) ['x' => 1],
    ]);

    expect($written)->toHaveCount(1);
    expect($written[0])->toHaveKey('issuance_id');

    // Arrays and objects are the shape customer data arrives in, so they are
    // dropped wholesale rather than filtered field by field.
    expect($written[0])->not->toHaveKey('client_email');
    expect($written[0])->not->toHaveKey('payload');
    expect($written[0])->not->toHaveKey('note');
});

it('truncates a long string rather than writing an unbounded blob', function () {
    $written = [];
    Log::listen(function ($message) use (&$written) {
        $written[] = $message->context;
    });

    app(MorningTelemetry::class)->record(MorningTelemetry::FAILED_SAFE, [
        'error_message' => str_repeat('x', 5000),
    ]);

    expect(mb_strlen($written[0]['error_message']))->toBe(500);
});

it('raises an uncertain outcome to error level', function () {
    $levels = [];
    Log::listen(function ($message) use (&$levels) {
        $levels[$message->message] = $message->level;
    });

    $telemetry = app(MorningTelemetry::class);
    $telemetry->record(MorningTelemetry::ISSUED);
    $telemetry->record(MorningTelemetry::FAILED_SAFE);
    $telemetry->record(MorningTelemetry::UNCERTAIN);
    $telemetry->record(MorningTelemetry::RECONCILE_INCONCLUSIVE);

    expect($levels[MorningTelemetry::ISSUED])->toBe('info');
    expect($levels[MorningTelemetry::FAILED_SAFE])->toBe('warning');
    // An unknown fiscal outcome is the one thing that must reach a person.
    expect($levels[MorningTelemetry::UNCERTAIN])->toBe('error');
    expect($levels[MorningTelemetry::RECONCILE_INCONCLUSIVE])->toBe('error');
});

// --- alerting ------------------------------------------------------------

it('emails admins when a document outcome is unknown', function () {
    Notification::fake();
    $fixture = morningOpsFixture();

    app(MorningIssuanceAlerter::class)->alertUncertain(morningOpsIssuance($fixture));

    Notification::assertSentTo($fixture[0], MorningUncertainIssuanceNotification::class);
});

it('does not email twice about the same unknown document', function () {
    Notification::fake();
    $fixture = morningOpsFixture();
    $issuance = morningOpsIssuance($fixture);

    // A queue retry of the same job must not re-alert.
    app(MorningIssuanceAlerter::class)->alertUncertain($issuance);
    app(MorningIssuanceAlerter::class)->alertUncertain($issuance);

    Notification::assertSentToTimes($fixture[0], MorningUncertainIssuanceNotification::class, 1);
});

it('emails about each unknown document separately', function () {
    Notification::fake();
    $fixture = morningOpsFixture();

    $alerter = app(MorningIssuanceAlerter::class);
    $alerter->alertUncertain(morningOpsIssuance($fixture));
    $alerter->alertUncertain(morningOpsIssuance($fixture));

    // Collapsing two unknown documents into one email is how the second one
    // gets forgotten.
    Notification::assertSentToTimes($fixture[0], MorningUncertainIssuanceNotification::class, 2);
});

it('tells the admin which reference to look up', function () {
    $fixture = morningOpsFixture();
    $issuance = morningOpsIssuance($fixture);

    $mail = (new MorningUncertainIssuanceNotification($issuance, $fixture[2]->title))
        ->toMail($fixture[0]);

    $body = implode("\n", $mail->introLines);

    // Without the reference the email is an anxiety generator, not an action.
    expect($body)->toContain($issuance->reference);
    expect($body)->toContain($fixture[2]->title);
});

it('announces a broken connection once per credential version', function () {
    Notification::fake();
    [$user, , , , $connection] = morningOpsFixture();

    $alerter = app(MorningIssuanceAlerter::class);
    $alerter->alertConnectionInvalid($connection);
    $alerter->alertConnectionInvalid($connection);

    Notification::assertSentToTimes($user, MorningConnectionInvalidNotification::class, 1);

    // A rotated key that also fails is a new episode worth reporting.
    $connection->forceFill(['credential_version' => $connection->credential_version + 1])->save();
    $alerter->alertConnectionInvalid($connection->fresh());

    Notification::assertSentToTimes($user, MorningConnectionInvalidNotification::class, 2);
});

it('reports a connection that breaks again after it was fixed', function () {
    Notification::fake();
    [$user, , , , $connection] = morningOpsFixture();

    $alerter = app(MorningIssuanceAlerter::class);
    $alerter->alertConnectionInvalid($connection);
    $alerter->clearConnection($connection);
    $alerter->alertConnectionInvalid($connection);

    Notification::assertSentToTimes($user, MorningConnectionInvalidNotification::class, 2);
});

// --- audit retention -----------------------------------------------------

it('declares that deleting a submission preserves its issuance record', function () {
    // Asserted against the schema rather than by deleting a submission: the
    // suite runs with DB_FOREIGN_KEYS=(false), and SQLite refuses to re-enable
    // the pragma inside the transaction each test runs in, so a behavioural
    // test here would pass without the constraint existing at all. Production
    // is Postgres, which always enforces referential actions.
    $sql = DB::selectOne(
        "select sql from sqlite_master where name = 'morning_document_issuances'",
    )->sql;

    // A customer may erase the personal data behind a document, but the record
    // that a tax document exists is what their accountant needs. Cascading the
    // delete would destroy the only local evidence of an unrevokable document.
    expect($sql)->toContain('foreign key("form_submission_id") references "form_submissions"("id") on delete set null');
});

it('still refuses a duplicate while a submission is present', function () {
    $fixture = morningOpsFixture();
    $issuance = morningOpsIssuance($fixture, ['state' => MorningDocumentIssuance::STATE_SUCCEEDED]);

    expect(fn () => MorningDocumentIssuance::create([
        'form_integration_id' => $issuance->form_integration_id,
        'form_submission_id' => $issuance->form_submission_id,
        'workspace_id' => $issuance->workspace_id,
    ]))->toThrow(Illuminate\Database\QueryException::class);
});

it('does not let orphaned records block a later issuance', function () {
    $fixture = morningOpsFixture();
    [, $workspace, , $integration] = $fixture;

    // What the row above becomes once its submission is deleted. Two of them
    // must coexist, or one erased submission would permanently block that
    // integration: unique indexes treat NULLs as distinct in both SQLite and
    // Postgres, which is why nulling is safe where cascading is not.
    $orphans = collect(range(1, 2))->map(fn () => MorningDocumentIssuance::create([
        'form_integration_id' => $integration->id,
        'form_submission_id' => null,
        'workspace_id' => $workspace->id,
        'state' => MorningDocumentIssuance::STATE_SUCCEEDED,
    ]));

    expect($orphans->every(fn ($row) => $row->exists))->toBeTrue();
    expect(MorningDocumentIssuance::whereNull('form_submission_id')->count())->toBe(2);
});

// --- runbook ------------------------------------------------------------

it('documents every event that pages a human', function () {
    $runbook = file_get_contents(base_path('../docs/morning-integration-runbook.md'));

    // An error-level event with no entry in the runbook is an alert that fires
    // at 3am and tells whoever answers it nothing. Warning-level events are
    // held to the same bar: they are the ones an operator has to triage.
    $reflection = new ReflectionClass(MorningTelemetry::class);
    $routed = array_merge(
        $reflection->getReflectionConstant('URGENT')->getValue(),
        $reflection->getReflectionConstant('NOTABLE')->getValue(),
    );

    expect($routed)->not->toBeEmpty();

    foreach ($routed as $event) {
        expect($runbook)->toContain($event);
    }
});

it('documents the switches an operator actually has', function () {
    $runbook = file_get_contents(base_path('../docs/morning-integration-runbook.md'));

    // The kill switch is the rollback path. A runbook naming a variable that
    // does not exist is worse than one that names none.
    expect($runbook)->toContain('MORNING_INTEGRATION_ENABLED');
    expect($runbook)->toContain('MORNING_WORKSPACE_ALLOWLIST');

    expect(config('morning.enabled'))->toBeBool();
    expect(config('morning.workspace_allowlist'))->toBeArray();
});

it('promises customers exactly the document types the code allows', function () {
    $guide = file_get_contents(base_path('../docs/morning-integration-admin-guide-he.md'));
    $allowed = (array) config('morning.allowed_document_types');

    // The guide is what a customer's accountant reads before signing off. A
    // type listed there but rejected by the validator wastes their time; a type
    // missing from it gets configured without review.
    foreach ($allowed as $type) {
        expect($guide)->toContain('| ' . $type . ' |');
    }

    // Receipt-bearing types stay out until Formy can verify a payment actually
    // happened. The guide must not imply otherwise.
    foreach ([320, 400] as $excluded) {
        expect($allowed)->not->toContain($excluded);
        expect($guide)->not->toContain('| ' . $excluded . ' |');
    }
});

/**
 * Workspace deletion is the only action anywhere in this feature that
 * destroys the issuance ledger instead of hiding it: `Workspace` has no
 * SoftDeletes, so the delete is a hard one, and
 * `morning_document_issuances.workspace_id` cascades. It has to be a
 * deliberate admin act, and it has to leave a trace.
 */
it('refuses to let a non-admin member delete a workspace', function () {
    [, $workspace] = morningOpsFixture();

    $intruder = App\Models\User::factory()->create();
    // Their own workspace, so the "you cannot delete your last one" guard —
    // previously the only thing standing between a guest and someone else's
    // data — does not apply.
    test()->createUserWorkspace($intruder);
    $intruder->workspaces()->syncWithoutDetaching([$workspace->id => ['role' => 'user']]);

    $this->actingAs($intruder)
        ->deleteJson(route('open.workspaces.delete', $workspace))
        ->assertStatus(403);

    expect(App\Models\Workspace::whereKey($workspace->id)->exists())->toBeTrue();
});

it('refuses to let a readonly member delete a workspace', function () {
    [, $workspace] = morningOpsFixture();

    $intruder = App\Models\User::factory()->create();
    test()->createUserWorkspace($intruder);
    $intruder->workspaces()->syncWithoutDetaching([$workspace->id => ['role' => 'readonly']]);

    $this->actingAs($intruder)
        ->deleteJson(route('open.workspaces.delete', $workspace))
        ->assertStatus(403);

    expect(App\Models\Workspace::whereKey($workspace->id)->exists())->toBeTrue();
});

it('records how many issuance rows a workspace deletion destroys', function () {
    $fixture = morningOpsFixture();
    morningOpsIssuance($fixture);
    morningOpsIssuance($fixture);

    $written = [];
    Log::listen(function ($message) use (&$written) {
        if (($message->context['event'] ?? null) === MorningTelemetry::LEDGER_PURGED) {
            $written[] = ['level' => $message->level, 'context' => $message->context];
        }
    });

    $fixture[1]->delete();

    expect($written)->toHaveCount(1)
        ->and($written[0]['level'])->toBe('error')
        ->and($written[0]['context']['issuances_destroyed'])->toBe(2)
        ->and($written[0]['context']['workspace_id'])->toBe($fixture[1]->id);

    // And the rows really do go: the suite runs with DB_FOREIGN_KEYS=(false)
    // so the cascade cannot be triggered behaviourally here, but the schema
    // is what makes this log line the only surviving evidence in production.
    $sql = DB::selectOne(
        "select sql from sqlite_master where name = 'morning_document_issuances'",
    )->sql;

    expect($sql)->toContain('foreign key("workspace_id") references "workspaces"("id") on delete cascade');
});

it('says nothing when a workspace with no Morning history is deleted', function () {
    $user = test()->actingAsTierUser('enterprise');
    $workspace = test()->createUserWorkspace($user);

    $written = [];
    Log::listen(function ($message) use (&$written) {
        if (($message->context['event'] ?? null) === MorningTelemetry::LEDGER_PURGED) {
            $written[] = $message->context;
        }
    });

    $workspace->delete();

    expect($written)->toBeEmpty();
});

it('refuses to let the last member abandon a workspace that still issues', function () {
    $fixture = morningOpsFixture();
    [$user, $workspace] = $fixture;

    // Nothing on the submission path consults membership, and PlanPolicy
    // resolves every workspace to enterprise when pricing is off, so an
    // emptied workspace would keep issuing real documents with nobody left to
    // receive an alert, switch it off, or delete it.
    test()->postJson(route('open.workspaces.leave', ['workspace' => $workspace]))
        ->assertStatus(403);

    test()->deleteJson(route('open.workspaces.users.remove', [
        'workspace' => $workspace,
        'user' => $user,
    ]))->assertStatus(403);

    expect($workspace->users()->count())->toBe(1);
});

it('lets the last member leave once the integration is switched off', function () {
    $fixture = morningOpsFixture();
    [, $workspace, , $integration] = $fixture;

    $integration->update(['status' => FormIntegration::STATUS_INACTIVE]);

    test()->postJson(route('open.workspaces.leave', ['workspace' => $workspace]))
        ->assertSuccessful();

    expect($workspace->users()->count())->toBe(0);
});

it('does not count a trashed form when refusing to abandon a workspace', function () {
    $fixture = morningOpsFixture();
    [, $workspace, $form] = $fixture;

    // A trashed form is not publicly resolvable, so it takes no submissions
    // and its integration cannot issue anything.
    $form->delete();

    test()->postJson(route('open.workspaces.leave', ['workspace' => $workspace]))
        ->assertSuccessful();
});

it('records how many issuance rows an abandoned workspace strands', function () {
    $fixture = morningOpsFixture();
    [, $workspace, , $integration] = $fixture;
    morningOpsIssuance($fixture);
    $integration->update(['status' => FormIntegration::STATUS_INACTIVE]);

    $written = [];
    Log::listen(function ($message) use (&$written) {
        if (($message->context['event'] ?? null) === MorningTelemetry::LEDGER_ABANDONED) {
            $written[] = ['level' => $message->level, 'context' => $message->context];
        }
    });

    test()->postJson(route('open.workspaces.leave', ['workspace' => $workspace]))
        ->assertSuccessful();

    // Nothing is destroyed, but every read path starts from a member, so the
    // history just became unreachable through the product.
    expect($written)->toHaveCount(1)
        ->and($written[0]['level'])->toBe('warning')
        ->and($written[0]['context']['issuances_stranded'])->toBe(1)
        ->and($written[0]['context']['workspace_id'])->toBe($workspace->id);
});

it('records a stranded connection even when nothing was ever issued', function () {
    $user = test()->actingAsTierUser('enterprise');
    $workspace = test()->createUserWorkspace($user);
    MorningConnection::factory()->verified()->create(['workspace_id' => $workspace->id]);

    $written = [];
    Log::listen(function ($message) use (&$written) {
        if (($message->context['event'] ?? null) === MorningTelemetry::LEDGER_ABANDONED) {
            $written[] = $message->context;
        }
    });

    test()->postJson(route('open.workspaces.leave', ['workspace' => $workspace]))
        ->assertSuccessful();

    // A connection cannot issue on its own, so leaving is not refused — but it
    // holds live credentials for the customer's real Morning account that
    // nobody can now rotate, revoke or delete through the product.
    expect($written)->toHaveCount(1)
        ->and($written[0]['issuances_stranded'])->toBe(0)
        ->and($written[0]['connections_stranded'])->toBe(1);
});

it('still refuses to strand an active issuer while the kill switch is off', function () {
    // The switch is the documented incident lever, so it is expected to be
    // off temporarily. If the refusal were skipped while it was off, the
    // workspace could be emptied during the very window the operator bought
    // to investigate, and issuance would resume unattended the moment the
    // switch went back on — nothing deactivates the stored integration row.
    config(['morning.enabled' => false]);
    $fixture = morningOpsFixture();
    [, $workspace] = $fixture;
    morningOpsIssuance($fixture);

    test()->postJson(route('open.workspaces.leave', ['workspace' => $workspace]))
        ->assertStatus(403);

    expect($workspace->users()->count())->toBe(1);
});

it('leaves a workspace without erroring when the Morning tables are missing', function () {
    // A node can be running this code before the migration lands. The ledger
    // record must degrade to silence rather than 500 a routine endpoint.
    $fixture = morningOpsFixture();
    [, $workspace, , $integration] = $fixture;
    morningOpsIssuance($fixture);
    $integration->update(['status' => FormIntegration::STATUS_INACTIVE]);

    Schema::drop('morning_document_issuances');

    $written = [];
    Log::listen(function ($message) use (&$written) {
        if (($message->context['event'] ?? null) === MorningTelemetry::LEDGER_ABANDONED) {
            $written[] = $message->context;
        }
    });

    test()->postJson(route('open.workspaces.leave', ['workspace' => $workspace]))
        ->assertSuccessful();

    expect($written)->toBeEmpty()
        ->and($workspace->users()->count())->toBe(0);
});

it('says nothing when a workspace with no Morning history is abandoned', function () {
    $user = test()->actingAsTierUser('enterprise');
    $workspace = test()->createUserWorkspace($user);

    $written = [];
    Log::listen(function ($message) use (&$written) {
        if (($message->context['event'] ?? null) === MorningTelemetry::LEDGER_ABANDONED) {
            $written[] = $message->context;
        }
    });

    test()->postJson(route('open.workspaces.leave', ['workspace' => $workspace]))
        ->assertSuccessful();

    expect($written)->toBeEmpty();
});

it('says nothing when a member leaves a workspace that still has people in it', function () {
    $fixture = morningOpsFixture();
    [, $workspace, , $integration] = $fixture;
    morningOpsIssuance($fixture);
    $integration->update(['status' => FormIntegration::STATUS_INACTIVE]);

    $second = App\Models\User::factory()->create();
    $second->workspaces()->sync([$workspace->id => ['role' => 'user']], false);

    $written = [];
    Log::listen(function ($message) use (&$written) {
        if (($message->context['event'] ?? null) === MorningTelemetry::LEDGER_ABANDONED) {
            $written[] = $message->context;
        }
    });

    test()->actingAs($second)
        ->postJson(route('open.workspaces.leave', ['workspace' => $workspace]))
        ->assertSuccessful();

    expect($written)->toBeEmpty()
        ->and($workspace->users()->count())->toBe(1);
});

it('serialises concurrent departures behind a lock on the workspace row', function () {
    // Both guards read membership and then act on it, so two members leaving
    // in the same instant would each see the other still present, both take
    // the "someone remains" branch, and land the workspace empty with Morning
    // live. The suite runs on SQLite, where `lockForUpdate` compiles to
    // nothing, so the mechanism is pinned at the source; the commit count
    // below pins the part SQLite does honour.
    $source = file_get_contents(app_path('Http/Controllers/WorkspaceUserController.php'));
    $body = preg_match(
        '/private function detachMember\(.*?\n    \}\n/s',
        $source,
        $matches
    ) ? $matches[0] : '';

    expect($body)->not->toBe('')
        ->and($body)->toContain('WorkspaceMemberships::class)->locked')
        ->and($body)->toMatch('/assertNotStrandingWorkspace\(.*?->detach\(/s');
    expect(file_get_contents(app_path('Service/WorkspaceMemberships.php')))
        ->toContain('Workspace::whereKey($workspace->id)->lockForUpdate()->firstOrFail()');

    $fixture = morningOpsFixture();
    [, $workspace, , $integration] = $fixture;
    $integration->update(['status' => FormIntegration::STATUS_INACTIVE]);

    $commits = 0;
    Event::listen(TransactionCommitted::class, function () use (&$commits) {
        $commits++;
    });

    test()->postJson(route('open.workspaces.leave', ['workspace' => $workspace]))
        ->assertSuccessful();

    expect($commits)->toBeGreaterThan(0);
});

it('lets an admin delete the Morning integration while the kill switch is off', function () {
    // The refusal above tells the last member to switch the integration off or
    // remove it from the form. Switching it off is rejected in this window —
    // `FormIntegrationsRequest` validates `integration_id` against a registry
    // the kill switch empties — so removal is the exit that has to work, and
    // the refusal has to lift once it is gone.
    $fixture = morningOpsFixture();
    [, $workspace, $form, $integration] = $fixture;
    config(['morning.enabled' => false]);

    test()->putJson(route('open.forms.integrations.update', [$form, $integration->id]), [
        'integration_id' => 'morning',
        'status' => FormIntegration::STATUS_INACTIVE,
        'data' => [],
        'logic' => [],
    ])->assertStatus(422);

    test()->postJson(route('open.workspaces.leave', ['workspace' => $workspace]))
        ->assertStatus(403);

    test()->deleteJson(route('open.forms.integrations.destroy', [$form, $integration->id]))
        ->assertSuccessful();

    test()->postJson(route('open.workspaces.leave', ['workspace' => $workspace]))
        ->assertSuccessful();

    expect($workspace->users()->count())->toBe(0);
});

it('issues nothing but logs once per submission when the kill switch is off', function () {
    // `NotifyFormSubmission` skips Morning rows via `hasDedicatedRunner`,
    // which resolves through the same registry the kill switch empties. With
    // the switch off the skip stops firing, the generic path tries to run the
    // row, and `getIntegrationHandler` throws into the per-integration catch.
    //
    // The safety property is what matters and is asserted first: nothing is
    // issued. The log line is asserted too because it is the operator-visible
    // consequence — an error-level entry per submission, for as long as the
    // switch is off, which is exactly when someone is watching the stream.
    Queue::fake();
    $fixture = morningOpsFixture();
    [, , $form] = $fixture;
    $submission = $form->submissions()->create([
        'data' => ['x' => 'y'],
        'status' => FormSubmission::STATUS_COMPLETED,
    ]);

    config(['morning.enabled' => false]);

    $errors = [];
    Log::listen(function ($message) use (&$errors) {
        if ($message->level === 'error') {
            $errors[] = $message->context['integration_id'] ?? null;
        }
    });

    (new App\Listeners\Forms\NotifyFormSubmission())->handle(
        new App\Events\Forms\FormSubmitted($form, ['submission_id' => $submission->id]),
    );

    expect(MorningDocumentIssuance::count())->toBe(0);
    Queue::assertNotPushed(App\Jobs\Morning\IssueMorningDocumentJob::class);
    expect($errors)->toContain('morning');
});

it('keeps the issuance ledger readable after the plan feature lapses', function () {
    // `MorningIssuanceController::index` is the only read path for
    // `morning_document_issuances` anywhere in the application. These rows are
    // the only local evidence that an unrevokable tax document exists — the
    // branch logs their destruction at error level — so a lapsed subscription
    // must not decide who can read them.
    $fixture = morningOpsFixture();
    [, $workspace, $form] = $fixture;
    morningOpsIssuance($fixture, ['state' => MorningDocumentIssuance::STATE_SUCCEEDED]);

    $workspace->update(['id' => $workspace->id]);
    config(['morning.enabled' => false]);

    test()->getJson(route('open.forms.integrations.morning.issuances.index', $form))
        ->assertSuccessful()
        ->assertJsonCount(1, 'data');

    test()->getJson(route('open.forms.integrations.morning.issuances.paused', $form))
        ->assertSuccessful();
});

it('still refuses to create a new document while the kill switch is off', function () {
    // The other half of the same rule: reading is ungated, but anything that
    // can produce a document keeps the full gate.
    $fixture = morningOpsFixture();
    [, , $form] = $fixture;
    $issuance = morningOpsIssuance($fixture, [
        'state' => MorningDocumentIssuance::STATE_FAILED_SAFE,
        'error_code' => 'validation',
    ]);

    config(['morning.enabled' => false]);

    test()->postJson(route('open.forms.integrations.morning.issuances.retry', [$form, $issuance]))
        ->assertStatus(404);

    test()->postJson(route('open.forms.integrations.morning.issuances.reprocess', $form), [
        'issuance_ids' => [$issuance->id],
    ])->assertStatus(404);
});

it('can still resolve an uncertain row after the plan feature lapses', function () {
    // `uncertain` means a tax document may or may not exist. Reconcile and
    // link are the only ways out of it, so a lapse must not freeze a row
    // there permanently — the runbook's incident procedure is step 2 "run
    // reconcile".
    $fixture = morningOpsFixture();
    [, , $form] = $fixture;
    $issuance = morningOpsIssuance($fixture, ['state' => MorningDocumentIssuance::STATE_UNCERTAIN]);

    Http::fake([
        '*/oauth/token' => Http::response(morningTokenBody('tok'), 200),
        '*/documents/search' => Http::response(['items' => []], 200),
        '*/documents/*' => Http::response(['id' => 'doc_manual_1', 'number' => '77'], 200),
    ]);

    config(['morning.enabled' => false]);

    // Both endpoints reach the reconciler and return a reconciliation outcome
    // rather than the availability denial. Whether a given document matches is
    // MorningReconciliationTest's job; what is asserted here is that the gate
    // no longer stands between an admin and the only exit from `uncertain`.
    test()->postJson(route('open.forms.integrations.morning.issuances.reconcile', [$form, $issuance]))
        ->assertStatus(202)
        ->assertJsonStructure(['result' => ['outcome']]);

    test()->postJson(route('open.forms.integrations.morning.issuances.link', [$form, $issuance]), [
        'document_id' => 'doc_manual_1',
    ])->assertJsonStructure(['result' => ['outcome']]);
});

it('keeps the runbook and the controller agreed on which side of the gate each action sits', function () {
    // The runbook is what an operator reads mid-incident, and it has promised
    // from the start that the switch stops "submission, retry, or reprocess"
    // while history stays readable and reconciliation keeps working. For eleven
    // review passes the code did not match that sentence. Pin the boundary so a
    // future guard cannot quietly move an action across it.
    $runbook = file_get_contents(base_path('../docs/morning-integration-runbook.md'));
    expect($runbook)->toContain('submission, retry, or reprocess');
    expect($runbook)->toContain('reconciliation of already-uncertain rows still works');

    $source = file_get_contents(app_path('Http/Controllers/Morning/MorningIssuanceController.php'));

    $callFor = function (string $method) use ($source): string {
        $start = strpos($source, 'public function ' . $method . '(');
        expect($start)->not->toBeFalse();
        $body = substr($source, $start, 600);

        return str_contains($body, '$this->guardStored(') ? 'guardStored' : 'guard';
    };

    // Reading the ledger and resolving an existing row: never gated.
    foreach (['index', 'pausedSummary', 'reconcile', 'link'] as $method) {
        expect($callFor($method))->toBe('guardStored');
    }

    // Anything that can create a document: always gated.
    foreach (['retry', 'reprocess'] as $method) {
        expect($callFor($method))->toBe('guard');
    }

    // And the gate itself lives in exactly one place.
    expect(substr_count($source, 'MorningAvailability::assertAvailable('))->toBe(1);
});
