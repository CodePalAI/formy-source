<?php

use App\Models\BulkSend;
use App\Models\BulkSendRecipient;
use App\Models\Contact;
use App\Models\ContactGroup;
use App\Models\Forms\FormSigningStep;
use App\Models\Forms\FormSubmission;
use App\Services\BulkSend\BulkSendService;
use Illuminate\Support\Facades\Mail;

/*
|--------------------------------------------------------------------------
| Sending one document to many people
|--------------------------------------------------------------------------
|
| The property this whole feature turns on: a batch either fits the quota and
| goes, or does not fit and never starts. A 200-person send that dies at
| recipient 140 leaves 140 people legally committed to a document the other 60
| can never receive — worse than refusing outright, and impossible to unwind.
|
| The second rule is that a bulk recipient is not a second-class recipient.
| Each gets an ordinary submission and an ordinary signing chain, so their
| evidence is identical to someone sent the form by hand. Bulk is how the
| high-volume agreements go out, so it is exactly this evidence a dispute
| tests.
|
*/

beforeEach(function () {
    config([
        'feature-flags.enabled' => true,
        'formy.pricing_enabled' => true,
    ]);

    Mail::fake();

    $this->owner = $this->actingAsUser($this->createProUser());
    $this->workspace = $this->createUserWorkspace($this->owner);
    $this->form = $this->createForm($this->owner, $this->workspace, [
        'properties' => [
            ['id' => 'email_field', 'type' => 'email', 'name' => 'Recipient'],
        ],
    ]);
    $this->form->update(['signing_flow_enabled' => true]);
});

function signStep(string $action = FormSigningStep::ACTION_SIGN): FormSigningStep
{
    return FormSigningStep::factory()->forForm(test()->form)->create([
        'action' => $action,
        'assignment_mode' => FormSigningStep::ASSIGNMENT_FROM_FIELD,
        'assigned_field_id' => 'email_field',
        'assigned_email' => null,
    ]);
}

function makeContacts(int $count): array
{
    return collect(range(1, $count))->map(fn ($i) => Contact::factory()->create([
        'workspace_id' => test()->workspace->id,
        'email' => "person{$i}@example.com",
    ]))->all();
}

it('costs one signature per recipient for a single-signature chain', function () {
    signStep();

    $estimate = BulkSendService::make()->estimate($this->form->fresh(), 50);

    expect($estimate['per_recipient'])->toBe(1)
        ->and($estimate['total'])->toBe(50);
});

it('costs nothing to send an approval chain to a hundred people', function () {
    // Mirrors the individual metering rule exactly: approvals, acknowledgements
    // and copies are free. An internal approval round is not a signature
    // product and must not be priced like one at scale either.
    signStep(FormSigningStep::ACTION_APPROVE);

    $estimate = BulkSendService::make()->estimate($this->form->fresh(), 100);

    expect($estimate['per_recipient'])->toBe(0)
        ->and($estimate['total'])->toBe(0)
        ->and($estimate['fits'])->toBeTrue();
});

it('reports a batch that does not fit before anything is created', function () {
    signStep();

    // Squeeze the quota rather than build a second account: the arithmetic
    // under test is "does this batch fit what is left", not which tier the
    // workspace is on.
    config(['plans.tiers.enterprise.limits.signed_submissions_limit' => 10]);

    $estimate = BulkSendService::make()->estimate($this->form->fresh(), 50);

    expect($estimate['fits'])->toBeFalse()
        ->and($estimate['remaining'])->toBeLessThan(50);
});

it('refuses to start a batch that cannot finish', function () {
    signStep();

    config(['plans.tiers.enterprise.limits.signed_submissions_limit' => 3]);

    $bulk = BulkSendService::make()->prepare(
        $reviewedForm = $this->form->fresh(),
        makeContacts(20),
        'Too big',
        $this->owner,
        $reviewedForm->definition_revision,
    );

    // The whole point: it throws rather than sending 3 and stranding 17.
    expect(fn () => BulkSendService::make()->dispatch(test()->owner, $bulk))
        ->toThrow(\App\Exceptions\PlanLimitException::class);

    expect(FormSubmission::where('form_id', $this->form->id)->count())->toBe(0);
});

