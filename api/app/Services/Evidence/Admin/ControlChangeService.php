<?php

declare(strict_types=1);

namespace App\Services\Evidence\Admin;

use App\Models\Evidence\EvidenceControlChange;
use App\Services\Evidence\Alerts\EvidenceAlerts;
use App\Services\Evidence\Core\Digest;
use Illuminate\Http\Exceptions\HttpResponseException;
use Illuminate\Http\Request;
use Illuminate\Validation\ValidationException;
use RuntimeException;
use Throwable;

final class ControlChangeService
{
    use RejectsFloatingPointPayloads;

    public function __construct(private EvidenceAlerts $alerts)
    {
    }

    public function propose(Request $request, array $data): EvidenceControlChange
    {
        $action = (string) $data['action'];
        $scope = (array) ($data['scope'] ?? []);
        $parameters = (array) ($data['parameters'] ?? []);
        $this->validateAction($action, $scope);
        $this->rejectFloats($scope, 'scope');
        $this->rejectFloats($parameters, 'parameters');

        $reducing = in_array($action, EvidenceControlChange::SAFETY_REDUCING_ACTIONS, true);
        if (! $reducing && filled($data['emergency_reason'] ?? null)) {
            throw ValidationException::withMessages(['emergency_reason' => ['emergency_reason_only_for_reducing_actions']]);
        }
        $notBefore = now()->addHours($reducing ? (int) config('evidence.change_delay_hours', 24) : 0);
        $payloadDigest = Digest::ofValue(['action' => $action, 'parameters' => $parameters, 'scope' => $scope]);

        $change = EvidenceControlChange::query()->create([
            'action' => $action,
            'scope' => $scope,
            'parameters' => $parameters,
            'payload_digest' => $payloadDigest,
            'safety_direction' => $reducing ? 'reducing' : 'increasing',
            'status' => EvidenceControlChange::STATUS_PROPOSED,
            'proposed_by' => $request->user()?->id,
            'approvers' => [],
            'required_approvals' => 1,
            'not_before' => $notBefore,
            'expires_at' => $notBefore->copy()->addDays(7),
            'emergency_reason' => $data['emergency_reason'] ?? null,
        ]);

        if (filled($change->emergency_reason)) {
            $this->alerts->send('change_emergency', ['change_id' => $change->id, 'action' => $change->action, 'scope_key' => $change->id]);
        }

        return $change;
    }

    public function approve(Request $request, EvidenceControlChange $change): EvidenceControlChange
    {
        $this->expire($change);
        if (! in_array($change->status, [EvidenceControlChange::STATUS_PROPOSED, EvidenceControlChange::STATUS_APPROVED], true)) {
            throw ValidationException::withMessages(['change' => ['not_approvable']]);
        }

        if ($this->digest($change) !== $change->payload_digest) {
            $change->forceFill(['status' => EvidenceControlChange::STATUS_FAILED, 'result' => ['error' => 'payload_digest_mismatch']])->save();
            $this->alerts->send('change_payload_mismatch', ['change_id' => $change->id, 'scope_key' => $change->id]);

            return $change->refresh();
        }

        $approvers = (array) ($change->approvers ?? []);
        $userId = (int) $request->user()->id;
        if (! collect($approvers)->contains(fn ($approval): bool => (int) ($approval['user_id'] ?? 0) === $userId)) {
            $approvers[] = ['user_id' => $userId, 'at' => now()->toJSON()];
        }

        $change->forceFill([
            'approvers' => $approvers,
            'status' => count($approvers) >= (int) $change->required_approvals ? EvidenceControlChange::STATUS_APPROVED : EvidenceControlChange::STATUS_PROPOSED,
        ])->save();
        $this->alerts->send('change_approved', ['change_id' => $change->id, 'action' => $change->action, 'scope_key' => $change->id]);

        return $change->refresh();
    }

