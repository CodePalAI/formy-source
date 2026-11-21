<?php

namespace App\Http\Controllers\Admin\Backoffice\Enterprise;

use App\Http\Controllers\Admin\Backoffice\Enterprise\Concerns\EnterpriseAdminSupport;
use App\Http\Controllers\Controller;
use App\Models\Enterprise\EnterpriseContact;
use App\Models\Enterprise\EnterpriseCustomerUser;
use App\Models\Enterprise\EnterpriseNote;
use App\Models\Evidence\EvidenceStepUp;
use App\Models\User;
use App\Service\Enterprise\EnterpriseAdminView;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

/**
 * The people on the customer's side: the Formy users who administer the
 * organisation (they see its usage, get its alerts and reports, and create
 * workspaces under its contract), the contacts who never log in, and the
 * staff's notes about the account.
 */
class PeopleController extends Controller
{
    use EnterpriseAdminSupport;

    public function __construct()
    {
        $this->middleware(['auth:api', 'admin']);
    }

    public function storeUser(Request $request, string $customer): JsonResponse
    {
        $model = $this->customer($customer);
        $data = $request->validate([
            'email' => ['required_without:user_id', 'nullable', 'email'],
            'user_id' => ['required_without:email', 'nullable', 'integer', 'exists:users,id'],
            'role' => ['sometimes', Rule::in(EnterpriseCustomerUser::ROLES)],
            'receives_alerts' => ['sometimes', 'boolean'],
            'receives_reports' => ['sometimes', 'boolean'],
        ]);

        $user = isset($data['user_id'])
            ? User::query()->findOrFail($data['user_id'])
            : User::query()->whereRaw('LOWER(email) = ?', [mb_strtolower(trim((string) $data['email']))])->first();
        if ($user === null) {
            throw ValidationException::withMessages(['email' => trans('enterprise.errors.user_not_found')]);
        }

        $person = EnterpriseCustomerUser::query()->updateOrCreate(
            ['enterprise_customer_id' => $model->id, 'user_id' => $user->id],
            [
                'role' => $data['role'] ?? EnterpriseCustomerUser::ROLE_ADMIN,
                'receives_alerts' => $data['receives_alerts'] ?? true,
                'receives_reports' => $data['receives_reports'] ?? true,
            ],
        );
        $this->audit('enterprise.person.add', $model, "{$user->email} added as {$person->role}", [
            'user_id' => $user->id,
            'role' => $person->role,
        ]);

        return response()->json(['data' => EnterpriseAdminView::person($person->load('user:id,name,email'))], 201);
    }

    public function updateUser(Request $request, string $customer, EnterpriseCustomerUser $person): JsonResponse
    {
        $model = $this->customer($customer);
        abort_unless((int) $person->enterprise_customer_id === (int) $model->id, 404);
        $data = $request->validate([
            'role' => ['sometimes', Rule::in(EnterpriseCustomerUser::ROLES)],
            'receives_alerts' => ['sometimes', 'boolean'],
            'receives_reports' => ['sometimes', 'boolean'],
        ]);

        $before = $person->only(array_keys($data));
        $person->fill($data)->save();
        $this->audit('enterprise.person.update', $model, 'Customer user updated', [
            'user_id' => $person->user_id,
            'before' => $before,
            'after' => $person->only(array_keys($data)),
        ]);

        return response()->json(['data' => EnterpriseAdminView::person($person->load('user:id,name,email'))]);
    }

    public function destroyUser(Request $request, string $customer, EnterpriseCustomerUser $person): JsonResponse
    {
        $model = $this->customer($customer);
        abort_unless((int) $person->enterprise_customer_id === (int) $model->id, 404);
        $request->validate([
            'step_up_id' => ['nullable', 'string'],
            'target' => ['nullable', 'string'],
        ]);
        $this->requireStepUp($request, EvidenceStepUp::PURPOSE_ENTERPRISE_DESTRUCTIVE, 'person:' . $person->id);

        $person->delete();
        $this->audit('enterprise.person.remove', $model, 'Customer user removed', [
            'user_id' => $person->user_id,
            'role' => $person->role,
        ]);

        return response()->json(['ok' => true]);
    }