it('gives every recipient their own submission and chain', function () {
    signStep();

    $bulk = BulkSendService::make()->prepare(
        $reviewedForm = $this->form->fresh(),
        makeContacts(3),
        'Q1 contracts',
        $this->owner,
        $reviewedForm->definition_revision,
    );

    BulkSendService::make()->dispatch(test()->owner, $bulk);

    expect($bulk->fresh()->sent_count)->toBe(3)
        ->and(FormSubmission::where('form_id', $this->form->id)->count())->toBe(3);

    // Each submission carries a real chain, not a shared one.
    foreach (FormSubmission::where('form_id', $this->form->id)->get() as $submission) {
        expect($submission->participants()->count())->toBeGreaterThan(0);
    }
});

it('addresses each chain to its own recipient', function () {
    signStep();

    $bulk = BulkSendService::make()->prepare(
        $reviewedForm = $this->form->fresh(),
        makeContacts(2),
        null,
        $this->owner,
        $reviewedForm->definition_revision,
    );

    BulkSendService::make()->dispatch(test()->owner, $bulk);

    $emails = \App\Models\Forms\FormSubmissionParticipant::pluck('email')->sort()->values()->all();

    expect($emails)->toContain('person1@example.com')
        ->toContain('person2@example.com');
});

it('drops duplicates in the source list', function () {
    // Two overlapping groups, or a CSV pasted twice. Sending one person the
    // same contract twice from a single action is never what was meant.
    signStep();

    $contact = Contact::factory()->create([
        'workspace_id' => $this->workspace->id,
        'email' => 'dupe@example.com',
    ]);

    $bulk = BulkSendService::make()->prepare(
        $reviewedForm = $this->form->fresh(),
        [$contact, $contact, ['email' => 'DUPE@example.com']],
        null,
        $this->owner,
        $reviewedForm->definition_revision,
    );

    expect($bulk->total_recipients)->toBe(1);
});

it('keeps going when one recipient fails', function () {
    // The rest are legitimate. Aborting the batch would punish 199 people for
    // one bad address.
    signStep();

    $bulk = BulkSendService::make()->prepare(
        $reviewedForm = $this->form->fresh(),
        makeContacts(2),
        null,
        $this->owner,
        $reviewedForm->definition_revision,
    );

    // Break exactly one recipient's routing by clearing the field the chain
    // resolves through.
    $bulk->recipients()->first()->forceFill(['email' => 'not-an-email'])->save();

    BulkSendService::make()->dispatch(test()->owner, $bulk);

    expect($bulk->fresh()->status)->toBe(BulkSend::STATUS_COMPLETED)
        ->and($bulk->fresh()->sent_count + $bulk->fresh()->failed_count)->toBe(2);
});

it('records who a batch went to, independently of the address book', function () {
    // A contact edited or deleted later must not change what this batch says
    // it delivered.
    signStep();

    $contacts = makeContacts(1);
    $bulk = BulkSendService::make()->prepare($reviewedForm = $this->form->fresh(), $contacts, null, $this->owner, $reviewedForm->definition_revision);

    $contacts[0]->delete();

    expect($bulk->recipients()->first()->email)->toBe('person1@example.com');
});

it('completes an empty batch rather than leaving it in draft', function () {
    signStep();

    $bulk = BulkSendService::make()->prepare($reviewedForm = $this->form->fresh(), [], null, $this->owner, $reviewedForm->definition_revision);
    BulkSendService::make()->dispatch(test()->owner, $bulk);

    expect($bulk->fresh()->status)->toBe(BulkSend::STATUS_COMPLETED);
});

