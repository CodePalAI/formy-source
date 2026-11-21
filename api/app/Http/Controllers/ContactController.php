<?php

namespace App\Http\Controllers;

use App\Models\Contact;
use App\Models\ContactGroup;
use App\Models\Forms\FormSubmissionParticipant;
use App\Models\Workspace;
use App\Services\Contacts\ContactImporter;
use App\Services\Messaging\PhoneNumber;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;
use Symfony\Component\HttpFoundation\StreamedResponse;

/**
 * The workspace address book.
 *
 * Exists so a signing round can be addressed to people rather than to retyped
 * strings. Retyping is where typos enter, and a mistyped address in a signing
 * chain does not fail loudly — it produces a document that sits unread while
 * everyone believes it was delivered.
 */
class ContactController extends Controller
{
    /** Columns a user may order the book by. Never taken from input directly. */
    private const SORTABLE = ['name', 'email', 'company', 'created_at'];

    public function index(Request $request, Workspace $workspace)
    {
        $this->authorize('view', $workspace);

        $contacts = $this->filtered($request, $workspace, $this->filterGroupId($request, 'group_id'))
            // Group membership is shown on every row, so loading it lazily
            // would be one query per contact — the classic list-view N+1.
            ->with('groups:id,name')
            ->paginate(min(100, max(1, (int) $request->query('per_page', 25))));

        return response()->json($contacts);
    }

    /**
     * One contact, with what has actually happened to them.
     *
     * The history is read from participant rows rather than from anything on
     * the contact itself, because the contact is the mutable address and the
     * participants are the evidence. Matching is on the address as it stands
     * now: someone who corrects a typo should see that person's history appear,
     * and someone who repoints an entry at a new address should stop seeing the
     * old one's.
     */
    public function show(Request $request, Workspace $workspace, Contact $contact)
    {
        $this->authorize('view', $workspace);
        $this->assertOwned($workspace, $contact);

        $activity = FormSubmissionParticipant::query()
            ->where('email', $contact->email)
            // Scoped through the submission's form: the same address in another
            // workspace is a different relationship and none of this one's
            // business.
            ->whereHas('submission.form', fn (Builder $query) => $query->where('workspace_id', $workspace->id))
            ->with('submission.form:id,title,slug')
            ->latest('id')
            ->limit(25)
            ->get()
            ->map(fn (FormSubmissionParticipant $participant) => [
                'id' => $participant->id,
                'status' => $participant->status,
                'decision' => $participant->decision,
                'form_title' => $participant->submission?->form?->title,
                'submission_id' => $participant->form_submission_id,
                'invited_at' => $participant->invited_at,
                'completed_at' => $participant->completed_at,
                'created_at' => $participant->created_at,
            ]);

        return response()->json([
            'contact' => $contact->load('groups:id,name'),
            'activity' => $activity,
            'has_usable_phone' => $contact->hasUsablePhone(),
        ]);
    }

    public function store(Request $request, Workspace $workspace)
    {
        $this->authorize('update', $workspace);

        $data = $this->validated($request, $workspace);

        // Upsert rather than reject. Someone adding a contact that already
        // exists means "make sure this person is in the book", and an error
        // telling them it is already there is a dead end they have to resolve
        // by searching for it themselves.
        $contact = Contact::updateOrCreate(
            ['workspace_id' => $workspace->id, 'email' => mb_strtolower(trim($data['email']))],
            array_merge($data, ['workspace_id' => $workspace->id]),
        );

        $this->syncGroups($contact, $request, $workspace);

        return response()->json($contact->fresh('groups'), 201);
    }

    public function update(Request $request, Workspace $workspace, Contact $contact)
    {
        $this->authorize('update', $workspace);
        $this->assertOwned($workspace, $contact);

        $contact->update($this->validated($request, $workspace, $contact));
        $this->syncGroups($contact, $request, $workspace);

        return response()->json($contact->fresh('groups'));
    }

    public function destroy(Request $request, Workspace $workspace, Contact $contact)
    {
        $this->authorize('update', $workspace);
        $this->assertOwned($workspace, $contact);

        // Only the address book entry goes. Participant rows are evidence of
        // who was asked to sign what, and deleting a contact must not erase
        // the record of a document they signed last year.
        $contact->delete();

        return response()->json(['message' => trans('messages.contacts.deleted')]);
    }

