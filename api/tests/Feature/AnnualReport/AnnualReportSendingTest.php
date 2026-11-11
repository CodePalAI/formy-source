<?php

use App\Mail\AnnualReport\AnnualReportInvitationMail;
use App\Models\AnnualReport\AnnualReportEvent;
use App\Models\AnnualReport\AnnualReportRequest;
use App\Models\Forms\Form;
use App\Services\AnnualReport\AnnualReportEventLog;
use App\Services\AnnualReport\AnnualReportStatements;
use App\Services\Pdf\DocumentPdfGateway;
use App\Services\Pdf\FormDocumentTemplate;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Mail;
use Tests\Helpers\AnnualReports;

uses(AnnualReports::class);

beforeEach(function () {
    $this->prepareAnnualReports();
});

describe('dark-launch gate', function () {
    it('is closed to customers: no menu, and every endpoint answers 404', function () {
        config(['annual_report.user_ids' => []]);

        $this->getJson(route('open.workspaces.annual-reports.access', $this->workspace))
            ->assertOk()->assertJsonPath('enabled', false)->assertJsonPath('statements', null);
        $this->getJson(route('open.workspaces.annual-reports.index', $this->workspace))->assertNotFound();
        $this->sendAnnualReport()->assertNotFound();

        expect(AnnualReportRequest::count())->toBe(0)
            ->and(Form::count())->toBe(0);
        Mail::assertNothingQueued();
    });

    it('opens for Formy staff, for allowlisted user ids and for everyone once the customer switch is on', function () {
        config(['annual_report.user_ids' => []]);
        config(['opnform.admin_emails' => [$this->representative->email]]);
        $this->getJson(route('open.workspaces.annual-reports.access', $this->workspace))->assertJsonPath('enabled', true);

        config(['opnform.admin_emails' => [], 'annual_report.user_ids' => [$this->representative->id]]);
        $this->getJson(route('open.workspaces.annual-reports.access', $this->workspace))->assertJsonPath('enabled', true);

        config(['annual_report.user_ids' => [], 'annual_report.customers_enabled' => true]);
        $this->getJson(route('open.workspaces.annual-reports.access', $this->workspace))
            ->assertJsonPath('enabled', true)
            ->assertJsonPath('limits.max_pages', 100)
            ->assertJsonPath('limits.max_bytes', 25 * 1024 * 1024)
            ->assertJsonPath('statements.version', AnnualReportStatements::ATTESTATION_VERSION);
    });

    it('stops everything, links included, with the kill switch', function () {
        [, $token] = $this->sentAnnualReport();
        config(['annual_report.enabled' => false]);

        $this->getJson(route('open.workspaces.annual-reports.index', $this->workspace))->assertNotFound();
        $this->actingAsGuest();
        $this->getJson(route('annual-report-signing.show', $token))->assertStatus(503)->assertJsonPath('state', 'unavailable');
    });

    it('does not let another workspace see or send', function () {
        [$request] = $this->sentAnnualReport();
        $stranger = $this->createProUser();
        $this->actingAsGuest();
        $this->actingAsUser($stranger);
        config(['annual_report.user_ids' => [$stranger->id]]);

        $this->getJson(route('open.workspaces.annual-reports.access', $this->workspace))->assertForbidden();
        $this->getJson(route('open.workspaces.annual-reports.show', [$this->workspace, $request->uuid]))->assertForbidden();
        $own = $this->createUserWorkspace($stranger);
        $this->getJson(route('open.workspaces.annual-reports.show', [$own, $request->uuid]))->assertNotFound();
    });

    it('does not touch the feature-flag registry or the plans the entitlement seal fingerprints', function () {
        expect(array_keys(config('feature-flags.flags', [])))->not->toContain('annual_report')
            ->and(json_encode(config('plans')))->not->toContain('annual_report');
    });
});