describe('endpoints', function () {
    it('estimates from a contact group', function () {
        signStep();

        $group = ContactGroup::factory()->create(['workspace_id' => $this->workspace->id]);
        $group->contacts()->attach(collect(makeContacts(4))->pluck('id'));

        $this->postJson(route('open.workspaces.bulk-sends.estimate', $this->workspace->id), [
            'form_id' => $this->form->id,
            'contact_group_id' => $group->id,
        ])->assertOk()->assertJsonPath('total', 4);
    });

    /*
    | The list is a union, not a choice.
    |
    | Real lists are built as "everyone in HR, plus these two from finance,
    | plus the three the accountant just emailed over". Forcing one source per
    | batch means sending the same document three times and calling it three
    | batches.
    */

    it('adds up groups, hand-picked contacts and pasted addresses', function () {
        signStep();

        $group = ContactGroup::factory()->create(['workspace_id' => $this->workspace->id]);
        $group->contacts()->attach(collect(makeContacts(2))->pluck('id'));

        $extra = Contact::factory()->create([
            'workspace_id' => $this->workspace->id,
            'email' => 'picked@example.com',
        ]);

        $this->postJson(route('open.workspaces.bulk-sends.estimate', $this->workspace->id), [
            'form_id' => $this->form->id,
            'contact_group_ids' => [$group->id],
            'contact_ids' => [$extra->id],
            'recipients' => [['email' => 'pasted@example.com', 'name' => 'Pasted']],
        ])->assertOk()->assertJsonPath('recipients', 4);
    });

    it('counts a person in two groups once', function () {
        // Overlapping groups are the norm, and the owner is picking sets, not
        // auditing their intersection.
        signStep();

        $shared = Contact::factory()->create([
            'workspace_id' => $this->workspace->id,
            'email' => 'both@example.com',
        ]);

        $hr = ContactGroup::factory()->create(['workspace_id' => $this->workspace->id]);
        $finance = ContactGroup::factory()->create(['workspace_id' => $this->workspace->id]);

        $hr->contacts()->attach($shared->id);
        $finance->contacts()->attach($shared->id);

        $this->postJson(route('open.workspaces.bulk-sends.estimate', $this->workspace->id), [
            'form_id' => $this->form->id,
            'contact_group_ids' => [$hr->id, $finance->id],
        ])->assertOk()
            ->assertJsonPath('recipients', 1)
            // Reported rather than silent: a batch that quietly addresses 38
            // people when 40 were selected is noticed only when two of them
            // never mention the document.
            ->assertJsonPath('duplicates_removed', 1);
    });

    it('drops an address that cannot receive anything', function () {
        // Rejected here rather than at send time, where each one becomes a
        // failed recipient the owner has to interpret after the fact.
        signStep();

        $this->postJson(route('open.workspaces.bulk-sends.estimate', $this->workspace->id), [
            'form_id' => $this->form->id,
            'recipients' => [
                ['email' => 'real@example.com'],
                ['email' => 'not an address'],
            ],
        ])->assertOk()
            ->assertJsonPath('recipients', 1)
            ->assertJsonPath('invalid_removed', 1);
    });

    it('names the people the batch resolved to', function () {
        // The review screen shows the server's own resolution rather than a
        // list rebuilt in the browser: the union and its deduplication happen
        // here, so anything assembled there would be a different list from the
        // one that actually goes out.
        signStep();

        $group = ContactGroup::factory()->create(['workspace_id' => $this->workspace->id]);
        $group->contacts()->attach(
            Contact::factory()->create([
                'workspace_id' => $this->workspace->id,
                'email' => 'dana@example.com',
                'name' => 'Dana Levi',
            ])->id
        );

        $this->postJson(route('open.workspaces.bulk-sends.estimate', $this->workspace->id), [
            'form_id' => $this->form->id,
            'contact_group_ids' => [$group->id],
            'recipients' => [['email' => 'yossi@example.com', 'name' => 'Yossi']],
        ])->assertOk()
            ->assertJsonPath('recipients', 2)
            ->assertJsonPath('preview_truncated', false)
            ->assertJsonCount(2, 'preview')
            ->assertJsonPath('preview.0.email', 'dana@example.com')
            ->assertJsonPath('preview.0.name', 'Dana Levi');
    });

    it('caps the preview rather than shipping the whole batch back', function () {
        // A four-thousand-name batch is legitimate, and returning all of them
        // to render a list nobody scrolls to the end of costs the owner a slow
        // screen at exactly the moment they are trying to check it.
        signStep();

        $recipients = collect(range(1, 205))
            ->map(fn ($index) => ['email' => "person{$index}@example.com"])
            ->all();

        $response = $this->postJson(route('open.workspaces.bulk-sends.estimate', $this->workspace->id), [
            'form_id' => $this->form->id,
            'recipients' => $recipients,
        ])->assertOk()
            ->assertJsonPath('recipients', 205)
            ->assertJsonPath('preview_truncated', true);

        expect($response->json('preview'))->toHaveCount(200);
    });

    it('sends to a list that was never in the address book', function () {
        signStep();

        $this->postJson(route('open.workspaces.bulk-sends.store', $this->workspace->id), [
            'form_id' => $this->form->id,
            'recipients' => [
                ['email' => 'one@example.com', 'name' => 'One'],
                ['email' => 'two@example.com', 'name' => 'Two'],
            ],
            'send_now' => true,
            'expected_form_revision' => $this->form->fresh()->definition_revision,
        ])->assertCreated();

        expect(FormSubmission::where('form_id', $this->form->id)->count())->toBe(2);
    });

    it('refuses a second send of the same batch', function () {
        // Otherwise every recipient gets the document twice.
        signStep();

        $bulk = BulkSendService::make()->prepare(
            $reviewedForm = $this->form->fresh(),
            makeContacts(1),
            null,
            $this->owner,
            $reviewedForm->definition_revision,
        );

        BulkSendService::make()->dispatch(test()->owner, $bulk);

        $this->postJson(route('open.workspaces.bulk-sends.send', [$this->workspace->id, $bulk->id]))
            ->assertStatus(409);
    });

    it('will not address a batch to another workspace group', function () {
        signStep();

        $other = $this->createUserWorkspace($this->owner);
        $foreign = ContactGroup::factory()->create(['workspace_id' => $other->id]);

        $this->postJson(route('open.workspaces.bulk-sends.estimate', $this->workspace->id), [
            'form_id' => $this->form->id,
            'contact_group_id' => $foreign->id,
        ])->assertNotFound();
    });

    it('will not quietly shrink a batch when a group cannot be found', function () {
        // A missing group is a smaller send than the one that was asked for,
        // which is indistinguishable from success until people start asking
        // why they never received it.
        signStep();

        $group = ContactGroup::factory()->create(['workspace_id' => $this->workspace->id]);

        $this->postJson(route('open.workspaces.bulk-sends.estimate', $this->workspace->id), [
            'form_id' => $this->form->id,
            'contact_group_ids' => [$group->id, $group->id + 999],
        ])->assertNotFound();
    });

    /*
    | Which forms can be sent at all
    |
    | The forms list payload is trimmed to id/title, so a picker built on it
    | cannot tell a form that routes somewhere from one that does not — and the
    | difference is only discovered after choosing.
    */

    it('reports each form with the cost of sending it', function () {
        signStep();

        $response = $this->getJson(route('open.workspaces.bulk-sends.forms', $this->workspace->id))
            ->assertOk();

        $form = collect($response->json('forms'))->firstWhere('id', $this->form->id);

        expect($form['has_signing_flow'])->toBeTrue()
            ->and($form['document_cost'])->toBe(1);
    });

    it('marks a form with no signing steps as unsendable', function () {
        $response = $this->getJson(route('open.workspaces.bulk-sends.forms', $this->workspace->id))
            ->assertOk();

        $form = collect($response->json('forms'))->firstWhere('id', $this->form->id);

        expect($form['has_signing_flow'])->toBeFalse();
    });

    // "No signing round" covers two different mistakes needing two different
    // clicks: never switched on, or switched on and left empty. A picker that
    // cannot tell them apart cannot say what to go and do.
    it('separates a signing round switched off from one left empty', function () {
        $this->form->update(['signing_flow_enabled' => false]);

        $off = collect($this->getJson(route('open.workspaces.bulk-sends.forms', $this->workspace->id))
            ->json('forms'))->firstWhere('id', $this->form->id);

        expect($off['signing_flow_enabled'])->toBeFalse()
            ->and($off['has_signing_flow'])->toBeFalse();

        $this->form->update(['signing_flow_enabled' => true]);

        $empty = collect($this->getJson(route('open.workspaces.bulk-sends.forms', $this->workspace->id))
            ->json('forms'))->firstWhere('id', $this->form->id);

        expect($empty['signing_flow_enabled'])->toBeTrue()
            ->and($empty['has_signing_flow'])->toBeFalse();
    });

    // A workspace holding four forms called "Contact form" is the normal case,
    // and a title alone cannot tell them apart. What each one asks can.
    it('counts the questions asked, not the headings, dividers or hidden fields', function () {
        $this->form->update([
            'properties' => [
                ['id' => 'a', 'type' => 'text', 'name' => 'Name'],
                ['id' => 'b', 'type' => 'nf-text', 'name' => 'A heading'],
                ['id' => 'c', 'type' => 'nf-divider', 'name' => 'Rule'],
                // Prefilled and never put to the recipient, so counting it
                // would disagree with the list the preview renders — the two
                // numbers sit a few pixels apart on the same screen.
                ['id' => 'd', 'type' => 'text', 'name' => 'Campaign', 'hidden' => true],
                ['id' => 'e', 'type' => 'email', 'name' => 'Email'],
            ],
        ]);

        $form = collect($this->getJson(route('open.workspaces.bulk-sends.forms', $this->workspace->id))
            ->json('forms'))->firstWhere('id', $this->form->id);

        expect($form['fields_count'])->toBe(2);
    });

    // A count of steps says a chain exists; it does not say whether the person
    // asked to sign is the recipient or the office manager — which is the
    // thing worth checking before four hundred copies go out.
    it('describes who is asked for what, in the order it runs', function () {
        FormSigningStep::factory()->forForm($this->form)->create([
            'routing_order' => 2,
            'action' => FormSigningStep::ACTION_APPROVE,
            'assignment_mode' => FormSigningStep::ASSIGNMENT_FIXED,
            'assigned_name' => 'Dana Cohen',
            'assigned_email' => 'dana@example.com',
            'assigned_field_id' => null,
        ]);
        signStep();

        $form = collect($this->getJson(route('open.workspaces.bulk-sends.forms', $this->workspace->id))
            ->json('forms'))->firstWhere('id', $this->form->id);

        $chain = $form['signing_steps'];

        expect($chain)->toHaveCount(2)
            ->and($chain[0]['routing_order'])->toBeLessThan($chain[1]['routing_order'])
            // A `from_field` assignee is resolved per submission, so it has no
            // name to show and says so rather than inventing one.
            ->and($chain[0]['assignee'])->toBeNull()
            ->and($chain[0]['action'])->toBe(FormSigningStep::ACTION_SIGN)
            ->and($chain[1]['assignee'])->toBe('Dana Cohen')
            ->and($chain[1]['action'])->toBe(FormSigningStep::ACTION_APPROVE);
    });
});

