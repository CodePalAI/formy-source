<?php

use App\Mail\AnnualReport\AnnualReportInvitationMail;
use App\Mail\AnnualReport\AnnualReportSignedCopyMail;
use App\Mail\Forms\SignerIdentityCodeMail;
use App\Models\AnnualReport\AnnualReportRequest;
use App\Models\Forms\FormSubmission;
use App\Services\AnnualReport\AnnualReportAccessToken;
use App\Services\AnnualReport\AnnualReportEventLog;
use App\Services\AnnualReport\AnnualReportLockedException;
use App\Services\AnnualReport\AnnualReportPasscodeRejectedException;
use App\Services\AnnualReport\AnnualReportSigning;
use App\Services\AnnualReport\AnnualReportStatements;
use App\Services\Pdf\SubmissionPdfRenderer;
use App\Services\Signature\SignatureEvidenceIntegrity;
use App\Services\Signature\SignatureEvidenceVerifier;
use Illuminate\Http\Exceptions\HttpResponseException;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Mail;
use Tests\Helpers\AnnualReports;

uses(AnnualReports::class);

beforeEach(function () {
    $this->prepareAnnualReports();
});

describe('identity before the document (2.2.3, 2.3.1)', function () {
    it('shows only who is asking until a code is verified', function () {
        [$request, $token] = $this->sentAnnualReport();
        $this->actingAsGuest();

        $state = $this->getJson(route('annual-report-signing.show', $token))->assertOk()->json();
        expect($state['state'])->toBe('awaiting_verification')
            ->and($state['identity']['methods'])->toBe(['otp'])
            ->and($state['identity']['destination_hint'])->toBe('c*****@example.test')
            ->and($state['sender']['name'])->toBe($this->representative->name)
            ->and(json_encode($state, JSON_UNESCAPED_UNICODE))
            ->not->toContain('ישראלה')->not->toContain('report-2025.pdf')->not->toContain('source_url')
            ->not->toContain('annual_report_signature')->not->toContain($request->source_sha256);

        $this->getJson(route('annual-report-signing.document', $token))->assertUnauthorized()
            ->assertJsonPath('state', 'verification_required');
        $this->getJson(route('annual-report-signing.document', $token), $this->accessHeader('forged.token'))
            ->assertUnauthorized();
        expect($request->fresh()->status)->toBe('opened')
            ->and($request->events()->pluck('type')->all())->toContain('link_opened');
    });

    it('sends the code to the client email the representative gave, never one from the request', function () {
        [$request, $token] = $this->sentAnnualReport();
        $this->actingAsGuest();

        $this->postJson(route('annual-report-signing.code', $token), ['email' => 'attacker@example.test'])
            ->assertOk()->assertJsonPath('channel', 'email');
        Mail::assertSent(SignerIdentityCodeMail::class, fn ($mail) => $mail->hasTo('client@example.test'));
        Mail::assertNotSent(SignerIdentityCodeMail::class, fn ($mail) => $mail->hasTo('attacker@example.test'));
        $this->postJson(route('annual-report-signing.code', $token))->assertStatus(429);

        expect($request->events()->pluck('type')->all())->toContain('code_sent')->toContain('code_send_refused')
            ->and(json_encode($request->events()->get()->toArray()))->not->toContain($this->lastCode());
    });

    it('refuses a wrong code, then releases the document for the right one', function () {
        [$request, $token] = $this->sentAnnualReport();
        $this->actingAsGuest();
        $this->postJson(route('annual-report-signing.code', $token))->assertOk();
        $code = $this->lastCode();
        $wrong = $code === '000000' ? '111111' : '000000';

        $this->postJson(route('annual-report-signing.verify', $token), ['code' => $wrong])
            ->assertUnprocessable()->assertJsonValidationErrors('code');
        $access = $this->postJson(route('annual-report-signing.verify', $token), ['code' => $code])
            ->assertOk()->assertJsonPath('state', 'verified')->json('access_token');

        $this->getJson(route('annual-report-signing.show', $token), $this->accessHeader($access))
            ->assertOk()->assertJsonPath('state', 'verified')->assertJsonPath('identity.verified', true);
        $document = $this->getJson(route('annual-report-signing.document', $token), $this->accessHeader($access))
            ->assertOk()
            ->assertJsonPath('client_name', 'ישראלה ישראלי')
            ->assertJsonPath('document_template.sha256', $request->source_sha256)
            ->assertJsonPath('fields.0.type', 'signature')
            ->assertJsonPath('read_confirmation.confirmed', false)
            ->json();

        $source = parse_url($document['document_template']['source_url']);
        $this->get($source['path'] . '?' . $source['query'])->assertOk()
            ->assertHeader('Content-Type', 'application/pdf')
            ->assertContent($this->reportBytes);
        $this->get($source['path'] . '?' . str_replace('session=', 'session=x', $source['query']))->assertForbidden();

        expect($request->fresh()->status)->toBe('verified')
            ->and($request->events()->pluck('type')->all())
            ->toContain('code_failed')->toContain('code_verified')->toContain('document_opened')->toContain('document_source_served');
    });

    it('ends an older session when the client verifies again elsewhere', function () {
        [, $token] = $this->sentAnnualReport();
        $first = $this->verifyAsClient($token);
        $this->travel(31)->seconds();
        $second = $this->verifyAsClient($token);

        $this->getJson(route('annual-report-signing.document', $token), $this->accessHeader($first))->assertUnauthorized();
        $this->getJson(route('annual-report-signing.document', $token), $this->accessHeader($second))->assertOk();
    });

    it('expires the session after its lifetime', function () {
        [, $token] = $this->sentAnnualReport();
        $access = $this->verifyAsClient($token);
        $this->travel((int) config('annual_report.access_ttl_seconds') + 1)->seconds();

        $this->getJson(route('annual-report-signing.document', $token), $this->accessHeader($access))->assertUnauthorized();
    });

    it('opens with a pre-agreed detail, and locks the link after repeated wrong guesses', function () {
        [$request, $token] = $this->sentAnnualReport([
            'identity_method' => AnnualReportRequest::METHOD_PASSCODE,
            'passcode' => '01/02/2015',
            'passcode_hint' => 'תאריך הנפקת תעודת הזהות',
        ]);
        $this->actingAsGuest();
        $this->getJson(route('annual-report-signing.show', $token))
            ->assertJsonPath('identity.methods', ['passcode'])
            ->assertJsonPath('identity.passcode_hint', 'תאריך הנפקת תעודת הזהות');
        $this->postJson(route('annual-report-signing.code', $token))->assertUnprocessable();

        $this->postJson(route('annual-report-signing.verify', $token), ['passcode' => '02/02/2015'])
            ->assertUnprocessable()->assertJsonPath('attempts_left', 4);
        foreach (range(1, 3) as $_) {
            $this->postJson(route('annual-report-signing.verify', $token), ['passcode' => '02/02/2015'])->assertUnprocessable();
        }
        $this->postJson(route('annual-report-signing.verify', $token), ['passcode' => '02/02/2015'])
            ->assertStatus(423)->assertJsonPath('state', 'locked');
        $this->postJson(route('annual-report-signing.verify', $token), ['passcode' => '01/02/2015'])->assertStatus(423);
        expect($request->events()->pluck('type')->all())->toContain('passcode_failed')->toContain('access_locked');

        $this->travel(31)->minutes();
        $access = $this->postJson(route('annual-report-signing.verify', $token), ['passcode' => '01.02.2015'])
            ->assertOk()->json('access_token');
        $this->getJson(route('annual-report-signing.document', $token), $this->accessHeader($access))->assertOk();
        Mail::assertNotSent(SignerIdentityCodeMail::class);
    });

    it('keeps a verified signer in when someone else holding the link guesses wrong', function () {
        [, $token] = $this->sentAnnualReport([
            'identity_method' => AnnualReportRequest::METHOD_PASSCODE,
            'passcode' => '01/02/2015',
            'passcode_hint' => 'תאריך הנפקת תעודת הזהות',
        ]);
        $this->actingAsGuest();
        $access = $this->postJson(route('annual-report-signing.verify', $token), ['passcode' => '01/02/2015'])
            ->assertOk()->json('access_token');
        foreach (range(1, 5) as $_) {
            $this->postJson(route('annual-report-signing.verify', $token), ['passcode' => '09/09/2009']);
        }

        $this->getJson(route('annual-report-signing.show', $token))->assertJsonPath('state', 'locked');
        $this->getJson(route('annual-report-signing.show', $token), $this->accessHeader($access))->assertJsonPath('state', 'verified');
        $this->getJson(route('annual-report-signing.document', $token), $this->accessHeader($access))->assertOk();
    });

    it('judges each guess against the current lock, so parallel guesses can neither outnumber nor lift it', function () {
        [$request] = $this->sentAnnualReport([
            'identity_method' => AnnualReportRequest::METHOD_PASSCODE,
            'passcode' => '01/02/2015',
            'passcode_hint' => 'תאריך הנפקת תעודת הזהות',
        ]);
        // Seven guesses whose requests all read the row before any of them
        // failed, and an eighth that brings the right answer.
        $stale = collect(range(1, 8))->map(fn () => AnnualReportRequest::query()->findOrFail($request->id));
        $right = $stale->pop();
        $signing = app(AnnualReportSigning::class);
        $http = Request::create('/', 'POST', server: ['REMOTE_ADDR' => '198.51.100.66']);

        $outcomes = $stale->map(function (AnnualReportRequest $model) use ($signing, $http) {
            try {
                $signing->verify($model, $http, null, '09/09/2009');
            } catch (AnnualReportPasscodeRejectedException) {
                return 'rejected';
            } catch (AnnualReportLockedException) {
                return 'locked';
            }

            return 'verified';
        })->all();

        expect($outcomes)->toBe(['rejected', 'rejected', 'rejected', 'rejected', 'locked', 'locked', 'locked']);
        $lockedUntil = $request->fresh()->locked_until;
        expect($lockedUntil?->isFuture())->toBeTrue();

        // Even the right answer waits for the lock to run out.
        expect(fn () => $signing->verify($right, $http, null, '01/02/2015'))->toThrow(AnnualReportLockedException::class);
        $request->refresh();
        expect($request->locked_until->equalTo($lockedUntil))->toBeTrue()
            ->and($request->identity_verification)->toBeNull()
            ->and($request->events()->where('type', 'passcode_failed')->count())->toBe(5)
            ->and($request->events()->where('type', 'passcode_verified')->count())->toBe(0);
    });

    it('does not lift a lock that landed while a successful check was running', function () {
        [$request, $token] = $this->sentAnnualReport();
        $this->actingAsGuest();
        $this->postJson(route('annual-report-signing.code', $token))->assertOk();
        $model = AnnualReportRequest::query()->findOrFail($request->id);
        // As though someone else's fifth wrong guess locked the link meanwhile.
        $until = now()->addMinutes(30)->startOfSecond();
        DB::table('annual_report_requests')->where('id', $request->id)->update(['locked_until' => $until]);

        app(AnnualReportSigning::class)->verify($model, Request::create('/', 'POST'), $this->lastCode(), null);

        expect($request->fresh()->locked_until->equalTo($until))->toBeTrue()
            ->and($request->fresh()->identity_verification['methods'] ?? null)->toBe(['email_otp']);
    });

    it('needs both the code and the pre-agreed detail when the representative asked for both', function () {
        [, $token] = $this->sentAnnualReport([
            'identity_method' => AnnualReportRequest::METHOD_BOTH,
            'passcode' => '1234',
            'passcode_hint' => 'ארבע הספרות האחרונות של תעודת הזהות',
        ]);
        $this->actingAsGuest();
        $this->postJson(route('annual-report-signing.code', $token))->assertOk();
        $code = $this->lastCode();

        $this->postJson(route('annual-report-signing.verify', $token), ['code' => $code])
            ->assertUnprocessable()->assertJsonValidationErrors('passcode');
        $this->postJson(route('annual-report-signing.verify', $token), ['passcode' => '1234'])
            ->assertUnprocessable()->assertJsonValidationErrors('code');
        $this->postJson(route('annual-report-signing.verify', $token), ['code' => $code, 'passcode' => '1234'])->assertOk();
    });
});

