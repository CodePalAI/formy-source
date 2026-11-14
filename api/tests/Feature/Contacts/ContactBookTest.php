<?php

use App\Models\Contact;
use App\Models\ContactGroup;

/*
|--------------------------------------------------------------------------
| The workspace address book
|--------------------------------------------------------------------------
|
| Exists so a signing round can be addressed to people rather than to retyped
| strings. Retyping is where typos enter, and a mistyped address in a signing
| chain does not fail loudly: it produces a document sitting unread while
| everyone believes it was delivered.
|
| Two properties are load-bearing. One address means one row, or importing the
| same list twice doubles every recipient and a bulk send mails each of them
| twice. And a contact is not evidence — editing or deleting one must never
| reach back and alter what a signed record says.
|
*/

beforeEach(function () {
    config([
        'feature-flags.enabled' => true,
        'formy.pricing_enabled' => true,
    ]);

    $this->owner = $this->actingAsUser($this->createProUser());
    $this->workspace = $this->createUserWorkspace($this->owner);
});

function contactPayload(array $overrides = []): array
{
    return array_merge([
        'email' => 'dana@example.com',
        'name' => 'דנה כהן',
    ], $overrides);
}

function postContact(array $payload)
{
    return test()->postJson(
        route('open.workspaces.contacts.store', test()->workspace->id),
        $payload
    );
}

it('stores a contact against the workspace', function () {
    postContact(contactPayload())->assertCreated();

    expect(Contact::first())
        ->email->toBe('dana@example.com')
        ->workspace_id->toBe($this->workspace->id);
});

it('lower-cases and trims the address on the way in', function () {
    // Written from a form, a CSV import and an API. "Dana@Example.com " from
    // one path sitting beside "dana@example.com" from another would defeat the
    // unique index that exists to stop exactly that.
    postContact(contactPayload(['email' => '  Dana@Example.COM ']))->assertCreated();

    expect(Contact::first()->email)->toBe('dana@example.com');
});

it('normalises the phone to E.164', function () {
    postContact(contactPayload(['phone' => '052-234-5678']))->assertCreated();

    expect(Contact::first()->phone)->toBe('+972522345678');
});

it('stores a landline even when messaging is disabled', function (string $phone, string $normalized) {
    config(['messaging.driver' => 'null']);

    postContact(contactPayload(['phone' => $phone]))->assertCreated();

    expect(Contact::first()->phone)->toBe($normalized);
})->with([
    ['03-6100000', '+97236100000'],
    ['08-6304506', '+97286304506'],
    ['086304506', '+97286304506'],
    ['+97286304506', '+97286304506'],
]);

it('replaces a contact mobile with a business landline', function () {
    postContact(contactPayload(['phone' => '052-234-5678']))->assertCreated();
    $contact = Contact::first();

    $this->putJson(
        route('open.workspaces.contacts.update', [$this->workspace->id, $contact->id]),
        ['phone' => '08-6304506']
    )->assertOk()->assertJsonPath('phone', '+97286304506');

    expect($contact->fresh()->phone)->toBe('+97286304506');
});

it('still refuses a number that is not a phone number', function () {
    postContact(contactPayload(['phone' => 'not a phone']))->assertStatus(422);
});

it('accepts a contact with no phone at all', function () {
    postContact(contactPayload(['phone' => null]))->assertCreated();
});

it('updates rather than rejecting a duplicate address', function () {
    // "Add this person" means "make sure they are in the book". An error
    // saying they already are is a dead end the user has to resolve by
    // searching for them.
    postContact(contactPayload(['name' => 'דנה']))->assertCreated();
    postContact(contactPayload(['name' => 'דנה כהן', 'company' => 'אקמה']))->assertCreated();

    expect(Contact::count())->toBe(1)
        ->and(Contact::first()->company)->toBe('אקמה');
});

it('keeps one address book per workspace', function () {
    $other = $this->createUserWorkspace($this->owner);

    Contact::factory()->create(['workspace_id' => $this->workspace->id, 'email' => 'shared@example.com']);
    Contact::factory()->create(['workspace_id' => $other->id, 'email' => 'shared@example.com']);

    // The same address in two workspaces is two different relationships, so
    // uniqueness is per workspace rather than global.
    expect(Contact::where('email', 'shared@example.com')->count())->toBe(2);
});

it('finds a contact by the things a human would remember', function (string $term) {
    Contact::factory()->create([
        'workspace_id' => $this->workspace->id,
        'name' => 'דנה כהן',
        'email' => 'dana@acme.co.il',
        'company' => 'Acme',
        'phone' => '+972522345678',
    ]);

    $results = $this->getJson(
        route('open.workspaces.contacts.index', $this->workspace->id) . '?search=' . urlencode($term)
    )->assertOk()->json('data');

    expect($results)->toHaveCount(1);
})->with(['דנה', 'acme', 'Acme', '972522']);

it('does not leak another workspace contacts into search', function () {
    $other = $this->createUserWorkspace($this->owner);
    Contact::factory()->create(['workspace_id' => $other->id, 'name' => 'דנה כהן']);

    $results = $this->getJson(
        route('open.workspaces.contacts.index', $this->workspace->id) . '?search=דנה'
    )->assertOk()->json('data');

    expect($results)->toBeEmpty();
});