/*
| Saving a selection as a group
|
| A group is almost always created from people already on screen — the
| recipients just picked. Creating an empty group and then re-opening every
| contact to file it there is how "save this list" becomes forty clicks.
*/

it('creates a group from the contacts already selected', function () {
    $contacts = makeContacts(3);

    $this->postJson(route('open.workspaces.contact-groups.store', $this->workspace->id), [
        'name' => 'Q1 suppliers',
        'contact_ids' => collect($contacts)->pluck('id')->all(),
    ])->assertCreated()->assertJsonPath('contacts_count', 3);
});

it('will not pull another workspace\'s contact into a group', function () {
    $other = $this->createUserWorkspace($this->owner);
    $foreign = Contact::factory()->create(['workspace_id' => $other->id]);

    $this->postJson(route('open.workspaces.contact-groups.store', $this->workspace->id), [
        'name' => 'Mixed',
        'contact_ids' => [$foreign->id],
    ])->assertCreated()->assertJsonPath('contacts_count', 0);
});

it('leaves no orphan behind when the membership is rejected', function () {
    // The row is created before the membership is validated, so without a
    // transaction a rejected payload leaves an empty group holding the name —
    // and the unique-name rule then refuses the retry that would fix it.
    $this->postJson(route('open.workspaces.contact-groups.store', $this->workspace->id), [
        'name' => 'Q2 suppliers',
        'contact_ids' => ['not-an-id'],
    ])->assertStatus(422);

    expect(ContactGroup::where('workspace_id', $this->workspace->id)->count())->toBe(0);

    // And the name is still free, so the corrected request goes through.
    $this->postJson(route('open.workspaces.contact-groups.store', $this->workspace->id), [
        'name' => 'Q2 suppliers',
        'contact_ids' => collect(makeContacts(2))->pluck('id')->all(),
    ])->assertCreated()->assertJsonPath('contacts_count', 2);
});