describe('read confirmation (2.3.3)', function () {
    it('refuses to sign before the signer confirms reading, and records the exact wording', function () {
        [$request, $token] = $this->sentAnnualReport();
        $access = $this->verifyAsClient($token);
        $document = $this->getJson(route('annual-report-signing.document', $token), $this->accessHeader($access))->json();

        $this->postJson(route('annual-report-signing.sign', $token), $this->signPayload($document), $this->accessHeader($access))
            ->assertUnprocessable()->assertJsonValidationErrors('read_confirmation');
        $this->postJson(route('annual-report-signing.read-confirmation', $token), [
            'version' => $document['read_confirmation']['version'],
            'sha256' => str_repeat('b', 64),
            'document_sha256' => $document['document_template']['sha256'],
        ], $this->accessHeader($access))->assertUnprocessable()->assertJsonValidationErrors('read_confirmation');

        $statement = app(AnnualReportStatements::class)->readConfirmation();
        expect($document['read_confirmation']['text'])->toBe('קראתי את המסמך שהוצג לי לפני החתימה עליו.')
            ->and($document['read_confirmation']['sha256'])->toBe(hash('sha256', $statement['text']));

        $this->travel(5)->seconds();
        $this->postJson(route('annual-report-signing.read-confirmation', $token), [
            'version' => $document['read_confirmation']['version'],
            'sha256' => $document['read_confirmation']['sha256'],
            'document_sha256' => $document['document_template']['sha256'],
        ], $this->accessHeader($access))->assertOk();
        $read = $request->fresh()->read_confirmation;

        expect($read['sha256'])->toBe($statement['sha256'])
            ->and($read['text'])->toBe($statement['text'])
            ->and($read['confirmed_at'])->toBe(now()->toIso8601String())
            ->and($read['ip'])->toBe('127.0.0.1')
            ->and($request->events()->pluck('type')->all())->toContain('signature_rejected')->toContain('read_confirmed');
    });

    it('does not carry a read confirmation over to a new session', function () {
        [, $token] = $this->sentAnnualReport();
        $first = $this->verifyAsClient($token);
        $this->openAndConfirm($token, $first);
        $this->travel(31)->seconds();
        $second = $this->verifyAsClient($token);
        $document = $this->getJson(route('annual-report-signing.document', $token), $this->accessHeader($second))
            ->assertJsonPath('read_confirmation.confirmed', false)->json();

        $this->postJson(route('annual-report-signing.sign', $token), $this->signPayload($document), $this->accessHeader($second))
            ->assertUnprocessable()->assertJsonValidationErrors('read_confirmation');
    });

    it('cannot confirm reading a document the session never opened', function () {
        [$request, $token] = $this->sentAnnualReport();
        $access = $this->verifyAsClient($token);
        $statement = app(AnnualReportStatements::class)->readConfirmation();

        $this->postJson(route('annual-report-signing.read-confirmation', $token), [
            'version' => $statement['version'],
            'sha256' => $statement['sha256'],
            'document_sha256' => $request->source_sha256,
        ], $this->accessHeader($access))->assertUnprocessable();
    });
});