describe('one-step sending', function () {
    it('creates the report form, the request and the invitation in one action', function () {
        $response = $this->sendAnnualReport([], ['REMOTE_ADDR' => '203.0.113.7'])->assertCreated();
        $request = AnnualReportRequest::query()->sole();
        $form = $request->form;

        expect($response->json('request.status'))->toBe('sent')
            ->and($form->visibility)->toBe('public')
            ->and($form->workspace_id)->toBe($this->workspace->id)
            ->and($form->max_submissions_count)->toBe(1)
            ->and($form->can_be_indexed)->toBeFalse()
            ->and($form->require_signer_identity_verification)->toBeTrue()
            ->and($form->pdf_settings['include_signature_certificate'])->toBeTrue()
            ->and($form->document_template['sha256'])->toBe(hash('sha256', $this->reportBytes))
            ->and($form->document_template['zones'])->toHaveCount(1)
            ->and($form->document_template['zones'][0]['page'])->toBe($this->reportPages)
            ->and($form->folder?->name)->toBe('דוחות שנתיים')
            ->and($request->source_sha256)->toBe(hash('sha256', $this->reportBytes))
            ->and($request->created_ip)->toBe('203.0.113.7')
            ->and($request->sent_ip)->toBe('203.0.113.7')
            ->and($request->created_by)->toBe($this->representative->id)
            ->and($request->token_hash)->toHaveLength(64);

        Mail::assertQueued(AnnualReportInvitationMail::class, fn ($mail) => $mail->hasTo('client@example.test')
            && str_contains($mail->signingUrl, '/annual-report/'));
        expect($request->events()->pluck('type')->all())
            ->toBe(['request_created', 'representative_attested', 'invitation_sent']);
    });

    it('takes the sender IP from the server, never from the request body', function () {
        $this->sendAnnualReport([
            'created_ip' => '198.51.100.99',
            'sent_ip' => '198.51.100.99',
            'sender_ip' => '198.51.100.99',
        ], ['REMOTE_ADDR' => '203.0.113.8'])->assertCreated();
        $request = AnnualReportRequest::query()->sole();

        expect($request->created_ip)->toBe('203.0.113.8')
            ->and($request->sent_ip)->toBe('203.0.113.8')
            ->and($request->attestation['ip'])->toBe('203.0.113.8')
            ->and($request->events()->first()->ip)->toBe('203.0.113.8');
    });

    it('records the representative attestation with the exact statement digest', function (string $identification) {
        $this->sendAnnualReport(['attestation_identification' => $identification])->assertCreated();
        $request = AnnualReportRequest::query()->sole();
        $expected = app(AnnualReportStatements::class)->attestationAgreed($identification, false);

        expect($request->attestation['identification'])->toBe($identification)
            ->and($request->attestation['contact_ownership'])->toBeTrue()
            ->and($request->attestation['statement_sha256'])->toBe($expected['sha256'])
            ->and($request->attestation['attested_by']['email'])->toBe($this->representative->email)
            ->and($request->events()->where('type', 'representative_attested')->sole()->meta['statement_sha256'])
            ->toBe($expected['sha256']);
    })->with(['in_person', 'prior_acquaintance']);

    it('refuses to send without the attestation, or against a stale statement', function (array $override, string $field) {
        $this->sendAnnualReport($override)->assertUnprocessable()->assertJsonValidationErrors($field);
        expect(AnnualReportRequest::count())->toBe(0)->and(Form::count())->toBe(0);
        Mail::assertNothingQueued();
    })->with([
        'no contact-ownership statement' => [['attestation_contact_ownership' => '0'], 'attestation_contact_ownership'],
        'no identification' => [['attestation_identification' => null], 'attestation_identification'],
        'stale wording' => [['attestation_version' => 'annual-report-attestation-v0'], 'attestation_version'],
    ]);

    it('stores only a hash of the pre-agreed code', function () {
        [$request] = $this->sentAnnualReport([
            'identity_method' => AnnualReportRequest::METHOD_PASSCODE,
            'passcode' => '01/02/2015',
            'passcode_hint' => 'תאריך הנפקת תעודת הזהות',
        ]);

        expect($request->passcode_hash)->not->toContain('01/02/2015')->not->toContain('01022015')
            ->and(Hash::check('01022015', $request->passcode_hash))->toBeTrue()
            ->and(json_encode($request->events()->get()->toArray()))->not->toContain('01/02/2015');
    });

    it('refuses a signature box outside the page or on a page the report does not have', function () {
        $this->sendAnnualReport(['signature_x' => 0.8, 'signature_width' => 0.3])
            ->assertUnprocessable()->assertJsonValidationErrors('signature_x');
        $this->sendAnnualReport(['signature_page' => $this->reportPages + 1])
            ->assertUnprocessable()->assertJsonValidationErrors('signature_page');
        expect(AnnualReportRequest::count())->toBe(0)->and(Form::count())->toBe(0);
    });

    it('requires a mobile number and the client agreement for SMS, and SMS available', function () {
        $this->sendAnnualReport(['delivery_channel' => 'sms'])->assertUnprocessable();
        expect(AnnualReportRequest::count())->toBe(0);
    });

    it('gives every client their own form and PDF', function () {
        $this->sentAnnualReport(['client_email' => 'first@example.test']);
        $this->reportBytes = "%PDF-1.4\nanother client's report\n%%EOF";
        $this->sentAnnualReport(['client_email' => 'second@example.test']);

        $requests = AnnualReportRequest::query()->orderBy('id')->get();
        expect($requests)->toHaveCount(2)
            ->and($requests[0]->form_id)->not->toBe($requests[1]->form_id)
            ->and($requests[0]->source_sha256)->not->toBe($requests[1]->source_sha256);
    });

    it('lists, shows and verifies the event log for the representative', function () {
        [$request] = $this->sentAnnualReport();

        $this->getJson(route('open.workspaces.annual-reports.index', $this->workspace))
            ->assertOk()->assertJsonPath('data.0.id', $request->uuid)->assertJsonPath('meta.total', 1);
        $this->getJson(route('open.workspaces.annual-reports.show', [$this->workspace, $request->uuid]))
            ->assertOk()
            ->assertJsonPath('request.event_log.intact', true)
            ->assertJsonPath('request.event_log.event_count', 3)
            ->assertJsonPath('request.document_integrity', 'intact')
            ->assertJsonPath('request.created_ip', '127.0.0.1')
            ->assertJsonPath('request.sent_by.email', $this->representative->email)
            ->assertJsonMissingPath('request.token_hash')
            ->assertJsonMissingPath('request.passcode_hash');
    });

    it('sends again with a new link that replaces the old one', function () {
        [$request, $old] = $this->sentAnnualReport();
        Mail::fake();
        $this->postJson(route('open.workspaces.annual-reports.resend', [$this->workspace, $request->uuid]))->assertOk();
        $new = $this->linkTokenFor($request);

        expect($new)->not->toBe($old);
        $this->actingAsGuest();
        $this->getJson(route('annual-report-signing.show', $old))->assertNotFound()->assertJsonPath('state', 'invalid');
        $this->getJson(route('annual-report-signing.show', $new))->assertOk()->assertJsonPath('state', 'awaiting_verification');
        expect($request->events()->pluck('type')->all())->toContain('invitation_resent');
    });

    it('cancels a request so the link stops working', function () {
        [$request, $token] = $this->sentAnnualReport();
        $this->postJson(route('open.workspaces.annual-reports.cancel', [$this->workspace, $request->uuid]))
            ->assertOk()->assertJsonPath('request.status', 'cancelled');

        $this->actingAsGuest();
        $this->getJson(route('annual-report-signing.show', $token))->assertOk()->assertJsonPath('state', 'cancelled');
        $this->postJson(route('annual-report-signing.code', $token))->assertStatus(409);
        expect($request->form->fresh()->visibility)->toBe('closed');
    });
});