it('refuses a selection larger than a batch could ever carry', function () {
    $this->postJson(route('open.workspaces.contact-groups.store', $this->workspace->id), [
        'name' => 'Everyone',
        'contact_ids' => range(1, 5001),
    ])->assertStatus(422);
});

/*
| Does this form route anywhere?
|
| The client cannot answer this: the forms *list* payload is trimmed to
| id/title, so a screen holding only the list has no signing_flow_enabled to
| read. Driving the warning off the estimate is what stopped the bulk-send page
| telling every owner their form had no signing round.
*/

it('reports whether the form actually routes anywhere', function () {
    signStep();

    expect(BulkSendService::make()->estimate($this->form->fresh(), 3)['has_signing_flow'])
        ->toBeTrue();
});

it('reports a form with the flag on but no steps as routing nowhere', function () {
    // The flag alone is not enough. A form switched on and then emptied would
    // send documents nobody is ever asked to sign, and report full success.
    expect(BulkSendService::make()->estimate($this->form->fresh(), 3)['has_signing_flow'])
        ->toBeFalse();
});

it('distinguishes routing nowhere from costing nothing', function () {
    // An approval-only chain also costs zero, so the cost cannot stand in for
    // this — they need to be separate fields.
    signStep(FormSigningStep::ACTION_APPROVE);

    $estimate = BulkSendService::make()->estimate($this->form->fresh(), 3);

    expect($estimate['total'])->toBe(0)
        ->and($estimate['has_signing_flow'])->toBeTrue();
});

