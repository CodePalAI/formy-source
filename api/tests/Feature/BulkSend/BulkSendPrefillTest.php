<?php

use App\Models\BulkSend;
use App\Models\Forms\FormSigningStep;
use App\Services\BulkSend\BulkSendService;
use Illuminate\Support\Facades\Mail;

/*
|--------------------------------------------------------------------------
| Sending each recipient their own numbers
|--------------------------------------------------------------------------
|
| A batch could say who a document went to and nothing about what it said, so
| "send each client their agreement" — same contract, different package,
| different monthly fee — could not be expressed. The agency either sent one
| identical document to everybody or built the batch by hand, one client at a
| time, which is the thing bulk send exists to stop.
|
| Two properties matter, and the second is the one worth being careful about:
|
|  1. A recipient's values reach their copy of the form and nobody else's.
|  2. They can never redirect the signing chain. The addresses a chain routes
|     on are applied last and always win, because a prefill that could rewrite
|     them would be a way to make somebody else's contract arrive at your inbox.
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
        'visibility' => 'public',
        'properties' => [
            ['id' => 'signer_email', 'type' => 'email', 'name' => 'מייל החותם'],
            ['id' => 'package', 'type' => 'text', 'name' => 'חבילת השירות שנרכשה'],
            ['id' => 'monthly_fee', 'type' => 'number', 'name' => 'תמורה חודשית'],
            ['id' => 'extras', 'type' => 'multi_select', 'name' => 'תוספות שנרכשו'],
        ],
    ]);
});

function prefillBatch(array $recipients): BulkSend
{
    return BulkSendService::make()->prepare(
        $reviewedForm = test()->form->fresh(),
        $recipients,
        'הסכמי אוגוסט',
        test()->owner,
        $reviewedForm->definition_revision,
        BulkSend::MODE_FILL,
    );
}

it('gives each recipient the values that were set for them', function () {
    $bulk = prefillBatch([
        ['email' => 'alpha@example.com', 'prefill' => ['package' => 'חבילה 1', 'monthly_fee' => 8000]],
        ['email' => 'beta@example.com', 'prefill' => ['package' => 'חבילה 2', 'monthly_fee' => 13000]],
    ]);

    $recipients = $bulk->recipients()->orderBy('email')->get();

    expect($recipients[0]->prefill_data)->toBe(['package' => 'חבילה 1', 'monthly_fee' => 8000])
        ->and($recipients[1]->prefill_data)->toBe(['package' => 'חבילה 2', 'monthly_fee' => 13000]);
});

it('opens each signed copy on its own values', function () {
    // Sign mode builds a submission per recipient, so their values are written
    // into it before the chain starts.
    $form = $this->form->fresh();
    $form->signing_flow_enabled = true;
    $form->save();

    FormSigningStep::create([
        'form_id' => $form->id,
        'routing_order' => 1,
        'action' => FormSigningStep::ACTION_SIGN,
        'assignment_mode' => FormSigningStep::ASSIGNMENT_FROM_FIELD,
        'assigned_field_id' => 'signer_email',
    ]);

    $bulk = BulkSendService::make()->dispatch(test()->owner, BulkSendService::make()->prepare(
        $reviewedForm = $form->fresh(),
        [
            ['email' => 'alpha@example.com', 'prefill' => ['package' => 'חבילה 1', 'monthly_fee' => 8000]],
            ['email' => 'beta@example.com', 'prefill' => ['package' => 'חבילה 2', 'monthly_fee' => 13000]],
        ],
        'הסכמי אוגוסט',
        $this->owner,
        $reviewedForm->definition_revision,
        BulkSend::MODE_SIGN,
    ));

    $data = $bulk->recipients()->with('submission')->get()
        ->mapWithKeys(fn ($r) => [$r->email => $r->submission?->data ?? []]);

    expect($data['alpha@example.com']['package'])->toBe('חבילה 1')
        ->and($data['alpha@example.com']['monthly_fee'])->toBe(8000)
        ->and($data['beta@example.com']['package'])->toBe('חבילה 2')
        ->and($data['beta@example.com']['monthly_fee'])->toBe(13000);
});

it('carries a fill recipient values on the link they are sent', function () {
    // A fill batch has no submission to write into — the recipient answers the
    // public form — so the values have to ride on the invite URL or they are
    // silently dropped, which is what used to happen.
    $bulk = BulkSendService::make()->dispatch(test()->owner, prefillBatch([
        ['email' => 'alpha@example.com', 'prefill' => ['package' => 'חבילה 1', 'monthly_fee' => 8000]],
    ]));

    expect($bulk->status)->toBe(BulkSend::STATUS_COMPLETED);

    Mail::assertQueued(
        \App\Mail\BulkSend\BulkFillInvitationMail::class,
        function ($mail) {
            return str_contains($mail->fillUrl, 'package=')
                && str_contains(urldecode($mail->fillUrl), 'חבילה 1')
                && str_contains($mail->fillUrl, 'monthly_fee=8000')
                && str_contains($mail->fillUrl, 'invite=');
        }
    );
});

it('drops a value that does not name a field on the form', function () {
    // A stale column header in the uploaded sheet. Stored, it would become an
    // answer to a question the form does not ask: nothing renders it and
    // nothing can remove it.
    $bulk = prefillBatch([
        ['email' => 'alpha@example.com', 'prefill' => ['package' => 'חבילה 1', 'not_a_field' => 'x']],
    ]);

    expect($bulk->recipients()->first()->prefill_data)->toBe(['package' => 'חבילה 1']);
});

it('stores nothing when a recipient was given no values', function () {
    $bulk = prefillBatch([['email' => 'alpha@example.com']]);

    expect($bulk->recipients()->first()->prefill_data)->toBeNull();
});

it('never lets a prefilled value redirect the signing chain', function () {
    // The one that would be a vulnerability rather than a bug: the field the
    // chain routes on decides who is asked to sign. A recipient row that could
    // set it would send somebody else's agreement to an address of its choosing.
    $form = $this->form->fresh();
    $form->signing_flow_enabled = true;
    $form->save();

    FormSigningStep::create([
        'form_id' => $form->id,
        'routing_order' => 1,
        'action' => FormSigningStep::ACTION_SIGN,
        'assignment_mode' => FormSigningStep::ASSIGNMENT_FROM_FIELD,
        'assigned_field_id' => 'signer_email',
    ]);

    $bulk = BulkSendService::make()->dispatch(test()->owner, BulkSendService::make()->prepare(
        $reviewedForm = $form->fresh(),
        [['email' => 'victim@example.com', 'prefill' => ['signer_email' => 'attacker@example.com']]],
        'הסכמי אוגוסט',
        $this->owner,
        $reviewedForm->definition_revision,
        BulkSend::MODE_SIGN,
    ));

    $submission = $bulk->recipients()->with('submission')->first()->submission;

    expect($submission->data['signer_email'])->toBe('victim@example.com');
});

it('encodes a multi-value prefill in the shape the form actually reads', function () {
    // `http_build_query` appends its own index to a key that already ends in
    // `[]` and emits `extras[][0]=`. The client reads repeated values with
    // `getAll('extras[]')`, so that shape arrives as two junk keys and an empty
    // multi-select — the values are lost in transit rather than at the boundary.
    $bulk = BulkSendService::make()->dispatch(test()->owner, prefillBatch([
        ['email' => 'alpha@example.com', 'prefill' => ['extras' => ['ניהול מודעות', 'עיצוב גרפי']]],
    ]));

    Mail::assertQueued(
        \App\Mail\BulkSend\BulkFillInvitationMail::class,
        function ($mail) {
            parse_str((string) parse_url($mail->fillUrl, PHP_URL_QUERY), $parsed);

            return ($parsed['extras'] ?? null) === ['ניהול מודעות', 'עיצוב גרפי'];
        }
    );
});

it('keeps a matrix answer in the shape it was given', function () {
    // A matrix stores row => column, which is an associative array of scalars
    // and therefore passes a plain scalar filter. Re-indexing it positionally
    // does not drop the values, it silently rewrites which row each belongs to.
    $bulk = prefillBatch([
        ['email' => 'alpha@example.com', 'prefill' => ['extras' => ['שורה א' => 'כן']]],
    ]);

    // Refused rather than reshaped: this endpoint takes spreadsheet cells and
    // query values, and neither can express a matrix.
    expect($bulk->recipients()->first()->prefill_data ?: [])->toBe([]);
});