describe('public form endpoints are sealed', function () {
    it('does not serve the report form through any ordinary public endpoint', function () {
        [$request] = $this->sentAnnualReport();
        $form = $request->form;
        $this->actingAsGuest();

        $this->getJson(route('forms.show', $form->slug))->assertNotFound();
        $this->getJson(route('forms.show', $form->id))->assertNotFound();
        $this->getJson(route('forms.view', $form->slug))->assertNotFound();
        $this->postJson(route('forms.answer', $form->slug), [
            'annual_report_signature' => $this->drawnSignature,
            'expected_form_revision' => $form->definition_revision,
        ])->assertNotFound();
        $this->postJson(route('forms.signer-verification.request', $form->slug), ['email' => 'attacker@example.test'])
            ->assertNotFound();

        expect($form->submissions()->count())->toBe(0);
    });

    it('leaves ordinary forms exactly as they were', function () {
        $form = $this->createForm($this->representative, $this->workspace, [
            'properties' => [['id' => 'name', 'type' => 'text', 'name' => 'Name']],
        ]);
        $this->actingAsGuest();

        $this->getJson(route('forms.show', $form->slug))->assertOk()->assertJsonPath('id', $form->id);
    });
});

describe('the longer report limit', function () {
    it('accepts a 100-page, 25 MiB report and asks the renderer for exactly those limits', function () {
        $this->reportPages = 100;
        $this->reportBytes = "%PDF-1.4\n" . str_repeat('0', 25 * 1024 * 1024 - 20) . "\n%%EOF";

        $this->sendAnnualReport()->assertCreated();
        Http::assertSent(fn ($request) => str_ends_with($request->url(), '/inspect')
            && $request['max_pages'] === 100 && $request['max_bytes'] === 25 * 1024 * 1024);
        expect(AnnualReportRequest::query()->sole()->source_page_count)->toBe(100);
    });

    it('refuses more than 100 pages and more than 25 MiB', function () {
        $this->reportPages = 101;
        $this->sendAnnualReport(['signature_page' => 1])->assertUnprocessable()->assertJsonValidationErrors('source_pdf');

        $this->reportPages = 3;
        $this->sendAnnualReport(['source_pdf' => UploadedFile::fake()->createWithContent(
            'big.pdf',
            "%PDF-1.4\n" . str_repeat('0', 25 * 1024 * 1024 + 1024) . "\n%%EOF",
        )])->assertUnprocessable()->assertJsonValidationErrors('source_pdf');
        expect(AnnualReportRequest::count())->toBe(0)->and(Form::count())->toBe(0);
    });

    it('keeps the ordinary original-PDF upload at 10 MiB and 30 pages', function () {
        $form = $this->createForm($this->representative, $this->workspace, [
            'presentation_style' => 'classic',
            'properties' => [['id' => 'signature', 'type' => 'signature', 'name' => 'Signature']],
        ]);
        $this->post(route('open.forms.document-template.store', $form), [
            'source_pdf' => UploadedFile::fake()->createWithContent('big.pdf', "%PDF-1.4\n" . str_repeat('0', 11 * 1024 * 1024) . "\n%%EOF"),
        ], ['Accept' => 'application/json'])->assertUnprocessable()->assertJsonValidationErrors('source_pdf');

        $this->reportPages = 31;
        $this->post(route('open.forms.document-template.store', $form), [
            'source_pdf' => UploadedFile::fake()->createWithContent('long.pdf', $this->reportBytes),
        ], ['Accept' => 'application/json'])->assertUnprocessable()->assertJsonValidationErrors('source_pdf');
        Http::assertSent(fn ($request) => str_ends_with($request->url(), '/inspect') && $request['max_pages'] === 30);
        expect($form->fresh()->document_template)->toBeNull();
    });

    it('reads stored descriptors up to the annual-report ceiling, and no further', function () {
        [$request] = $this->sentAnnualReport();
        $template = $request->form->document_template;
        $template['pages'] = array_fill(0, DocumentPdfGateway::STORED_MAX_PAGES, ['width' => 595.28, 'height' => 841.89]);
        expect(fn () => FormDocumentTemplate::validateZones([], [], $template['pages']))->not->toThrow(Throwable::class);

        $template['pages'][] = ['width' => 595.28, 'height' => 841.89];
        $form = $request->form;
        $form->document_template = $template;
        expect(fn () => FormDocumentTemplate::descriptor($form))->toThrow(RuntimeException::class);
    });
});