    /**
     * Act on many contacts at once.
     *
     * Accepts either explicit ids or `all`, which means "everything currently
     * matching the filters" — including the pages the user never scrolled to.
     * That distinction has to be explicit and server-side: a client that sends
     * the 25 ids it can see, when the user asked to delete all 900 search
     * results, is a silent partial failure the user will not notice for weeks.
     */
    public function bulk(Request $request, Workspace $workspace)
    {
        $this->authorize('update', $workspace);

        $data = $request->validate([
            'action' => ['required', 'in:delete,add_group,remove_group'],
            'ids' => ['required_without:all', 'array', 'max:1000'],
            'ids.*' => ['integer'],
            'all' => ['boolean'],
            'group_id' => ['required_if:action,add_group,remove_group', 'integer'],
            // Repeated so "select all matching" acts on the list the user was
            // actually looking at rather than the whole book.
            'search' => ['nullable', 'string', 'max:255'],
            'filter_group_id' => ['nullable', 'integer'],
        ]);

        $query = $request->boolean('all')
            ? $this->filtered($request, $workspace, $this->filterGroupId($request, 'filter_group_id'))
            : Contact::forWorkspace($workspace->id)->whereIn('id', $data['ids'] ?? []);

        if ($data['action'] === 'delete') {
            $ids = $query->pluck('id');

            // Re-scoped to the workspace even though the ids came from a
            // scoped query. A mass delete is the one place where belt and
            // braces is cheaper than the incident.
            Contact::forWorkspace($workspace->id)->whereIn('id', $ids)->delete();

            return response()->json(['affected' => $ids->count()]);
        }

        $group = ContactGroup::forWorkspace($workspace->id)->find($data['group_id']);

        abort_if($group === null, 404);

        $ids = $query->pluck('id');

        $data['action'] === 'add_group'
            // Without detaching, so adding a search result to "HR" does not
            // remove those people from every other group they are in.
            ? $group->contacts()->syncWithoutDetaching($ids)
            : $group->contacts()->detach($ids);

        return response()->json(['affected' => $ids->count()]);
    }

    /**
     * Load an address book from a spreadsheet.
     *
     * Rows arrive already mapped to field names. Which column holds the email
     * is a judgement the user makes by looking at their own file, so it is
     * settled in the browser where they can see the effect immediately, rather
     * than through a guess-and-retry loop against the server.
     */
    public function import(Request $request, Workspace $workspace, ContactImporter $importer)
    {
        $this->authorize('update', $workspace);

        $data = $request->validate([
            'rows' => ['required', 'array', 'max:' . ContactImporter::MAX_ROWS],
            'rows.*' => ['array'],
            'group_ids' => ['nullable', 'array'],
            'group_ids.*' => ['integer'],
            'strategy' => ['nullable', Rule::in(ContactImporter::STRATEGIES)],
        ]);

        $result = $importer->import(
            $workspace,
            $data['rows'],
            $data['group_ids'] ?? [],
            $data['strategy'] ?? ContactImporter::STRATEGY_UPDATE,
        );

        return response()->json($result);
    }

    /**
     * The current view, as a spreadsheet.
     *
     * Headers are the importer's own field names rather than translated
     * labels, so a book can be exported, corrected in Excel and imported
     * straight back without the user re-doing the column mapping. Streamed
     * because an address book is the one list here that grows without bound.
     */
    public function export(Request $request, Workspace $workspace): StreamedResponse
    {
        $this->authorize('view', $workspace);

        // A selection narrows the current view rather than replacing it. The
        // ticked rows came out of that view in the first place, so this cannot
        // widen the export, and it keeps one definition of "the current view".
        $ids = collect((array) $request->input('ids', []))
            ->filter(fn ($id) => is_numeric($id))
            ->map(fn ($id) => (int) $id)
            ->take(1000)
            ->all();

        $query = $this->filtered($request, $workspace, $this->filterGroupId($request, 'group_id'))
            ->with('groups:id,name')
            ->when($ids !== [], fn (Builder $inner) => $inner->whereIn('id', $ids));

        $filename = 'contacts-' . now()->format('Y-m-d') . '.csv';

        return response()->streamDownload(function () use ($query) {
            $handle = fopen('php://output', 'w');

            // Excel reads a BOM-less UTF-8 file as the local ANSI codepage,
            // which turns every Hebrew name into mojibake. This one sequence is
            // the difference between a usable export and a support ticket.
            fwrite($handle, "\u{FEFF}");

            fputcsv($handle, array_merge(ContactImporter::FIELDS, ['groups']));

            $query->chunk(500, function ($contacts) use ($handle) {
                foreach ($contacts as $contact) {
                    fputcsv($handle, [
                        self::csvSafe($contact->name),
                        self::csvSafe($contact->email),
                        // Prefixed so a spreadsheet keeps "+972…" as text
                        // instead of evaluating it as a formula and showing
                        // the user a number that cannot be dialled.
                        $contact->phone === null ? '' : "\u{200E}" . $contact->phone,
                        self::csvSafe($contact->company),
                        self::csvSafe($contact->notes),
                        $contact->locale,
                        self::csvSafe($contact->groups->pluck('name')->implode('; ')),
                    ]);
                }
            });

            fclose($handle);
        }, $filename, [
            'Content-Type' => 'text/csv; charset=UTF-8',
        ]);
    }