    public function execute(Request $request, EvidenceControlChange $change): EvidenceControlChange|array
    {
        $this->expire($change);
        if ($change->status !== EvidenceControlChange::STATUS_APPROVED) {
            throw ValidationException::withMessages(['change' => ['not_approved']]);
        }
        if ($change->expires_at?->isPast()) {
            $change->forceFill(['status' => EvidenceControlChange::STATUS_EXPIRED])->save();
            return $change->refresh();
        }
        if ($this->digest($change) !== $change->payload_digest) {
            $change->forceFill(['status' => EvidenceControlChange::STATUS_FAILED, 'result' => ['error' => 'payload_digest_mismatch']])->save();
            $this->alerts->send('change_payload_mismatch', ['change_id' => $change->id, 'scope_key' => $change->id]);
            return $change->refresh();
        }
        if ($change->action === EvidenceControlChange::ACTION_RELEASE_HOLD) {
            // A release proposed before the G09 review (F1); the plane no longer accepts it from the app.
            $change->forceFill(['status' => EvidenceControlChange::STATUS_FAILED, 'executed_by' => $request->user()?->id, 'executed_at' => now(), 'result' => ['error' => 'operator_required']])->save();
            $this->operatorRequired();
        }
        if ($change->safety_direction === 'reducing' && blank($change->emergency_reason) && $change->not_before?->isFuture()) {
            return ['error' => 'change_delayed', 'not_before' => $change->not_before->toJSON()];
        }

        try {
            $result = $this->executeAction($change);
            $change->forceFill([
                'status' => EvidenceControlChange::STATUS_EXECUTED,
                'executed_by' => $request->user()?->id,
                'executed_at' => now(),
                'result' => $result,
            ])->save();
            $this->alerts->send('change_executed', ['change_id' => $change->id, 'action' => $change->action, 'scope_key' => $change->id]);
        } catch (Throwable $exception) {
            $change->forceFill([
                'status' => EvidenceControlChange::STATUS_FAILED,
                'executed_by' => $request->user()?->id,
                'executed_at' => now(),
                'result' => ['error' => $exception instanceof RuntimeException ? $exception->getMessage() : 'execution_failed'],
            ])->save();
            $this->alerts->send('change_execute_failed', ['change_id' => $change->id, 'action' => $change->action, 'error' => $change->result['error'] ?? 'execution_failed', 'scope_key' => $change->id]);
        }

        return $change->refresh();
    }

    public function cancel(Request $request, EvidenceControlChange $change): EvidenceControlChange
    {
        $this->expire($change);
        if (! in_array($change->status, [EvidenceControlChange::STATUS_PROPOSED, EvidenceControlChange::STATUS_APPROVED], true)) {
            throw ValidationException::withMessages(['change' => ['not_cancellable']]);
        }
        if ((int) $change->proposed_by !== (int) $request->user()->id && ! (bool) $request->user()->admin) {
            abort(response()->json(['code' => 'operator_forbidden'], 403));
        }

        $change->forceFill(['status' => EvidenceControlChange::STATUS_CANCELLED])->save();

        return $change->refresh();
    }

    public function expire(EvidenceControlChange $change): EvidenceControlChange
    {
        if (in_array($change->status, [EvidenceControlChange::STATUS_PROPOSED, EvidenceControlChange::STATUS_APPROVED], true) && $change->expires_at?->isPast()) {
            $change->forceFill(['status' => EvidenceControlChange::STATUS_EXPIRED])->save();
        }

        return $change->refresh();
    }

    public function digest(EvidenceControlChange $change): string
    {
        return Digest::ofValue(['action' => $change->action, 'parameters' => (array) $change->parameters, 'scope' => (array) $change->scope]);
    }

    private function validateAction(string $action, array $scope): void
    {
        $allowed = array_merge(EvidenceControlChange::SAFETY_REDUCING_ACTIONS, EvidenceControlChange::SAFETY_INCREASING_ACTIONS);
        if (! in_array($action, $allowed, true)) {
            throw ValidationException::withMessages(['action' => ['invalid_action']]);
        }
        if ($action === EvidenceControlChange::ACTION_RELEASE_HOLD) {
            $this->operatorRequired();
        }
    }

    /**
     * Releasing a hold reduces protection, so since the G09 review (F1) only the owner's
     * operator session can do it on the plane (scripts/evidence-operator.sh). The hourly
     * evidence:sync-holds run brings the release back into the app.
     */
    private function operatorRequired(): never
    {
        throw new HttpResponseException(response()->json(['code' => 'operator_required', 'message' => __('evidence_admin.errors.operator_required')], 409));
    }

    private function executeAction(EvidenceControlChange $change): array
    {
        return ['recorded' => true, 'deployment_reference' => $change->id];
    }
}