describe('signing and the signing path (2.4.1)', function () {
    it('signs through the ordinary pipeline and seals the signing path into the evidence', function () {
        [$request, $token] = $this->sentAnnualReport([], ['REMOTE_ADDR' => '203.0.113.7']);
        $access = $this->verifyAsClient($token);
        $document = $this->openAndConfirm($token, $access);

        $response = $this->withServerVariables(['REMOTE_ADDR' => '198.51.100.23'])
            ->postJson(route('annual-report-signing.sign', $token), $this->signPayload($document), $this->accessHeader($access))
            ->assertOk()->assertJsonPath('state', 'signed');

        $request->refresh();
        $submission = FormSubmission::query()->findOrFail($request->form_submission_id);
        $evidence = $submission->meta['signature_evidence'];
        $path = $evidence['annual_report'];

        expect($response->json('reference'))->toBe($submission->public_id)
            ->and($request->status)->toBe('signed')
            ->and($submission->is_signed)->toBeTrue()
            ->and($submission->data['annual_report_signature'] ?? null)->not->toBeNull()
            ->and($evidence['ip_address'])->toBe('198.51.100.23')
            ->and($evidence['consent']['accepted'])->toBeTrue()
            ->and($evidence['form_snapshot']['document_template']['sha256'])->toBe($request->source_sha256)
            ->and(SignatureEvidenceIntegrity::verify($submission, $evidence))->toBe('verified')
            // The signing path: creator, creation time, sender and their IP.
            ->and($path['document']['created_by']['name'])->toBe($this->representative->name)
            ->and($path['document']['created_by']['email'])->toBe($this->representative->email)
            ->and($path['document']['created_at'])->toBe($request->created_at->toIso8601String())
            ->and($path['document']['created_ip'])->toBe('203.0.113.7')
            ->and($path['sender']['ip'])->toBe('203.0.113.7')
            ->and($path['sender']['email'])->toBe($this->representative->email)
            ->and($path['signer']['email'])->toBe('client@example.test')
            ->and($path['document']['sha256'])->toBe($request->source_sha256)
            ->and($path['initial_identification']['method'])->toBe('in_person')
            ->and($path['identity_verification']['methods'])->toBe(['email_otp'])
            ->and($path['read_confirmation']['sha256'])->toBe(app(AnnualReportStatements::class)->readConfirmation()['sha256'])
            ->and($path['event_log']['events'])->not->toBeEmpty()
            ->and(collect($path['event_log']['events'])->pluck('type')->all())
            ->toContain('request_created')->toContain('code_verified')->toContain('read_confirmed')->toContain('signature_submitted')
            ->and(AnnualReportEventLog::snapshotIsConsistent($path['event_log']))->toBeTrue()
            ->and($evidence['identity']['email'])->toBe('client@example.test')
            ->and($evidence['identity']['method'])->toBe('email_otp');

        // The evidence is sealed: editing the signing path afterwards fails the check.
        $tampered = $evidence;
        $tampered['annual_report']['sender']['ip'] = '192.0.2.1';
        expect(SignatureEvidenceIntegrity::verify($submission, $tampered))->toBe('failed');

        $verification = SignatureEvidenceVerifier::verify($submission);
        expect($verification['checks']['document_integrity'])->toBe('verified')
            ->and($verification['checks']['evidence_authentication'])->toBe('verified')
            ->and($verification['checks']['event_log'])->toBe('verified');
        expect(app(AnnualReportEventLog::class)->verify($request)['intact'])->toBeTrue();
    });

    it('accepts only a drawn PNG signature with consent, against the reviewed document', function (array $override, string $error) {
        [$request, $token] = $this->sentAnnualReport();
        $access = $this->verifyAsClient($token);
        $document = $this->openAndConfirm($token, $access);

        $this->postJson(route('annual-report-signing.sign', $token), $this->signPayload($document, $override), $this->accessHeader($access))
            ->assertUnprocessable()->assertJsonValidationErrors($error);
        expect($request->fresh()->status)->toBe('verified')
            ->and($request->form->submissions()->count())->toBe(0);
    })->with([
        'typed name' => [['signature' => 'typed:ישראלה ישראלי'], 'signature'],
        'uploaded file name' => [['signature' => 'signature_1234.png'], 'signature'],
        'no consent' => [['consent' => ['accepted' => false]], 'signature_consent'],
        'stale document' => [['document_template_hash' => str_repeat('c', 64)], 'document_template_hash'],
    ]);

    it('names a colleague who sent the link again as the sender, beside that send\'s own IP', function () {
        [$request] = $this->sentAnnualReport([], ['REMOTE_ADDR' => '203.0.113.7']);
        $colleague = $this->createUser(['name' => 'יוסי לוי', 'email' => 'yossi@example.test']);
        $colleague->workspaces()->attach($this->workspace->id, ['role' => 'user']);
        config(['annual_report.user_ids' => [$this->representative->id, $colleague->id]]);
        Mail::fake();

        $this->actingAsGuest();
        $this->actingAsUser($colleague);
        $this->withServerVariables(['REMOTE_ADDR' => '192.0.2.44'])
            ->postJson(route('open.workspaces.annual-reports.resend', [$this->workspace, $request->uuid]))
            ->assertOk()
            ->assertJsonPath('request.sent_by.email', 'yossi@example.test')
            ->assertJsonPath('request.sent_ip', '192.0.2.44')
            ->assertJsonPath('request.created_by.email', $this->representative->email)
            ->assertJsonPath('request.created_ip', '203.0.113.7');
        Mail::assertQueued(AnnualReportInvitationMail::class, fn ($mail) => $mail->senderName === 'יוסי לוי'
            && $mail->build()->hasReplyTo('yossi@example.test'));
        $token = $this->linkTokenFor($request);

        $this->withServerVariables(['REMOTE_ADDR' => '198.51.100.23']);
        $access = $this->verifyAsClient($token);
        $this->getJson(route('annual-report-signing.show', $token))->assertJsonPath('sender.name', 'יוסי לוי');
        $document = $this->openAndConfirm($token, $access);
        $this->postJson(route('annual-report-signing.sign', $token), $this->signPayload($document), $this->accessHeader($access))->assertOk();

        $path = FormSubmission::query()->findOrFail($request->fresh()->form_submission_id)->meta['signature_evidence']['annual_report'];
        expect($path['sender']['name'])->toBe('יוסי לוי')
            ->and($path['sender']['email'])->toBe('yossi@example.test')
            ->and($path['sender']['ip'])->toBe('192.0.2.44')
            ->and($path['document']['created_by']['email'])->toBe($this->representative->email)
            ->and($path['document']['created_ip'])->toBe('203.0.113.7');
        // The signed copy goes back to both of them.
        foreach (['yossi@example.test', $this->representative->email] as $email) {
            Mail::assertSent(AnnualReportSignedCopyMail::class, fn ($mail) => $mail->hasTo($email) && $mail->audience === 'representative');
        }
    });

    it('refuses a signature whose session was replaced while it was on its way', function () {
        [$request, $token] = $this->sentAnnualReport();
        $access = $this->verifyAsClient($token);
        $document = $this->openAndConfirm($token, $access);
        $session = app(AnnualReportAccessToken::class)->verify($access, $request->fresh());
        $this->travel(31)->seconds();
        // The controller let it in; then the client verified again on another device.
        $this->verifyAsClient($token);

        try {
            app(AnnualReportSigning::class)->sign($request->fresh(), $session, Request::create('/', 'POST'), $this->signPayload($document));
            $this->fail('A replaced session signed.');
        } catch (HttpResponseException $exception) {
            expect($exception->getResponse()->getStatusCode())->toBe(401)
                ->and($exception->getResponse()->getData(true)['state'])->toBe('verification_required');
        }

        $request->refresh();
        expect($request->status)->toBe('verified')
            ->and($request->form->submissions()->count())->toBe(0)
            ->and($request->events()->where('type', 'signature_rejected')->get()->last()->meta['reason'] ?? null)->toBe('session_replaced');
    });

    it('takes one signature only', function () {
        [, $token] = $this->sentAnnualReport();
        $access = $this->verifyAsClient($token);
        $document = $this->openAndConfirm($token, $access);
        $this->postJson(route('annual-report-signing.sign', $token), $this->signPayload($document), $this->accessHeader($access))->assertOk();

        $this->postJson(route('annual-report-signing.sign', $token), $this->signPayload($document), $this->accessHeader($access))
            ->assertStatus(409)->assertJsonPath('state', 'signed');
        $this->getJson(route('annual-report-signing.document', $token), $this->accessHeader($access))->assertStatus(409);
    });

    it('refuses to sign a report whose PDF was replaced after sending, and logs it', function () {
        [$request, $token] = $this->sentAnnualReport();
        $access = $this->verifyAsClient($token);
        $form = $request->form;
        $template = $form->document_template;
        $template['sha256'] = str_repeat('d', 64);
        DB::table('forms')->where('id', $form->id)->update(['document_template' => json_encode($template)]);

        $this->getJson(route('annual-report-signing.document', $token), $this->accessHeader($access))
            ->assertStatus(409)->assertJsonPath('state', 'document_changed');
        expect($request->events()->pluck('type')->all())->toContain('document_change_detected');
        $this->actingAsUser($this->representative);
        $this->getJson(route('open.workspaces.annual-reports.show', [$this->workspace, $request->uuid]))
            ->assertOk()->assertJsonPath('request.document_integrity', 'changed');
    });
});