    /**
     * The list as the user currently sees it: search, group, order.
     *
     * Shared by index, export and "select all matching" so the three can never
     * drift. A bulk delete acting on a different set than the one on screen is
     * the single most destructive bug this feature could have.
     *
     * Reads through `input()` rather than `query()` for that reason: index and
     * export carry their filters in the query string, bulk carries the same
     * filters in a JSON body, and a helper that could only see one of the two
     * would quietly ignore the search term on the destructive path.
     *
     * The group filter is passed in rather than read here, because `bulk` uses
     * `group_id` for the group it is *writing to*. Reading it as a filter as
     * well narrowed "add everyone matching to Suppliers" down to the people
     * already in Suppliers — a no-op reported as a success.
     *
     * Defuse a value that a spreadsheet would treat as a formula.
     *
     * A contact named `=cmd|'/c calc'!A1` is inert in this app and executes on
     * open in Excel. Anyone who can add a contact can write that name, and an
     * imported third-party list is the likeliest way it arrives — so the
     * export, which an admin opens locally, is where it has to be stopped.
     *
     * A leading apostrophe is the conventional fix: Excel reads it as "treat
     * the rest as text" and does not display it.
     */
    private static function csvSafe(?string $value): string
    {
        if ($value === null || $value === '') {
            return '';
        }

        return str_contains("=+-@\t\r", substr($value, 0, 1)) ? "'" . $value : $value;
    }

    /**
     * The group the user is filtering the list *by*, as an int or null.
     *
     * Named so the caller has to say which key it means, because `bulk` reads
     * one key for the filter and a different one for the group it writes to.
     */
    private function filterGroupId(Request $request, string $key): ?int
    {
        $value = $request->input($key);

        return is_numeric($value) ? (int) $value : null;
    }

    /**
     * @return Builder<Contact>
     */
    private function filtered(Request $request, Workspace $workspace, ?int $groupId): Builder
    {
        $sort = in_array($request->input('sort'), self::SORTABLE, true)
            ? $request->input('sort')
            : 'name';

        $direction = $request->input('direction') === 'desc' ? 'desc' : 'asc';

        return Contact::forWorkspace($workspace->id)
            ->search($request->input('search'))
            ->when($groupId, fn (Builder $query, $id) => $query->whereHas(
                'groups',
                fn (Builder $inner) => $inner->where('contact_groups.id', $id)
            ))
            ->orderBy($sort, $direction)
            // A stable tie-break. Without one, two contacts with no name swap
            // places between pages and the same person can appear twice or not
            // at all while paging.
            ->orderBy('id');
    }

    /**
     * @return array<string,mixed>
     */
    private function validated(Request $request, Workspace $workspace, ?Contact $contact = null): array
    {
        $data = $request->validate([
            'email' => [
                $contact ? 'sometimes' : 'required',
                'email:filter',
                'max:255',
                // Uniqueness is enforced only when editing an existing
                // contact, where changing an address to collide with another
                // row genuinely is an error and would merge two people.
                //
                // On create the duplicate is handled by upsert instead: "add
                // this person" means "make sure they are in the book", and
                // rejecting it would be a dead end the user has to resolve by
                // searching for a contact they already tried to add.
                ...($contact
                    ? [Rule::unique('contacts', 'email')
                        ->where('workspace_id', $workspace->id)
                        ->ignore($contact->id)]
                    : []),
            ],
            'name' => ['nullable', 'string', 'max:255'],
            'phone' => ['nullable', 'string', 'max:32'],
            'company' => ['nullable', 'string', 'max:255'],
            'locale' => ['nullable', 'string', 'in:he,en'],
            'notes' => ['nullable', 'string', 'max:2000'],
            'group_ids' => ['nullable', 'array'],
            'group_ids.*' => ['integer'],
        ]);

        // A number that cannot be dialled is rejected here rather than stored
        // and discovered at send time — but only when one was supplied at all,
        // since a contact with no phone is perfectly ordinary.
        if (filled($data['phone'] ?? null) && ! PhoneNumber::isValid($data['phone'])) {
            abort(422, trans('messages.contacts.invalid_phone'));
        }

        unset($data['group_ids']);

        return $data;
    }

    private function syncGroups(Contact $contact, Request $request, Workspace $workspace): void
    {
        if (! $request->has('group_ids')) {
            return;
        }

        // Scoped to the workspace before syncing: an id from another
        // workspace would otherwise silently join this contact to a group
        // its owner cannot see.
        $groupIds = ContactGroup::forWorkspace($workspace->id)
            ->whereIn('id', (array) $request->input('group_ids', []))
            ->pluck('id');

        $contact->groups()->sync($groupIds);
    }

    private function assertOwned(Workspace $workspace, Contact $contact): void
    {
        abort_if($contact->workspace_id !== $workspace->id, 404);
    }
}