/*
| Recovery
|
| A batch that cannot be finished is worse than one that never started: the
| owner has some people holding a signed document and no way to reach the
| rest. Every path back has to stay open.
*/

it('does not brick a batch when the process dies mid-send', function () {
    // A killed process leaves "sending" on the row with no PHP left to
    // correct it. Treating that as in-flight forever refuses every retry.
    signStep();

    $bulk = BulkSendService::make()->prepare(
        $reviewedForm = $this->form->fresh(),
        makeContacts(2),
        null,
        $this->owner,
        $reviewedForm->definition_revision,
    );

    $bulk->forceFill([
        'status' => BulkSend::STATUS_SENDING,
        'started_at' => now()->subHours(3),
    ])->save();

    expect($bulk->fresh()->isInFlight())->toBeFalse();

    $this->postJson(route('open.workspaces.bulk-sends.send', [$this->workspace->id, $bulk->id]))
        ->assertOk();
});

it('still refuses a batch that is genuinely mid-send', function () {
    signStep();

    $bulk = BulkSendService::make()->prepare(
        $reviewedForm = $this->form->fresh(),
        makeContacts(2),
        null,
        $this->owner,
        $reviewedForm->definition_revision,
    );

    $bulk->forceFill([
        'status' => BulkSend::STATUS_SENDING,
        'started_at' => now()->subMinute(),
    ])->save();

    expect($bulk->fresh()->isInFlight())->toBeTrue();

    $this->postJson(route('open.workspaces.bulk-sends.send', [$this->workspace->id, $bulk->id]))
        ->assertStatus(409);
});

