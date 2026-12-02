<?php

use App\Models\Contact;
use App\Models\ContactGroup;
use App\Services\Contacts\ContactImporter;

/*
|--------------------------------------------------------------------------
| Loading, moving and taking out the address book in bulk
|--------------------------------------------------------------------------
|
| Everything here operates on lists rather than on one contact, which changes
| what a bug costs. A single-contact mistake is visible to the person who made
| it, in the field they are looking at. A mistake on the bulk path acts on rows
| nobody is looking at: an import that rejects a whole file over one typo, or a
| "select all matching" delete that ignores the search term and takes the book
| with it.
|
| So the properties asserted here are mostly about blast radius — a bad row
| fails alone, a destructive action sees exactly the list the user saw, and a
| workspace boundary holds on every one of these entry points too.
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

function importRows(array $rows, array $payload = [])
{
    return test()->postJson(
        route('open.workspaces.contacts.import', test()->workspace->id),
        array_merge(['rows' => $rows], $payload)
    );
}

function bulkAction(array $payload)
{
    return test()->postJson(
        route('open.workspaces.contacts.bulk', test()->workspace->id),
        $payload
    );
}

describe('import', function () {
    it('creates contacts from mapped rows', function () {
        importRows([
            ['_line' => 2, 'email' => 'dana@example.com', 'name' => 'דנה כהן', 'company' => 'אקמה'],
            ['_line' => 3, 'email' => 'ron@example.com', 'name' => 'רון לוי'],
        ])->assertOk()->assertJson(['created' => 2, 'updated' => 0]);

        expect(Contact::count())->toBe(2)
            ->and(Contact::where('email', 'dana@example.com')->first()->company)->toBe('אקמה');
    });

    it('normalises the address the same way the form does', function () {
        // Import and the add-contact form write to the same unique index. If
        // only one of them lower-cases, the same person lands twice.
        importRows([['email' => '  Dana@Example.COM ']])->assertOk();

        expect(Contact::first()->email)->toBe('dana@example.com');
    });

    it('fails a bad row without taking the file down with it', function () {
        // The alternative hands the user a 400-line spreadsheet and tells them
        // one line in it is wrong. Bisecting their own file is not a fix.
        $response = importRows([
            ['_line' => 2, 'email' => 'dana@example.com'],
            ['_line' => 3, 'email' => 'not-an-address'],
            ['_line' => 4, 'email' => ''],
            ['_line' => 5, 'email' => 'ron@example.com'],
        ])->assertOk();

        expect($response->json('created'))->toBe(2)
            ->and($response->json('failed'))->toHaveCount(2);

        // Addressed by the line in their spreadsheet, not our array offset.
        expect(collect($response->json('failed'))->pluck('line')->all())->toBe([3, 4])
            ->and(collect($response->json('failed'))->pluck('reason')->all())
            ->toBe(['email_invalid', 'email_missing']);
    });

    it('collapses a repeated address inside one file and says so', function () {
        // Left alone this writes the same row twice, the second silently
        // overwrites the first, and the reported "created" count is a lie.
        $response = importRows([
            ['_line' => 2, 'email' => 'dana@example.com', 'name' => 'דנה'],
            ['_line' => 3, 'email' => 'DANA@example.com', 'company' => 'אקמה'],
        ])->assertOk();

        expect($response->json('created'))->toBe(1)
            ->and($response->json('warnings.0.reason'))->toBe('duplicate_in_file');

        // The later row wins, because a correction is normally written
        // underneath the thing it corrects.
        expect(Contact::first())
            ->name->toBe('דנה')
            ->company->toBe('אקמה');
    });

    it('drops an unusable phone rather than the person attached to it', function () {
        // Losing a real contact over one bad cell in a column they may not have
        // meant to map at all is the worse outcome, so the row still imports.
        $response = importRows([
            ['_line' => 2, 'email' => 'dana@example.com', 'phone' => 'not a phone'],
        ])->assertOk();

        expect($response->json('created'))->toBe(1)
            ->and($response->json('warnings.0.reason'))->toBe('phone_unusable')
            ->and(Contact::first()->phone)->toBeNull();
    });

    it('imports a landline instead of discarding it', function () {
        importRows([['email' => 'dana@example.com', 'phone' => '08-6304506']])
            ->assertOk()
            ->assertJsonPath('warnings', []);

        expect(Contact::first()->phone)->toBe('+97286304506');
    });

    it('keeps a phone that can actually receive a message', function () {
        importRows([['email' => 'dana@example.com', 'phone' => '052-234-5678']])->assertOk();

        expect(Contact::first()->phone)->toBe('+972522345678');
    });

    it('overwrites an existing contact under the update strategy', function () {
        Contact::factory()->create([
            'workspace_id' => $this->workspace->id,
            'email' => 'dana@example.com',
            'name' => 'דנה',
            'company' => 'ישן',
        ]);

        importRows(
            [['email' => 'dana@example.com', 'company' => 'חדש']],
            ['strategy' => ContactImporter::STRATEGY_UPDATE]
        )->assertOk()->assertJson(['created' => 0, 'updated' => 1]);

        expect(Contact::first())
            ->company->toBe('חדש')
            // Untouched: the sheet did not carry a name, and an absent column
            // is not an instruction to blank the field.
            ->name->toBe('דנה');
    });

    it('writes only into empty fields under the fill strategy', function () {
        Contact::factory()->create([
            'workspace_id' => $this->workspace->id,
            'email' => 'dana@example.com',
            'name' => 'דנה',
            'company' => null,
        ]);

        importRows(
            [['email' => 'dana@example.com', 'name' => 'מישהו אחר', 'company' => 'אקמה']],
            ['strategy' => ContactImporter::STRATEGY_FILL]
        )->assertOk()->assertJson(['updated' => 1]);

        expect(Contact::first())
            ->name->toBe('דנה')
            ->company->toBe('אקמה');
    });

    // A fill-strategy row that has nothing to fill writes nothing, and counting
    // it as an update told the user hundreds of contacts had changed when the
    // database was never touched. It is the same outcome as a skip, so it is
    // reported as one.
    it('counts a fill-strategy row with nothing to fill as skipped', function () {
        Contact::factory()->create([
            'workspace_id' => $this->workspace->id,
            'email' => 'dana@example.com',
            'name' => 'דנה',
            'company' => 'אקמה',
            'phone' => '+972522345678',
        ]);

        importRows(
            [['email' => 'dana@example.com', 'name' => 'מישהו אחר', 'company' => 'אחרת']],
            ['strategy' => ContactImporter::STRATEGY_FILL]
        )->assertOk()->assertJson(['created' => 0, 'updated' => 0, 'skipped' => 1]);

        expect(Contact::first())
            ->name->toBe('דנה')
            ->company->toBe('אקמה');
    });

    it('leaves an existing contact alone under the skip strategy', function () {
        Contact::factory()->create([
            'workspace_id' => $this->workspace->id,
            'email' => 'dana@example.com',
            'name' => 'דנה',
        ]);

        importRows(
            [['email' => 'dana@example.com', 'name' => 'מישהו אחר']],
            ['strategy' => ContactImporter::STRATEGY_SKIP]
        )->assertOk()->assertJson(['created' => 0, 'updated' => 0, 'skipped' => 1]);

        expect(Contact::first()->name)->toBe('דנה');
    });

    it('still adds a skipped contact to the requested group', function () {
        // "Do not touch their details" is not "leave half of them out of the
        // group I am building".
        $group = ContactGroup::factory()->create(['workspace_id' => $this->workspace->id]);
        $existing = Contact::factory()->create([
            'workspace_id' => $this->workspace->id,
            'email' => 'dana@example.com',
        ]);

        importRows(
            [['email' => 'dana@example.com']],
            ['group_ids' => [$group->id], 'strategy' => ContactImporter::STRATEGY_SKIP]
        )->assertOk();

        expect($group->fresh()->contacts->pluck('id')->all())->toBe([$existing->id]);
    });

    it('adds everyone in the file to the chosen group', function () {
        $group = ContactGroup::factory()->create(['workspace_id' => $this->workspace->id]);

        importRows(
            [['email' => 'dana@example.com'], ['email' => 'ron@example.com']],
            ['group_ids' => [$group->id]]
        )->assertOk();

        expect($group->fresh()->contacts)->toHaveCount(2);
    });

    it('does not join contacts to a group from another workspace', function () {
        $other = $this->createUserWorkspace($this->owner);
        $foreign = ContactGroup::factory()->create(['workspace_id' => $other->id]);

        importRows([['email' => 'dana@example.com']], ['group_ids' => [$foreign->id]])->assertOk();

        expect($foreign->fresh()->contacts)->toHaveCount(0);
    });

    it('refuses more rows than one request should commit to', function () {
        // Not a cap on how much can be imported — the client chunks — but on
        // how long one transaction may stay open before the request times out
        // and rolls back work the user watched succeed.
        $rows = array_map(
            fn (int $index) => ['email' => "person{$index}@example.com"],
            range(1, ContactImporter::MAX_ROWS + 1)
        );

        importRows($rows)->assertJsonValidationErrors('rows');
    });

    it('ignores a language it does not speak instead of storing it', function () {
        importRows([['email' => 'dana@example.com', 'locale' => 'fr']])->assertOk();

        expect(Contact::first()->locale)->toBeNull();
    });

    it('imports into the workspace being addressed, not another', function () {
        $other = $this->createUserWorkspace($this->owner);

        $this->postJson(
            route('open.workspaces.contacts.import', $other->id),
            ['rows' => [['email' => 'dana@example.com']]]
        )->assertOk();

        expect(Contact::first()->workspace_id)->toBe($other->id);
    });
});

describe('bulk actions', function () {
    it('deletes the contacts it was handed', function () {
        $doomed = Contact::factory()->count(2)->create(['workspace_id' => $this->workspace->id]);
        $spared = Contact::factory()->create(['workspace_id' => $this->workspace->id]);

        bulkAction(['action' => 'delete', 'ids' => $doomed->pluck('id')->all()])
            ->assertOk()
            ->assertJson(['affected' => 2]);

        expect(Contact::pluck('id')->all())->toBe([$spared->id]);
    });

    it('honours the search term when deleting everything matching', function () {
        // The whole point of this test. "Select all 900 results" must act on
        // the 900 the user was looking at — a filter dropped on the way to the
        // destructive path takes the entire address book instead.
        Contact::factory()->create(['workspace_id' => $this->workspace->id, 'company' => 'Acme']);
        Contact::factory()->create(['workspace_id' => $this->workspace->id, 'company' => 'Acme']);
        $unrelated = Contact::factory()->create(['workspace_id' => $this->workspace->id, 'company' => 'Globex']);

        bulkAction(['action' => 'delete', 'all' => true, 'search' => 'Acme'])
            ->assertOk()
            ->assertJson(['affected' => 2]);

        expect(Contact::pluck('id')->all())->toBe([$unrelated->id]);
    });

    it('honours the group filter when deleting everything matching', function () {
        $group = ContactGroup::factory()->create(['workspace_id' => $this->workspace->id]);
        $inGroup = Contact::factory()->create(['workspace_id' => $this->workspace->id]);
        $outside = Contact::factory()->create(['workspace_id' => $this->workspace->id]);
        $group->contacts()->attach($inGroup);

        bulkAction(['action' => 'delete', 'all' => true, 'filter_group_id' => $group->id])
            ->assertOk()
            ->assertJson(['affected' => 1]);

        expect(Contact::pluck('id')->all())->toBe([$outside->id]);
    });

    it('will not delete a contact belonging to another workspace', function () {
        $other = $this->createUserWorkspace($this->owner);
        $foreign = Contact::factory()->create(['workspace_id' => $other->id]);

        bulkAction(['action' => 'delete', 'ids' => [$foreign->id]])
            ->assertOk()
            ->assertJson(['affected' => 0]);

        expect(Contact::find($foreign->id))->not->toBeNull();
    });

    it('adds the selection to a group', function () {
        $group = ContactGroup::factory()->create(['workspace_id' => $this->workspace->id]);
        $contacts = Contact::factory()->count(2)->create(['workspace_id' => $this->workspace->id]);

        bulkAction([
            'action' => 'add_group',
            'ids' => $contacts->pluck('id')->all(),
            'group_id' => $group->id,
        ])->assertOk()->assertJson(['affected' => 2]);

        expect($group->fresh()->contacts)->toHaveCount(2);
    });

    it('leaves other group memberships in place when adding to one', function () {
        // Attaching a search result to "HR" must not quietly remove those
        // people from every other list they are on.
        $hr = ContactGroup::factory()->create(['workspace_id' => $this->workspace->id]);
        $suppliers = ContactGroup::factory()->create(['workspace_id' => $this->workspace->id]);
        $contact = Contact::factory()->create(['workspace_id' => $this->workspace->id]);
        $suppliers->contacts()->attach($contact);

        bulkAction(['action' => 'add_group', 'ids' => [$contact->id], 'group_id' => $hr->id])->assertOk();

        expect($contact->fresh()->groups->pluck('id')->sort()->values()->all())
            ->toBe([$hr->id, $suppliers->id]);
    });

    it('removes the selection from a group without deleting anyone', function () {
        $group = ContactGroup::factory()->create(['workspace_id' => $this->workspace->id]);
        $contact = Contact::factory()->create(['workspace_id' => $this->workspace->id]);
        $group->contacts()->attach($contact);

        bulkAction(['action' => 'remove_group', 'ids' => [$contact->id], 'group_id' => $group->id])
            ->assertOk();

        expect($group->fresh()->contacts)->toHaveCount(0)
            ->and(Contact::find($contact->id))->not->toBeNull();
    });

    it('refuses a group from another workspace', function () {
        $other = $this->createUserWorkspace($this->owner);
        $foreign = ContactGroup::factory()->create(['workspace_id' => $other->id]);
        $contact = Contact::factory()->create(['workspace_id' => $this->workspace->id]);

        bulkAction(['action' => 'add_group', 'ids' => [$contact->id], 'group_id' => $foreign->id])
            ->assertNotFound();
    });

    it('demands a group for a group action', function () {
        $contact = Contact::factory()->create(['workspace_id' => $this->workspace->id]);

        bulkAction(['action' => 'add_group', 'ids' => [$contact->id]])
            ->assertJsonValidationErrors('group_id');
    });

    it('rejects an action it does not recognise', function () {
        bulkAction(['action' => 'merge', 'ids' => [1]])->assertJsonValidationErrors('action');
    });

    it('adds everyone matching to a group they are not already in', function () {
        // The regression this exists for: `group_id` is the group being
        // written to, and the view filter arrives as `filter_group_id`. A
        // shared filter helper that fell back to `group_id` narrowed the set
        // to the people already in the target group, so the action was a
        // no-op that reported the membership count back as a success.
        $hr = ContactGroup::factory()->create(['workspace_id' => $this->workspace->id]);
        Contact::factory()->count(3)->create(['workspace_id' => $this->workspace->id]);

        bulkAction([
            'action' => 'add_group',
            'all' => true,
            'group_id' => $hr->id,
        ])->assertOk()->assertJson(['affected' => 3]);

        expect($hr->fresh()->contacts)->toHaveCount(3);
    });

    it('honours the view filter, not the target group, when adding all matching', function () {
        $suppliers = ContactGroup::factory()->create(['workspace_id' => $this->workspace->id]);
        $hr = ContactGroup::factory()->create(['workspace_id' => $this->workspace->id]);

        $inView = Contact::factory()->create(['workspace_id' => $this->workspace->id]);
        $outOfView = Contact::factory()->create(['workspace_id' => $this->workspace->id]);
        $suppliers->contacts()->attach($inView);

        bulkAction([
            'action' => 'add_group',
            'all' => true,
            'group_id' => $hr->id,
            'filter_group_id' => $suppliers->id,
        ])->assertOk()->assertJson(['affected' => 1]);

        expect($hr->fresh()->contacts->pluck('id')->all())->toBe([$inView->id])
            ->and($outOfView->fresh()->groups)->toHaveCount(0);
    });

    it('removes everyone matching a search from a group', function () {
        $group = ContactGroup::factory()->create(['workspace_id' => $this->workspace->id]);
        $dana = Contact::factory()->create(['workspace_id' => $this->workspace->id, 'name' => 'דנה כהן']);
        $ron = Contact::factory()->create(['workspace_id' => $this->workspace->id, 'name' => 'רון לוי']);
        $group->contacts()->attach([$dana->id, $ron->id]);

        bulkAction([
            'action' => 'remove_group',
            'all' => true,
            'group_id' => $group->id,
            'search' => 'דנה',
        ])->assertOk()->assertJson(['affected' => 1]);

        expect($group->fresh()->contacts->pluck('id')->all())->toBe([$ron->id]);
    });
});

describe('export', function () {
    it('writes a BOM so Excel does not mangle Hebrew', function () {
        // Without it Excel reads UTF-8 as the local codepage and every Hebrew
        // name in the file arrives as mojibake.
        Contact::factory()->create(['workspace_id' => $this->workspace->id, 'name' => 'דנה כהן']);

        $csv = $this->get(route('open.workspaces.contacts.export', $this->workspace->id))
            ->assertOk()
            ->streamedContent();

        expect($csv)->toStartWith("\u{FEFF}")
            ->and($csv)->toContain('דנה כהן');
    });

    it('heads the file with the same field names the importer reads', function () {
        // So a book can be exported, corrected in Excel and imported straight
        // back without the user redoing the column mapping.
        $csv = $this->get(route('open.workspaces.contacts.export', $this->workspace->id))
            ->assertOk()
            ->streamedContent();

        $header = str_replace("\u{FEFF}", '', explode("\n", $csv)[0]);

        expect(trim($header))->toBe(implode(',', array_merge(ContactImporter::FIELDS, ['groups'])));
    });

    it('exports the filtered view rather than the whole book', function () {
        Contact::factory()->create(['workspace_id' => $this->workspace->id, 'company' => 'Acme']);
        Contact::factory()->create(['workspace_id' => $this->workspace->id, 'company' => 'Globex']);

        $csv = $this->get(
            route('open.workspaces.contacts.export', $this->workspace->id) . '?search=Acme'
        )->assertOk()->streamedContent();

        expect($csv)->toContain('Acme')->not->toContain('Globex');
    });

    it('keeps a phone number readable as text', function () {
        // Unprefixed, a spreadsheet evaluates "+972…" as a formula and shows
        // the user a number that cannot be dialled.
        Contact::factory()->create([
            'workspace_id' => $this->workspace->id,
            'phone' => '+972522345678',
        ]);

        $csv = $this->get(route('open.workspaces.contacts.export', $this->workspace->id))
            ->assertOk()
            ->streamedContent();

        expect($csv)->toContain("\u{200E}+972522345678");
    });

    it('does not export another workspace book', function () {
        $other = $this->createUserWorkspace($this->owner);
        Contact::factory()->create(['workspace_id' => $other->id, 'name' => 'סודי']);

        $csv = $this->get(route('open.workspaces.contacts.export', $this->workspace->id))
            ->assertOk()
            ->streamedContent();

        expect($csv)->not->toContain('סודי');
    });

    it('defuses a value a spreadsheet would run as a formula', function () {
        // Anyone who can add a contact can name one `=cmd|...`, and an
        // imported third-party list is the likeliest way it arrives. It is
        // inert in the app and executes when an admin opens the export.
        Contact::factory()->create([
            'workspace_id' => $this->workspace->id,
            'name' => '=cmd|\' /c calc\'!A1',
            'company' => '@SUM(1+1)',
            'notes' => '+972',
        ]);

        $csv = $this->get(route('open.workspaces.contacts.export', $this->workspace->id))
            ->assertOk()
            ->streamedContent();

        expect($csv)->toContain("'=cmd")
            ->and($csv)->toContain("'@SUM(1+1)")
            ->and($csv)->toContain("'+972")
            ->and($csv)->not->toContain(',=cmd');
    });

    it('leaves an ordinary value alone', function () {
        Contact::factory()->create([
            'workspace_id' => $this->workspace->id,
            'name' => 'דנה כהן',
            'company' => 'אקמה',
        ]);

        $csv = $this->get(route('open.workspaces.contacts.export', $this->workspace->id))
            ->assertOk()
            ->streamedContent();

        expect($csv)->toContain('דנה כהן')
            ->and($csv)->not->toContain("'דנה");
    });

    it('exports only the ticked rows when ids are given', function () {
        // A toolbar reading "3 selected" that hands back the whole book is
        // noticed after the file has been sent to somebody.
        $dana = Contact::factory()->create(['workspace_id' => $this->workspace->id, 'name' => 'דנה כהן']);
        Contact::factory()->create(['workspace_id' => $this->workspace->id, 'name' => 'רון לוי']);

        $csv = $this->get(
            route('open.workspaces.contacts.export', $this->workspace->id) . '?ids[]=' . $dana->id
        )->assertOk()->streamedContent();

        expect($csv)->toContain('דנה כהן')
            ->and($csv)->not->toContain('רון לוי');
    });

    it('cannot reach another workspace through the id list', function () {
        $other = $this->createUserWorkspace($this->owner);
        $foreign = Contact::factory()->create(['workspace_id' => $other->id, 'name' => 'זר']);
        Contact::factory()->create(['workspace_id' => $this->workspace->id, 'name' => 'דנה כהן']);

        $csv = $this->get(
            route('open.workspaces.contacts.export', $this->workspace->id) . '?ids[]=' . $foreign->id
        )->assertOk()->streamedContent();

        expect($csv)->not->toContain('זר');
    });
});

describe('single contact', function () {
    it('returns the contact with its groups', function () {
        $group = ContactGroup::factory()->create(['workspace_id' => $this->workspace->id, 'name' => 'ספקים']);
        $contact = Contact::factory()->create(['workspace_id' => $this->workspace->id]);
        $group->contacts()->attach($contact);

        $this->getJson(route('open.workspaces.contacts.show', [$this->workspace->id, $contact->id]))
            ->assertOk()
            ->assertJsonPath('contact.id', $contact->id)
            ->assertJsonPath('contact.groups.0.name', 'ספקים');
    });

    it('reports whether the number can actually be messaged', function () {
        $contact = Contact::factory()->create([
            'workspace_id' => $this->workspace->id,
            'phone' => '+972522345678',
        ]);

        $this->getJson(route('open.workspaces.contacts.show', [$this->workspace->id, $contact->id]))
            ->assertOk()
            ->assertJsonPath('has_usable_phone', true);
    });

    it('hides a contact belonging to another workspace', function () {
        $other = $this->createUserWorkspace($this->owner);
        $foreign = Contact::factory()->create(['workspace_id' => $other->id]);

        // 404 rather than 403: confirming the id exists elsewhere is itself a
        // small leak of another workspace's book.
        $this->getJson(route('open.workspaces.contacts.show', [$this->workspace->id, $foreign->id]))
            ->assertNotFound();
    });

    it('starts with an empty history for someone never sent a document', function () {
        $contact = Contact::factory()->create(['workspace_id' => $this->workspace->id]);

        $this->getJson(route('open.workspaces.contacts.show', [$this->workspace->id, $contact->id]))
            ->assertOk()
            ->assertJsonPath('activity', []);
    });
});

describe('ordering', function () {
    it('orders by a requested column', function () {
        Contact::factory()->create(['workspace_id' => $this->workspace->id, 'name' => 'ב']);
        Contact::factory()->create(['workspace_id' => $this->workspace->id, 'name' => 'א']);

        $names = collect(
            $this->getJson(
                route('open.workspaces.contacts.index', $this->workspace->id) . '?sort=name&direction=desc'
            )->assertOk()->json('data')
        )->pluck('name')->all();

        expect($names)->toBe(['ב', 'א']);
    });

    it('ignores a column nobody is allowed to sort by', function () {
        // The sort column reaches the SQL string, so it is matched against an
        // allow-list rather than passed through.
        Contact::factory()->count(2)->create(['workspace_id' => $this->workspace->id]);

        $this->getJson(
            route('open.workspaces.contacts.index', $this->workspace->id) . '?sort=id);drop--&direction=asc'
        )->assertOk();
    });
});
