<?php

namespace App\Http\Controllers\Admin\Backoffice\Enterprise;

use App\Http\Controllers\Admin\Backoffice\Enterprise\Concerns\EnterpriseAdminSupport;
use App\Http\Controllers\Controller;
use App\Models\AdminAuditLog;
use App\Models\Enterprise\EnterpriseCustomer;
use App\Service\Enterprise\EnterpriseAdminView;
use App\Service\Enterprise\EnterpriseAlerts;
use App\Service\Enterprise\EnterpriseContracts;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

/**
 * Enterprise customers: the list with each one's contract health, a new
 * customer, and the customer page.
 */
class CustomerController extends Controller
{
    use EnterpriseAdminSupport;

    public function __construct(private readonly EnterpriseAdminView $view)
    {
        $this->middleware(['auth:api', 'admin']);
    }

    public function index(): JsonResponse
    {
        $customers = EnterpriseCustomer::query()->orderBy('name')->get();

        return response()->json([
            'data' => $customers->map(fn (EnterpriseCustomer $customer) => $this->view->row($customer))->values()->all(),
            'meta' => [
                'step_up_required' => (bool) config('enterprise.require_step_up', true),
                'defaults' => [
                    'quotas' => (array) config('enterprise.defaults.quotas', []),
                    'features' => (array) config('enterprise.defaults.features', []),
                    'ai_weights' => (array) config('enterprise.ai_weights', []),
                ],
            ],
        ]);
    }

    public function store(Request $request): JsonResponse
    {
        $data = $request->validate($this->rules() + [
            'slug' => ['required', 'string', 'max:64', 'regex:/\A[a-z0-9]+(?:-[a-z0-9]+)*\z/', Rule::notIn(['new']), Rule::unique('enterprise_customers', 'slug')],
            'name' => ['required', 'string', 'max:191'],
        ]);

        $customer = EnterpriseCustomer::query()->create($data + ['status' => EnterpriseCustomer::STATUS_PROSPECT]);
        $this->audit('enterprise.customer.create', $customer, "Enterprise customer {$customer->name} created", ['after' => $data]);

        return response()->json(['data' => $this->detail($customer, $request)], 201);
    }

    public function show(Request $request, string $customer): JsonResponse
    {
        return response()->json(['data' => $this->detail($this->customer($customer), $request)]);
    }

    public function update(Request $request, string $customer): JsonResponse
    {
        $model = $this->customer($customer);
        $data = $request->validate($this->rules() + [
            'name' => ['sometimes', 'string', 'max:191'],
            'status' => ['sometimes', Rule::in(EnterpriseCustomer::STATUSES)],
        ]);

        $before = $model->only(array_keys($data));
        $model->fill($data)->save();
        $this->audit('enterprise.customer.update', $model, "Enterprise customer {$model->name} updated", [
            'before' => $before,
            'after' => $model->only(array_keys($data)),
        ]);

        return response()->json(['data' => $this->detail($model, $request)]);
    }

    public function activity(string $customer): JsonResponse
    {
        $model = $this->customer($customer);

        $rows = AdminAuditLog::query()
            ->where('target_type', EnterpriseCustomer::class)
            ->where('target_id', (string) $model->id)
            ->with('actor:id,name,email')
            ->orderByDesc('id')
            ->limit(100)
            ->get()
            ->map(fn (AdminAuditLog $log) => [
                'id' => $log->id,
                'action' => $log->action,
                'summary' => $log->summary,
                'actor' => $log->actor === null ? null : ['id' => $log->actor->id, 'name' => $log->actor->name],
                'created_at' => $log->created_at?->toIso8601String(),
            ])
            ->values()
            ->all();

        return response()->json(['data' => $rows]);
    }

    /** Monthly responses against the fair-use threshold, with this month's split. */
    public function responses(string $customer): JsonResponse
    {
        $model = $this->customer($customer);
        $contract = app(EnterpriseContracts::class)->currentContractForCustomer($model);

        return response()->json([
            'data' => EnterpriseAlerts::responsesHistory($model, 12),
            'threshold' => $contract?->quota('responses_per_month'),
        ]);
    }

    /**
     * The customer page, with whether the viewer has a security key ready
     * for the guarded writes on it.
     *
     * @return array<string, mixed>
     */
    private function detail(EnterpriseCustomer $customer, Request $request): array
    {
        return $this->view->detail($customer) + ['security_key' => EnterpriseAdminView::securityKey($request->user())];
    }

    /** @return array<string, list<mixed>> */
    private function rules(): array
    {
        return [
            'legal_name' => ['nullable', 'string', 'max:191'],
            'tax_id' => ['nullable', 'string', 'max:32'],
            'billing_email' => ['nullable', 'email', 'max:191'],
            'billing_address' => ['nullable', 'string', 'max:2000'],
            'owner_user_id' => ['nullable', 'integer', 'exists:users,id'],
            'account_manager_id' => ['nullable', 'integer', 'exists:users,id'],
        ];
    }
}
