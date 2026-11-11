<?php

use App\Models\Forms\Form;
use App\Models\Forms\FormSubmission;
use App\Models\User;
use App\Service\Forms\FormDefinitionOperations;
use App\Service\Forms\Submissions\SigningFlowOperations;
use App\Service\Forms\Submissions\SubmissionRevision;
use App\Service\Plans\EntitlementException;
use App\Service\Plans\EntitlementFailure;
use App\Service\Plans\EntitlementProfile;
use App\Service\Plans\EntitlementReadSet;
use App\Service\Plans\NativeEntitlementRoots;
use App\Service\Plans\PlanPolicy;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Gate;
use Tests\Helpers\NativeSigningCancellation;

require __DIR__.'/../../vendor/autoload.php';

$app = NativeSigningCancellation::boot();
$input = json_decode(trim(fgets(STDIN)), true, 32, JSON_THROW_ON_ERROR);
$payload = $input['payload'];
$action = $input['action'];
$http = in_array($action, ['cancel_http', 'cancel_http_diagnostics_fail'], true);
$actor = User::findOrFail($payload['actor_id']);
$form = Form::findOrFail($payload['form_id']);
$row = $form->submissions()->findOrFail($payload['row_id']);
$fixture = ['actor' => $actor, 'form' => $form, 'workspace' => $form->workspace, 'row' => $row];
$probe = str_starts_with($action, 'cancel') ? NativeSigningCancellation::observe(
    $fixture,
    in_array($action, ['cancel_diagnostics_fail', 'cancel_http_diagnostics_fail'], true) ? [
        'signing.flow.cancelled', 'signing.flow.cancelled_by_owner', 'Fail-open: signing.cancellation_diagnostics',
    ] : [],
    $action === 'cancel_http_diagnostics_fail' ? new EntitlementException(EntitlementFailure::HistoryChanged) : null,
) : null;
$actorLockObserved = false;
if ($http) {
    DB::listen(static function ($query) use ($actor, &$actorLockObserved): void {
        if (str_contains($query->sql, 'from "users"') && str_contains($query->sql, 'for no key update')
            && in_array($actor->id, $query->bindings, true)) {
            $actorLockObserved = true;
        }
    });
}
$hold = static function (): void {
    echo "HELD\n";
    flush();
    if (trim(fgets(STDIN)) !== 'CONTINUE') {
        throw new RuntimeException('Missing owned cancellation barrier release.');
    }
};
if ($action === 'cancel_hold') {
    Event::listen('eloquent.updated: '.FormSubmission::class, static function (FormSubmission $saved) use ($row, $hold): void {
        if ($saved->id === $row->id) {
            $hold();
        }
    });
}
echo 'READY:'.DB::selectOne('SELECT pg_backend_pid() AS pid')->pid."\n";
flush();
if (trim(fgets(STDIN)) !== 'GO') {
    throw new RuntimeException('Missing owned cancellation worker start.');
}
try {
    $result = match ($action) {
        'cancel_http', 'cancel_http_diagnostics_fail' => NativeSigningCancellation::closedHttpResult(NativeSigningCancellation::cancelHttp($fixture, [
            'expected_form_revision' => $payload['form_revision'],
            'expected_submission_revision' => $payload['row_revision'],
        ])),
        'cancel', 'cancel_hold', 'cancel_diagnostics_fail' => app(SigningFlowOperations::class)->cancel(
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
                $locked->data = [...$locked->data, 'answer' => 'Competing native row writer'];
                $locked->save();
                if ($action === 'row_edit_hold') {
                    $hold();
                }

                return SubmissionRevision::ownerMetadata($lockedForm, $locked);
            },
        ),
        'form_edit_hold' => app(FormDefinitionOperations::class)->locked(
            $actor,
            $form,
            $payload['form_revision'],
            static function (Form $lockedForm) use ($hold): array {
                $lockedForm->title = 'A concurrently reviewed definition';
                $lockedForm->save();
                $hold();

                return ['form_revision' => $lockedForm->definition_revision];
            },
        ),
        'quota_write', 'quota_write_hold' => app(NativeEntitlementRoots::class)->run(
            new EntitlementReadSet(EntitlementProfile::SubmissionQuota, [$form->workspace_id], [$form->id => $form->workspace_id]),
            [$actor->id],
            static function ($scope) use ($actor, $form, $row, $payload, $action, $hold): array {
                $workspace = $scope->workspace($form->workspace_id);
                $before = PlanPolicy::signedSubmissionsUsed($workspace);
                $locked = $form->submissions()->whereKey($row->id)->lockForUpdate()->firstOrFail();
                $locked->setRelation('form', $form->setRelation('workspace', $workspace));
                Gate::forUser($actor)->authorize('update', $locked);
                SubmissionRevision::check($locked, $payload['row_revision']);
                $locked->forceFill(['is_signed' => true])->save();
                if ($action === 'quota_write_hold') {
                    $hold();
                }
                PlanPolicy::assertSignedUsageAfterWrite($workspace, $before);

                return SubmissionRevision::ownerMetadata($form, $locked);
            },
        ),
        'role_loss_hold' => DB::transaction(static function () use ($actor, $form, $hold): array {
            // Controlled generation-zero pivot write, not the ordinary membership-service path.
            $form->workspace->users()->updateExistingPivot($actor->id, ['role' => 'readonly']);
            $hold();

            return ['changed' => true];
        }),
        default => throw new RuntimeException('Unknown signing cancellation qualification action.'),
    };
    $output = ['result' => $result];
} catch (Throwable $exception) {
    $output = [
        'exception' => $exception::class,
        'failure' => $exception instanceof EntitlementException ? $exception->failure->value : null,
        'status' => method_exists($exception, 'getStatusCode') ? $exception->getStatusCode() : null,
    ];
}
if ($probe !== null) {
    $output['observed'] = $http ? [
        'actor_lock_observed' => $actorLockObserved,
        'model_event_count' => count($probe->models),
        'usage_read_count' => count($probe->usageReads),
        'effect_count' => count($probe->effects),
        'cancellation_diagnostic_count' => count(array_filter($probe->logs, static fn (array $log) => in_array($log['message'], [
            'signing.flow.cancelled', 'signing.flow.cancelled_by_owner',
        ], true))),
        'log_count' => count($probe->logs),
        'log_boundaries' => array_map(static fn (array $log) => [
            'transaction' => $log['transaction'], 'quota' => $log['quota'], 'released' => $log['released'],
        ], $probe->logs),
        'exit' => $probe->boundary(),
    ] : [
        'logs' => $probe->logs, 'models' => $probe->models, 'effects' => $probe->effects,
        'usage_reads' => $probe->usageReads, 'exit' => $probe->boundary(),
    ];
    $probe->enabled = false;
}
echo json_encode($output, JSON_THROW_ON_ERROR)."\n";
DB::disconnect();
$app->flush();