    public function storeContact(Request $request, string $customer): JsonResponse
    {
        $model = $this->customer($customer);
        $data = $request->validate($this->contactRules(true));

        $contact = $model->contacts()->create($data);
        $this->audit('enterprise.contact.add', $model, "Contact {$contact->name} added", ['contact_id' => $contact->id]);

        return response()->json(['data' => EnterpriseAdminView::contact($contact)], 201);
    }

    public function updateContact(Request $request, string $customer, EnterpriseContact $contact): JsonResponse
    {
        $model = $this->customer($customer);
        abort_unless((int) $contact->enterprise_customer_id === (int) $model->id, 404);
        $data = $request->validate($this->contactRules(false));

        $contact->fill($data)->save();
        $this->audit('enterprise.contact.update', $model, "Contact {$contact->name} updated", [
            'contact_id' => $contact->id,
            'fields' => array_keys($data),
        ]);

        return response()->json(['data' => EnterpriseAdminView::contact($contact)]);
    }

    public function destroyContact(string $customer, EnterpriseContact $contact): JsonResponse
    {
        $model = $this->customer($customer);
        abort_unless((int) $contact->enterprise_customer_id === (int) $model->id, 404);

        $contact->delete();
        $this->audit('enterprise.contact.remove', $model, "Contact {$contact->name} removed", ['contact_id' => $contact->id]);

        return response()->json(['ok' => true]);
    }

    public function notes(string $customer): JsonResponse
    {
        $model = $this->customer($customer);

        return response()->json([
            'data' => $model->notes()
                ->with('author:id,name,email')
                ->orderByDesc('pinned')
                ->orderByDesc('id')
                ->limit(200)
                ->get()
                ->map(fn (EnterpriseNote $note) => EnterpriseAdminView::note($note))
                ->values()
                ->all(),
        ]);
    }

    public function storeNote(Request $request, string $customer): JsonResponse
    {
        $model = $this->customer($customer);
        $data = $request->validate([
            'body' => ['required', 'string', 'max:10000'],
            'pinned' => ['sometimes', 'boolean'],
        ]);

        $note = $model->notes()->create($data + ['author_id' => $request->user()?->id]);
        $this->audit('enterprise.note.add', $model, 'Note added', ['note_id' => $note->id]);

        return response()->json(['data' => EnterpriseAdminView::note($note->load('author:id,name,email'))], 201);
    }

    public function updateNote(Request $request, string $customer, EnterpriseNote $note): JsonResponse
    {
        $model = $this->customer($customer);
        abort_unless((int) $note->enterprise_customer_id === (int) $model->id, 404);
        $data = $request->validate([
            'body' => ['sometimes', 'string', 'max:10000'],
            'pinned' => ['sometimes', 'boolean'],
        ]);

        $note->fill($data)->save();
        $this->audit('enterprise.note.update', $model, 'Note updated', ['note_id' => $note->id]);

        return response()->json(['data' => EnterpriseAdminView::note($note->load('author:id,name,email'))]);
    }

    public function destroyNote(string $customer, EnterpriseNote $note): JsonResponse
    {
        $model = $this->customer($customer);
        abort_unless((int) $note->enterprise_customer_id === (int) $model->id, 404);

        $note->delete();
        $this->audit('enterprise.note.remove', $model, 'Note removed', ['note_id' => $note->id]);

        return response()->json(['ok' => true]);
    }

    /** @return array<string, list<mixed>> */
    private function contactRules(bool $creating): array
    {
        $required = $creating ? 'required' : 'sometimes';

        return [
            'name' => [$required, 'string', 'max:191'],
            'role_title' => ['sometimes', 'nullable', 'string', 'max:191'],
            'email' => ['sometimes', 'nullable', 'email', 'max:191'],
            'phone' => ['sometimes', 'nullable', 'string', 'max:32'],
            'is_primary' => ['sometimes', 'boolean'],
            'receives_alerts' => ['sometimes', 'boolean'],
            'receives_reports' => ['sometimes', 'boolean'],
            'receives_invoices' => ['sometimes', 'boolean'],
            'notes' => ['sometimes', 'nullable', 'string', 'max:2000'],
        ];
    }
}