describe('copies of the signed report (2.4.2, 2.4.3)', function () {
    it('sends the signed PDF with its certificate to both parties, whatever the form settings say', function () {
        [$request, $token] = $this->sentAnnualReport();
        $access = $this->verifyAsClient($token);
        $document = $this->openAndConfirm($token, $access);
        // Even an owner who switched every delivery off still gets the copies.
        $request->form->forceFill(['pdf_settings' => array_merge($request->form->pdf_settings, [
            'attach_to_owner_email' => false, 'attach_to_respondent_email' => false,
        ])])->saveQuietly();

        $this->postJson(route('annual-report-signing.sign', $token), $this->signPayload($document), $this->accessHeader($access))->assertOk();

        $signed = "%PDF-1.4\nsigned annual report\n%%EOF";
        Mail::assertSent(AnnualReportSignedCopyMail::class, fn ($mail) => $mail->hasTo('client@example.test')
            && $mail->audience === 'signer' && $mail->pdfBytes === $signed && $mail->pdfSha256 === hash('sha256', $signed));
        Mail::assertSent(AnnualReportSignedCopyMail::class, fn ($mail) => $mail->hasTo($this->representative->email)
            && $mail->audience === 'representative' && $mail->pdfBytes === $signed);
        Http::assertSent(fn ($http) => str_ends_with($http->url(), '/__pdf/render')
            && ($http['signature_evidence']['annual_report']['sender']['ip'] ?? null) === '127.0.0.1'
            && ($http['signature_evidence']['annual_report']['document']['created_by']['email'] ?? null) === $this->representative->email);

        $request->refresh();
        expect($request->copies['signer']['pdf_sha256'])->toBe(hash('sha256', $signed))
            ->and($request->copies['representative']['attached'])->toBeTrue()
            ->and($request->events()->pluck('type')->all())
            ->toContain('signed_copy_emailed_to_signer')->toContain('signed_copy_emailed_to_representative');
    });

    it('sends the representative copy only to people still in the workspace', function () {
        [$request] = $this->sentAnnualReport();
        $colleague = $this->createUser(['email' => 'left@example.test']);
        $colleague->workspaces()->attach($this->workspace->id, ['role' => 'user']);
        config(['annual_report.user_ids' => [$this->representative->id, $colleague->id]]);
        Mail::fake();
        $this->actingAsGuest();
        $this->actingAsUser($colleague);
        $this->postJson(route('open.workspaces.annual-reports.resend', [$this->workspace, $request->uuid]))->assertOk();
        $token = $this->linkTokenFor($request);
        // The colleague who sent it leaves the office before the client signs.
        $colleague->workspaces()->detach($this->workspace->id);

        $access = $this->verifyAsClient($token);
        $document = $this->openAndConfirm($token, $access);
        $this->postJson(route('annual-report-signing.sign', $token), $this->signPayload($document), $this->accessHeader($access))->assertOk();

        Mail::assertSent(AnnualReportSignedCopyMail::class, fn ($mail) => $mail->hasTo($this->representative->email) && $mail->audience === 'representative');
        Mail::assertNotSent(AnnualReportSignedCopyMail::class, fn ($mail) => $mail->hasTo('left@example.test'));
    });

    it('offers the signed copy for download on the final screen, and logs each download', function () {
        [$request, $token] = $this->sentAnnualReport();
        $access = $this->verifyAsClient($token);
        $document = $this->openAndConfirm($token, $access);
        $this->postJson(route('annual-report-signing.sign', $token), $this->signPayload($document), $this->accessHeader($access))->assertOk();

        $this->getJson(route('annual-report-signing.signed-pdf.status', $token), $this->accessHeader($access))
            ->assertOk()->assertJsonPath('ready', true);
        $this->get(route('annual-report-signing.signed-pdf', $token), $this->accessHeader($access))
            ->assertOk()->assertHeader('Content-Type', 'application/pdf')
            ->assertContent("%PDF-1.4\nsigned annual report\n%%EOF");
        $this->get(route('annual-report-signing.signed-pdf', $token))->assertUnauthorized();

        $this->actingAsUser($this->representative);
        $this->get(route('open.workspaces.annual-reports.signed-pdf', [$this->workspace, $request->uuid]))
            ->assertOk()->assertHeader('Content-Type', 'application/pdf');

        $downloads = $request->events()->where('type', 'signed_copy_downloaded')->get();
        expect($downloads->pluck('actor')->all())->toBe(['signer', 'representative']);
    });

    it('lets the signer come back later, verify again and download their copy', function () {
        [$request, $token] = $this->sentAnnualReport();
        $this->withServerVariables(['REMOTE_ADDR' => '198.51.100.23']);
        $access = $this->verifyAsClient($token);
        $document = $this->openAndConfirm($token, $access);
        $this->postJson(route('annual-report-signing.sign', $token), $this->signPayload($document), $this->accessHeader($access))->assertOk();
        $atSigning = $request->fresh()->identity_verification;
        $this->travel(2)->hours();

        $this->withServerVariables(['REMOTE_ADDR' => '192.0.2.99']);
        $this->getJson(route('annual-report-signing.show', $token))->assertOk()->assertJsonPath('state', 'signed');
        $later = $this->verifyAsClient($token);
        $this->get(route('annual-report-signing.signed-pdf', $token), $this->accessHeader($later))->assertOk();

        // The record keeps the verification that led to the signature; the
        // later one is in the event log.
        $this->actingAsUser($this->representative);
        $detail = $this->getJson(route('open.workspaces.annual-reports.show', [$this->workspace, $request->uuid]))
            ->assertOk()->json('request');
        expect($detail['identity_verification']['ip'])->toBe('198.51.100.23')
            ->and($detail['identity_verification']['verified_at'])->toBe($atSigning['verified_at'])
            ->and($detail['identity_verification'])->not->toHaveKey('after_signing')->not->toHaveKey('session_id')
            ->and(collect($detail['events'])->where('type', 'code_verified')->pluck('ip')->values()->all())
            ->toBe(['198.51.100.23', '192.0.2.99']);
    });
});

