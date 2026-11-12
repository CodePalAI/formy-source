<?php

namespace App\Http\Controllers\Payments;

use App\Http\Controllers\Controller;
use App\Http\Requests\Payments\StorePaymentConnectionRequest;
use App\Http\Requests\Payments\UpdatePaymentConnectionRequest;
use App\Http\Resources\Payments\PaymentConnectionResource;
use App\Models\Payments\PaymentConnection;
use App\Models\Workspace;
use App\Service\Auth\EmailVerificationGate;
use App\Service\Payments\PaymentConnectionException;
use App\Service\Payments\PaymentConnections;
use App\Service\Payments\PaymentConnectionUsage;
use App\Service\Payments\PaymentsAvailability;
use App\Service\Payments\Providers\InvalidConnectionInputException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * A workspace's payment connections (its own Cardcom terminals).
 *
 * Gates, in order: workspace membership, availability (kill switch,
 * allowlist, plan), then the admin-only policy. Listing and disconnecting
 * skip availability once something is stored, so a workspace that lost the
 * feature can still see and remove its credentials.
 */
class PaymentConnectionController extends Controller
{
    public function __construct(
        private readonly PaymentConnections $connections,
        private readonly PaymentConnectionUsage $usage,
    ) {
        $this->middleware('auth');
    }

    public function index(Workspace $workspace): JsonResponse
    {
        $this->authorize('view', $workspace);

        $connections = PaymentConnection::query()
            ->where('workspace_id', $workspace->id)
            ->where('status', '!=', PaymentConnection::STATUS_REVOKED)
            ->orderBy('id')
            ->get();

        if ($connections->isEmpty()) {
            PaymentsAvailability::assertAvailable($workspace);
        }

        $counts = $this->usage->countsFor($workspace);
        $connections->each(fn (PaymentConnection $connection) => $connection->setAttribute(
            'forms_count',
            $counts[$connection->public_id] ?? 0,
        ));

        return response()->json(['data' => PaymentConnectionResource::collection($connections)]);
    }

    public function store(StorePaymentConnectionRequest $request, Workspace $workspace): JsonResponse
    {
        $this->authorize('view', $workspace);
        PaymentsAvailability::assertAvailable($workspace);
        $this->assertAdmin($workspace);
        // FORMY-SEC-1c: only a verified owner may route payments to a terminal.
        EmailVerificationGate::assertCanConnectPayments($request->user());

        try {
            $connection = $this->connections->connect(
                $workspace,
                $request->user(),
                $request->provider(),
                $request->credentials(),
                $request->validated('label'),
            );
        } catch (InvalidConnectionInputException $e) {
            return $this->inputError($e);
        } catch (PaymentConnectionException $e) {
            return $this->connectionError($e, $request->credentials()['terminal_number']);
        }

        $connection->setAttribute('forms_count', $this->usage->formsCount($connection));
        $created = $connection->wasRecentlyCreated;

        return response()->json([
            'message' => trans($created ? 'messages.payments.connection.connected' : 'messages.payments.connection.reconnected'),
            'data' => new PaymentConnectionResource($connection),
        ], $created ? 201 : 200);
    }

    public function update(UpdatePaymentConnectionRequest $request, Workspace $workspace, string $paymentConnection): JsonResponse
    {
        $connection = $this->guardManaged($workspace, $paymentConnection);
        $message = trans('messages.payments.connection.renamed');

        if ($request->filled('api_name')) {
            try {
                $this->connections->rotate($connection, $request->user(), ['api_name' => (string) $request->input('api_name')]);
            } catch (InvalidConnectionInputException $e) {
                return $this->inputError($e);
            } catch (PaymentConnectionException $e) {
                return $this->connectionError($e, $connection->account_identifier, $connection);
            }
            $message = trans('messages.payments.connection.updated');
        }

        if ($request->filled('label')) {
            $this->connections->rename($connection, $request->user(), (string) $request->input('label'));
        }

        $connection->setAttribute('forms_count', $this->usage->formsCount($connection));

        return response()->json(['message' => $message, 'data' => new PaymentConnectionResource($connection)]);
    }

    public function check(Request $request, Workspace $workspace, string $paymentConnection): JsonResponse
    {
        $connection = $this->guardManaged($workspace, $paymentConnection);
        $result = $this->connections->check($connection, $request->user());
        $connection->setAttribute('forms_count', $this->usage->formsCount($connection));

        if ($result->passed()) {
            return response()->json([
                'message' => trans('messages.payments.connection.verified'),
                'data' => new PaymentConnectionResource($connection),
            ]);
        }

        return $this->connectionError(PaymentConnectionException::fromCheck($result), $connection->account_identifier, $connection);
    }

    public function destroy(Request $request, Workspace $workspace, string $paymentConnection): JsonResponse
    {
        $this->authorize('view', $workspace);
        $connection = $this->resolve($workspace, $paymentConnection);
        $this->authorize('manage', $connection);

        $this->connections->revoke($connection, $request->user());

        return response()->json(['message' => trans('messages.payments.connection.disconnected')]);
    }

    private function guardManaged(Workspace $workspace, string $publicId): PaymentConnection
    {
        $this->authorize('view', $workspace);
        PaymentsAvailability::assertAvailable($workspace);
        $connection = $this->resolve($workspace, $publicId);
        $this->authorize('manage', $connection);

        return $connection;
    }

    /**
     * Strictly within the workspace in the URL, so an admin of one workspace
     * cannot reach another's connection by its id. A disconnected connection
     * is gone as far as the API is concerned.
     */
    private function resolve(Workspace $workspace, string $publicId): PaymentConnection
    {
        $connection = PaymentConnection::query()
            ->where('workspace_id', $workspace->id)
            ->where('public_id', $publicId)
            ->where('status', '!=', PaymentConnection::STATUS_REVOKED)
            ->first();

        abort_if($connection === null, 404, trans('messages.payments.connection_not_found'));

        return $connection;
    }

    private function assertAdmin(Workspace $workspace): void
    {
        abort_unless($workspace->isAdminUser(auth()->user()), 403, trans('messages.payments.admin_only'));
    }

    private function inputError(InvalidConnectionInputException $e): JsonResponse
    {
        $message = trans("messages.payments.connection.fields.{$e->field}.{$e->reason}");

        return response()->json([
            'message' => $message,
            'outcome' => PaymentConnectionException::OUTCOME_INVALID,
            'reason' => $e->reason,
            'errors' => [$e->field => [$message]],
        ], 422);
    }

    private function connectionError(PaymentConnectionException $e, string $terminal, ?PaymentConnection $connection = null): JsonResponse
    {
        $replace = ['terminal' => $terminal];
        $message = match (true) {
            in_array($e->reason, ['already_connected', 'test_terminal_staff_only'], true) => trans("messages.payments.connection.{$e->reason}", $replace),
            trans()->has("messages.payments.connection.reasons.{$e->reason}") => trans("messages.payments.connection.reasons.{$e->reason}", $replace),
            default => trans('messages.payments.connection.check_failed'),
        };

        $body = [
            'message' => $message,
            'outcome' => $e->outcome,
            'reason' => $e->reason,
        ];

        if ($e->field !== null) {
            $body['errors'] = [$e->field => [$message]];
        }

        if ($e->existing !== null) {
            $body['connection_id'] = $e->existing->public_id;
        }

        if ($connection !== null) {
            $body['data'] = new PaymentConnectionResource($connection);
        }

        return response()->json($body, 422);
    }
}