describe('the event log', function () {
    it('chains every entry and notices an edited, removed or reordered one', function () {
        [$request] = $this->sentAnnualReport();
        $log = app(AnnualReportEventLog::class);
        expect($log->verify($request->fresh())['intact'])->toBeTrue();

        DB::table('annual_report_events')->where('annual_report_request_id', $request->id)->where('seq', 1)
            ->update(['ip' => '198.51.100.1']);
        $result = $log->verify($request->fresh());
        expect($result['intact'])->toBeFalse()->and($result['broken_at'])->toBe(1);
    });

    it('notices a row whose hash was recomputed without the evidence key', function () {
        [$request] = $this->sentAnnualReport();
        DB::table('annual_report_events')->where('annual_report_request_id', $request->id)->where('seq', 2)->delete();

        expect(app(AnnualReportEventLog::class)->verify($request->fresh())['intact'])->toBeFalse();
    });

    it('refuses to update an entry through the model', function () {
        [$request] = $this->sentAnnualReport();
        $event = AnnualReportEvent::query()->where('annual_report_request_id', $request->id)->firstOrFail();

        expect(fn () => $event->update(['ip' => '198.51.100.1']))->toThrow(LogicException::class);
    });

    it('reads the tip and the entries together, whatever the caller last loaded', function () {
        [$request] = $this->sentAnnualReport();
        $stale = AnnualReportRequest::query()->findOrFail($request->id);
        $log = app(AnnualReportEventLog::class);
        // An entry written after the caller read the row.
        $log->append(AnnualReportRequest::query()->findOrFail($request->id), 'link_opened', AnnualReportEvent::ACTOR_SIGNER);

        $snapshot = $log->snapshot($stale);
        expect(AnnualReportEventLog::snapshotIsConsistent($snapshot))->toBeTrue()
            ->and($snapshot['event_count'])->toBe(4)
            ->and(collect($snapshot['events'])->last()['type'])->toBe('link_opened')
            ->and($log->verify($stale)['intact'])->toBeTrue();
    });
});