describe('the representative record', function () {
    it('heals a signature whose request was never marked signed', function () {
        [$request, $token] = $this->sentAnnualReport();
        $access = $this->verifyAsClient($token);
        $document = $this->openAndConfirm($token, $access);
        $this->postJson(route('annual-report-signing.sign', $token), $this->signPayload($document), $this->accessHeader($access))->assertOk();
        // As if the process died between the committed response and the request update.
        DB::table('annual_report_requests')->where('id', $request->id)->update([
            'status' => 'verified', 'signed_at' => null, 'form_submission_id' => null,
        ]);

        $this->getJson(route('annual-report-signing.show', $token))->assertOk()->assertJsonPath('state', 'signed');
        $request->refresh();
        expect($request->status)->toBe('signed')
            ->and($request->form_submission_id)->not->toBeNull()
            ->and($request->events()->where('type', 'signed')->get()->last()->meta['reconciled'] ?? null)->toBeTrue()
            ->and(app(AnnualReportEventLog::class)->verify($request)['intact'])->toBeTrue();
    });

    it('shows the whole event log, in order, with server times and both parties', function () {
        [$request, $token] = $this->sentAnnualReport();
        $access = $this->verifyAsClient($token);
        $document = $this->openAndConfirm($token, $access);
        $this->postJson(route('annual-report-signing.sign', $token), $this->signPayload($document), $this->accessHeader($access))->assertOk();

        $this->actingAsUser($this->representative);
        $detail = $this->getJson(route('open.workspaces.annual-reports.show', [$this->workspace, $request->uuid]))
            ->assertOk()->json('request');

        expect($detail['status'])->toBe('signed')
            ->and($detail['event_log']['intact'])->toBeTrue()
            ->and(collect($detail['events'])->pluck('seq')->all())->toBe(range(0, count($detail['events']) - 1))
            ->and(collect($detail['events'])->pluck('actor')->unique()->sort()->values()->all())
            ->toBe(['representative', 'signer', 'system'])
            ->and($detail['signed_pdf']['available'])->toBeTrue()
            ->and($detail['read_confirmation'])->not->toHaveKey('session_id')
            ->and($detail['identity_verification'])->not->toHaveKey('session_id');
    });
});