it('chases only the recipients that failed', function () {
    // A finished batch with failures is not finished from the owner's point
    // of view. Pressing send again must reach those people without sending
    // the document to everyone else a second time.
    signStep();

    $bulk = BulkSendService::make()->prepare(
        $reviewedForm = $this->form->fresh(),
        makeContacts(3),
        null,
        $this->owner,
        $reviewedForm->definition_revision,
    );

    BulkSendService::make()->dispatch(test()->owner, $bulk);

    $victim = $bulk->recipients()->first();
    $victim->forceFill(['status' => BulkSendRecipient::STATUS_FAILED, 'error' => 'boom'])->save();
    $bulk->forceFill(['status' => BulkSend::STATUS_COMPLETED, 'failed_count' => 1])->save();

    $submissionsBefore = FormSubmission::where('form_id', $this->form->id)->count();

    $this->postJson(route('open.workspaces.bulk-sends.send', [$this->workspace->id, $bulk->id]))
        ->assertOk();

    // Exactly one more submission: the retried recipient, nobody else.
    expect(FormSubmission::where('form_id', $this->form->id)->count())
        ->toBe($submissionsBefore + 1)
        ->and($victim->fresh()->status)->toBe(BulkSendRecipient::STATUS_SENT)
        ->and($victim->fresh()->error)->toBeNull();
});

it('refuses a completed batch that has nothing left to chase', function () {
    signStep();

    $bulk = BulkSendService::make()->prepare(
        $reviewedForm = $this->form->fresh(),
        makeContacts(1),
        null,
        $this->owner,
        $reviewedForm->definition_revision,
    );

    BulkSendService::make()->dispatch(test()->owner, $bulk);

    $this->postJson(route('open.workspaces.bulk-sends.send', [$this->workspace->id, $bulk->id]))
        ->assertStatus(409);
});

it('charges a retry only for what is left to send', function () {
    // Retrying a batch that already delivered 2 of 3 must not demand quota
    // for the 2 again, or a partly-failed batch becomes impossible to finish
    // on exactly the plans where finishing it matters.
    signStep();

    $bulk = BulkSendService::make()->prepare(
        $reviewedForm = $this->form->fresh(),
        makeContacts(3),
        null,
        $this->owner,
        $reviewedForm->definition_revision,
    );

    BulkSendService::make()->dispatch(test()->owner, $bulk);

    $bulk->recipients()->first()
        ->forceFill(['status' => BulkSendRecipient::STATUS_FAILED])->save();

    // Room for exactly one more signature, not three.
    config(['plans.tiers.enterprise.limits.signed_submissions_limit' => 4]);

    $this->postJson(route('open.workspaces.bulk-sends.send', [$this->workspace->id, $bulk->id]))
        ->assertOk();
});

it('lets a draft rejected on quota be sent after an upgrade', function () {
    // A send refused for quota leaves the batch in draft with every recipient
    // already selected. Without a way to send it later the owner has to
    // rebuild the whole thing after upgrading, having chosen everyone once.
    signStep();

    config(['plans.tiers.enterprise.limits.signed_submissions_limit' => 1]);

    $bulk = BulkSendService::make()->prepare(
        $reviewedForm = $this->form->fresh(),
        makeContacts(3),
        null,
        $this->owner,
        $reviewedForm->definition_revision,
    );

    expect(fn () => BulkSendService::make()->dispatch(test()->owner, $bulk))
        ->toThrow(\App\Exceptions\PlanLimitException::class);

    expect($bulk->fresh()->status)->toBe(BulkSend::STATUS_DRAFT);

    // The upgrade.
    config(['plans.tiers.enterprise.limits.signed_submissions_limit' => 100]);

    $this->postJson(route('open.workspaces.bulk-sends.send', [$this->workspace->id, $bulk->id]))
        ->assertOk();

    expect($bulk->fresh()->sent_count)->toBe(3);
});

