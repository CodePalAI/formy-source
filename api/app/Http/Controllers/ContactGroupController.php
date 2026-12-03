<?php

namespace App\Http\Controllers;

use App\Models\Contact;
use App\Models\ContactGroup;
use App\Models\Workspace;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;

/**
 * Named sets of contacts, the unit a bulk send addresses.
 *
 * Groups are what keeps "send the annual declaration to everyone in HR" a
 * single action a year later, when the membership has changed and nobody
 * remembers who was on the original list.
 */
class ContactGroupController extends Controller
{
    public function index(Request $request, Workspace $workspace)
    {
        $this->authorize('view', $workspace);

        return response()->json([
            'groups' => ContactGroup::forWorkspace($workspace->id)
                ->withCount('contacts')
                ->orderBy('name')
                ->get(),
        ]);
    }

    public function store(Request $request, Workspace $workspace)
    {
        $this->authorize('update', $workspace);

        $name = $this->validatedName($request, $workspace);

        // Transactional because the membership is validated after the row is
        // created. Without it a rejected contact_ids payload leaves an empty
        // group behind, and the unique-name rule then refuses the retry that
        // would have fixed it.
        $group = DB::transaction(function () use ($workspace, $name, $request) {
            $group = ContactGroup::create([
                'workspace_id' => $workspace->id,
                'name' => $name,
            ]);

            $this->syncContacts($group, $request, $workspace);

            return $group;
        });

        return response()->json($group->loadCount('contacts'), 201);
    }

    public function update(Request $request, Workspace $workspace, ContactGroup $contactGroup)
    {
        $this->authorize('update', $workspace);
        $this->assertOwned($workspace, $contactGroup);

        $name = $this->validatedName($request, $workspace, $contactGroup);

        DB::transaction(function () use ($contactGroup, $name, $request, $workspace) {
            $contactGroup->update(['name' => $name]);
            $this->syncContacts($contactGroup, $request, $workspace);
        });

        return response()->json($contactGroup->loadCount('contacts'));
    }

    public function destroy(Request $request, Workspace $workspace, ContactGroup $contactGroup)
    {
        $this->authorize('update', $workspace);
        $this->assertOwned($workspace, $contactGroup);

        // The group goes; its members do not. Deleting "2025 suppliers" must
        // not delete the suppliers, who are almost certainly in other groups
        // and on other documents.
        $contactGroup->delete();

        return response()->json(['message' => trans('messages.contacts.group_deleted')]);
    }

    private function validatedName(Request $request, Workspace $workspace, ?ContactGroup $group = null): string
    {
        return $request->validate([
            'name' => [
                'required',
                'string',
                'max:120',
                // Two groups with one name is a trap at send time, when the
                // owner picks from a dropdown showing the same label twice.
                Rule::unique('contact_groups', 'name')
                    ->where('workspace_id', $workspace->id)
                    ->ignore($group?->id),
            ],
        ])['name'];
    }

    /**
     * Membership supplied alongside the name.
     *
     * A group is almost always created *from* a set of people already in
     * front of the user — the recipients they just picked for a send. Making
     * them create the empty group and then re-open every contact to file it
     * there is how "save this list" turns into forty clicks.
     */
    private function syncContacts(ContactGroup $group, Request $request, Workspace $workspace): void
    {
        if (! $request->has('contact_ids')) {
            return;
        }

        $request->validate([
            'contact_ids' => ['array', 'max:5000'],
            'contact_ids.*' => ['integer'],
        ]);

        // Re-scoped to the workspace before syncing: an id from elsewhere
        // would otherwise pull another team's contact into this group.
        $contactIds = Contact::forWorkspace($workspace->id)
            ->whereIn('id', (array) $request->input('contact_ids', []))
            ->pluck('id');

        $group->contacts()->sync($contactIds);
    }

    private function assertOwned(Workspace $workspace, ContactGroup $group): void
    {
        abort_if($group->workspace_id !== $workspace->id, 404);
    }
}