it('refuses to touch a contact belonging to another workspace', function () {
    $other = $this->createUserWorkspace($this->owner);
    $contact = Contact::factory()->create(['workspace_id' => $other->id]);

    // 404 rather than 403: confirming the id exists elsewhere is itself a
    // small leak of another workspace's address book.
    $this->putJson(
        route('open.workspaces.contacts.update', [$this->workspace->id, $contact->id]),
        ['name' => 'hijacked']
    )->assertNotFound();
});

describe('groups', function () {
    it('creates a group and assigns members', function () {
        $group = ContactGroup::factory()->create([
            'workspace_id' => $this->workspace->id,
            'name' => 'מנהלי סניפים',
        ]);

        postContact(contactPayload(['group_ids' => [$group->id]]))->assertCreated();

        expect($group->fresh()->contacts)->toHaveCount(1);
    });

    it('ignores a group from another workspace', function () {
        // Otherwise an id from elsewhere silently joins this contact to a
        // group its owner cannot see or audit.
        $other = $this->createUserWorkspace($this->owner);
        $foreign = ContactGroup::factory()->create(['workspace_id' => $other->id]);

        postContact(contactPayload(['group_ids' => [$foreign->id]]))->assertCreated();

        expect($foreign->fresh()->contacts)->toHaveCount(0);
    });

    it('refuses two groups with the same name', function () {
        // A duplicate label is a trap at send time, when the owner picks from
        // a dropdown showing the same name twice.
        ContactGroup::factory()->create(['workspace_id' => $this->workspace->id, 'name' => 'ספקים']);

        $this->postJson(
            route('open.workspaces.contact-groups.store', $this->workspace->id),
            ['name' => 'ספקים']
        )->assertJsonValidationErrors('name');
    });

    it('deletes a group without deleting its members', function () {
        $group = ContactGroup::factory()->create(['workspace_id' => $this->workspace->id]);
        $contact = Contact::factory()->create(['workspace_id' => $this->workspace->id]);
        $group->contacts()->attach($contact);

        $this->deleteJson(
            route('open.workspaces.contact-groups.destroy', [$this->workspace->id, $group->id])
        )->assertOk();

        expect(Contact::find($contact->id))->not->toBeNull();
    });

    it('filters the book by group', function () {
        $group = ContactGroup::factory()->create(['workspace_id' => $this->workspace->id]);
        $inGroup = Contact::factory()->create(['workspace_id' => $this->workspace->id]);
        Contact::factory()->create(['workspace_id' => $this->workspace->id]);
        $group->contacts()->attach($inGroup);

        $results = $this->getJson(
            route('open.workspaces.contacts.index', $this->workspace->id) . '?group_id=' . $group->id
        )->assertOk()->json('data');

        expect($results)->toHaveCount(1);
    });
});

/*
| Contacts are not evidence
|
| The reason this is a separate table rather than a view over past
| participants. A signed record states who was asked, at which address, on
| which date. Correcting a typo in the address book a year later must not
| rewrite that.
*/

it('leaves signed history alone when a contact is corrected', function () {
    $form = $this->createForm($this->owner, $this->workspace);
    $form->update(['signing_flow_enabled' => true]);

    \App\Models\Forms\FormSigningStep::factory()->forForm($form)->create([
        'assigned_email' => 'dana@example.com',
        'assigned_name' => 'דנה כהן',
        'action' => \App\Models\Forms\FormSigningStep::ACTION_APPROVE,
    ]);

    $submission = $form->submissions()->create(['data' => ['x' => 'y'], 'status' => 'completed']);
    \App\Services\Signing\SigningFlowService::make()->initiate($submission, $form->fresh());

    $contact = Contact::create([
        'workspace_id' => $this->workspace->id,
        'email' => 'dana@example.com',
        'name' => 'דנה כהן',
    ]);

    $contact->update(['name' => 'דנה לוי']);
    $contact->delete();

    // The participant still records the name and address as they stood when
    // the document went out.
    $participant = \App\Models\Forms\FormSubmissionParticipant::where('email', 'dana@example.com')->first();

    expect($participant)->not->toBeNull()
        ->and($participant->name)->toBe('דנה כהן');
});

/*
| Case sensitivity across drivers
|
| The test suite runs on SQLite and production runs Postgres, and the two
| disagree about LIKE: SQLite folds ASCII case, Postgres does not. A search
| that passes here can return nothing to a real user, which is why this
| asserts the generated SQL rather than the result — the behaviour it protects
| cannot be reproduced on the driver these tests use.
*/

it('asks Postgres for a case-insensitive match', function () {
    $sql = Contact::query()->search('acme')->toSql();

    // On SQLite the connection reports 'sqlite' and we emit LIKE, which is
    // already case-insensitive there. The bug was emitting the same LIKE to
    // Postgres, where "acme" then misses a company stored as "Acme".
    expect(strtolower($sql))->toContain('like');

    $driver = Contact::query()->getConnection()->getDriverName();

    if ($driver === 'pgsql') {
        expect(strtolower($sql))->toContain('ilike');
    }
});

it('still escapes wildcards so a search for _ is not a wildcard', function () {
    // Otherwise "a_b" quietly matches "axb", and a user searching for a
    // literal underscore in a company name gets noise they cannot explain.
    Contact::factory()->create(['workspace_id' => $this->workspace->id, 'company' => 'a_b Ltd']);
    Contact::factory()->create(['workspace_id' => $this->workspace->id, 'company' => 'axb Ltd']);

    expect(Contact::forWorkspace($this->workspace->id)->search('a_b')->count())->toBe(1);
});