/*
| Values that differ per recipient
|
| The import screen offers one spreadsheet column per field, which it can only
| do if it knows what the fields are. It learns that from the forms list — and
| for a while it did not, because the response is an explicit literal and
| nobody had added them. Every unit test around the parser passed throughout,
| because they all build fields by hand; the feature was simply inert.
*/

it('tells the picker what the form asks, so a column can be offered per field', function () {
    signStep();

    $this->form->update(['properties' => [
        ['id' => 'pkg_1', 'name' => 'חבילת השירות שנרכשה', 'type' => 'text'],
        ['id' => 'fee_1', 'name' => 'תמורה חודשית', 'type' => 'number'],
        ['id' => 'note_1', 'name' => 'הערה', 'type' => 'nf-text'],
    ]]);

    $form = collect($this->getJson(route('open.workspaces.bulk-sends.forms', $this->workspace->id))
        ->assertOk()
        ->json('forms'))
        ->firstWhere('id', $this->form->id);

    expect($form)->toHaveKey('fields');
    expect(collect($form['fields'])->pluck('id')->all())->toBe(['pkg_1', 'fee_1']);
    expect(collect($form['fields'])->firstWhere('id', 'pkg_1')['name'])
        ->toBe('חבילת השירות שנרכשה');
});

it('keeps a sheet value for somebody who is also in a chosen group', function () {
    // The address book is read first, so an overlapping person is served by
    // their contact record — which carries no values. Their agreement went out
    // with no price on it while the review screen showed the column matched.
    signStep();

    $this->form->update(['properties' => [
        ['id' => 'pkg_1', 'name' => 'חבילת השירות שנרכשה', 'type' => 'text'],
    ]]);

    $group = ContactGroup::factory()->create(['workspace_id' => $this->workspace->id]);
    $contact = Contact::factory()->create([
        'workspace_id' => $this->workspace->id,
        'email' => 'omer@example.test',
    ]);
    $group->contacts()->attach($contact->id);

    $this->postJson(route('open.workspaces.bulk-sends.store', $this->workspace->id), [
        'form_id' => $this->form->id,
        'contact_group_ids' => [$group->id],
        'recipients' => [[
            'email' => 'omer@example.test',
            'prefill' => ['pkg_1' => 'חבילה 1'],
        ]],
        'expected_form_revision' => $this->form->fresh()->definition_revision,
    ])->assertCreated();

    $recipient = BulkSendRecipient::query()
        ->where('email', 'omer@example.test')
        ->firstOrFail();

    expect($recipient->prefill_data)->toBe(['pkg_1' => 'חבילה 1']);
    // The address-book link survives the merge; it is the same person.
    expect($recipient->contact_id)->toBe($contact->id);
});

it('carries a sheet value on the contact without making it savable', function () {
    // The value is hung on the Contact model so `BulkSendService` can read it
    // back off the same object. That is only safe while it stays out of the
    // attribute bag: Eloquent's `__set` forwards to `setAttribute()`, so a
    // dynamic property would mark the model dirty and make the next `save()`
    // anywhere in the send path write a `bulk_send_prefill` column that does
    // not exist. Nothing saves a contact mid-send today, which is precisely why
    // that regression would surface in production rather than here.
    $contact = Contact::factory()->create([
        'workspace_id' => $this->workspace->id,
        'email' => 'omer@example.test',
    ]);

    $contact->bulkSendPrefill = ['pkg_1' => 'חבילה 1'];

    expect($contact->bulkSendPrefill)->toBe(['pkg_1' => 'חבילה 1'])
        ->and($contact->getAttributes())->not->toHaveKey('bulkSendPrefill')
        ->and($contact->getAttributes())->not->toHaveKey('bulk_send_prefill')
        ->and($contact->isDirty())->toBeFalse()
        ->and($contact->toArray())->not->toHaveKey('bulkSendPrefill');

    // The proof that matters: it survives a real write.
    $contact->name = 'עומר';
    $contact->save();

    expect($contact->fresh()->name)->toBe('עומר');
});
