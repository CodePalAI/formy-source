<?php

declare(strict_types=1);

namespace App\Services\AnnualReport;

use App\Exceptions\PlanLimitException;
use App\Models\AnnualReport\AnnualReportEvent;
use App\Models\AnnualReport\AnnualReportRequest;
use App\Models\Folder;
use App\Models\Forms\Form;
use App\Models\User;
use App\Models\Workspace;
use App\Service\Auth\EmailVerificationGate;
use App\Service\Forms\FormDefinitionOperations;
use App\Services\Messaging\OutboundMessage;
use App\Services\Messaging\PhoneNumber;
use App\Services\Messaging\RecipientConsent;
use App\Services\Pdf\DocumentPdfGateway;
use App\Services\Pdf\FormDocumentTemplate;
use Illuminate\Http\Request;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;
use RuntimeException;
use Throwable;

/**
 * The representative's side: send a report in one step, send it again, cancel.
 *
 * "Upload the report, enter the client's email or phone, send" creates, in
 * one action, everything the signing needs: a dedicated form (the report as
 * its original PDF, one drawn-signature field placed on the page the
 * representative chose, the certificate on, one response at most, closing
 * with the link), the request row with the attestation and the
 * server-captured creation context, and the invitation. Nothing is duplicated
 * by hand, and each client gets their own PDF.
 */
final class AnnualReportRequests
{
    public function __construct(
        private readonly AnnualReportEventLog $log,
        private readonly AnnualReportStatements $statements,
        private readonly AnnualReportInvitation $invitation,
        private readonly FormDefinitionOperations $definitions,
        private readonly DocumentPdfGateway $gateway,
    ) {
    }

    /**
     * @param  array<string,mixed>  $input  validated by AnnualReportController::store
     * @return array{request:AnnualReportRequest,token:string}
     */
    public function create(User $actor, Workspace $workspace, array $input, UploadedFile $file, Request $http): array
    {
        if (! EmailVerificationGate::canPublishForms($actor)) {
            throw ValidationException::withMessages(['client_email' => trans('annual_report.errors.email_unverified')]);
        }

        $statements = $this->statements->attestation();
        if (($input['attestation_version'] ?? null) !== $statements['version']) {
            throw ValidationException::withMessages(['attestation_version' => trans('annual_report.errors.attestation_version')]);
        }

        $phone = $this->phone($input);
        $bytes = (string) $file->get();
        $form = $this->createForm($actor, $workspace, $input);

        try {
            try {
                $pages = $this->gateway->inspect(
                    (int) $form->id,
                    $bytes,
                    DocumentPdfGateway::ANNUAL_REPORT_MAX_PAGES,
                    DocumentPdfGateway::ANNUAL_REPORT_MAX_SOURCE_BYTES,
                );
            } catch (ValidationException) {
                throw ValidationException::withMessages(['source_pdf' => trans('annual_report.errors.invalid_pdf')]);
            }
            if ((int) $input['signature_page'] > count($pages)) {
                throw ValidationException::withMessages(['signature_page' => trans('annual_report.errors.signature_page')]);
            }

            $token = Str::random(48);
            $context = AnnualReportEventLog::context($http);
            $request = DB::transaction(fn () => $this->persist(
                $actor,
                $workspace,
                $form,
                $input,
                $file,
                $bytes,
                $pages,
                $phone,
                $token,
                $context,
                $statements,
            ));
        } catch (Throwable $exception) {
            $this->discard($form);
            throw $exception;
        }

        // Granted only once the request exists, and never by a text field: it
        // is the representative's own statement, recorded like the owner's
        // confirmation on an SMS notification.
        if ($phone !== null && ($input['delivery_channel'] ?? null) === AnnualReportRequest::CHANNEL_SMS) {
            app(RecipientConsent::class)->grant(
                (int) $workspace->id,
                $phone,
                OutboundMessage::CHANNEL_SMS,
                'annual_report:' . $request->uuid,
            );
        }

        $this->invitation->send($request, $token, AnnualReportEventLog::context($http), (int) $actor->id, resent: false);

        return ['request' => $request->fresh(), 'token' => $token];
    }

    /**
     * A new link (the old one stops working) and a fresh invitation.
     *
     * @return array{request:AnnualReportRequest,token:string}
     */
    public function resend(User $actor, AnnualReportRequest $request, Request $http): array
    {
        $token = Str::random(48);
        $context = AnnualReportEventLog::context($http);

        $request = DB::transaction(function () use ($actor, $request, $token, $context) {
            $locked = AnnualReportRequest::query()->whereKey($request->id)->lockForUpdate()->firstOrFail();
            if ($locked->isSigned() || $locked->isCancelled()) {
                throw ValidationException::withMessages(['request' => trans('annual_report.errors.not_resendable')]);
            }
            $expiresAt = now()->addDays((int) config('annual_report.link_ttl_days', 30));
            $locked->forceFill([
                'token_hash' => AnnualReportRequest::hashToken($token),
                'token_issued_at' => now(),
                'expires_at' => $expiresAt,
                // A fresh link is a fresh start for the person holding it.
                'passcode_failures' => 0,
                'locked_until' => null,
                'identity_verification' => null,
                'read_confirmation' => null,
                // The sender and the sender's IP always describe the same
                // person: whoever sent this link, not whoever created the request.
                'sent_at' => now(),
                'sent_by' => self::person($actor),
                'sent_ip' => $context['ip'],
                'sent_user_agent' => $context['user_agent'],
            ])->save();
            Form::query()->whereKey($locked->form_id)->first()?->forceFill(['closes_at' => $expiresAt])->save();

            return $locked;
        });

        $this->invitation->send($request, $token, $context, (int) $actor->id, resent: true);

        return ['request' => $request->fresh(), 'token' => $token];
    }

    public function cancel(User $actor, AnnualReportRequest $request, Request $http): AnnualReportRequest
    {
        $request = DB::transaction(function () use ($request) {
            $locked = AnnualReportRequest::query()->whereKey($request->id)->lockForUpdate()->firstOrFail();
            if ($locked->isSigned()) {
                throw ValidationException::withMessages(['request' => trans('annual_report.errors.not_cancellable')]);
            }
            if (! $locked->isCancelled()) {
                $locked->forceFill(['status' => AnnualReportRequest::STATUS_CANCELLED, 'cancelled_at' => now()])->save();
                Form::query()->whereKey($locked->form_id)->first()?->forceFill(['visibility' => 'closed'])->save();
            }

            return $locked;
        });

        $this->log->append($request, 'request_cancelled', AnnualReportEvent::ACTOR_REPRESENTATIVE, [
            ...AnnualReportEventLog::context($http),
            'user_id' => $actor->id,
        ]);

        return $request->fresh();
    }

    /**
     * The client's mobile number, parsed on the server. SMS needs a mobile
     * number and the representative's statement that the client agreed.
     */
    private function phone(array $input): ?PhoneNumber
    {
        $raw = trim((string) ($input['client_phone'] ?? ''));
        $sms = ($input['delivery_channel'] ?? null) === AnnualReportRequest::CHANNEL_SMS;
        if ($raw === '') {
            if ($sms) {
                throw ValidationException::withMessages(['client_phone' => trans('annual_report.errors.sms_phone_required')]);
            }

            return null;
        }
        $phone = PhoneNumber::parse($raw, 'IL');
        if (! $phone instanceof PhoneNumber || ! $phone->supportsChannel(OutboundMessage::CHANNEL_SMS)) {
            throw ValidationException::withMessages(['client_phone' => trans('annual_report.errors.sms_phone_invalid')]);
        }
        if ($sms && ! filter_var($input['sms_consent'] ?? false, FILTER_VALIDATE_BOOLEAN)) {
            throw ValidationException::withMessages(['sms_consent' => trans('annual_report.errors.sms_consent_required')]);
        }

        return $phone;
    }

    /**
     * The report's own form, created through the native definition path (plan
     * cleaning, validation, creation events) as a draft, so it is never
     * reachable before its PDF and request exist.
     */
    private function createForm(User $actor, Workspace $workspace, array $input): Form
    {
        $client = trim((string) $input['client_name']);
        $year = isset($input['tax_year']) && $input['tax_year'] !== null && $input['tax_year'] !== '' ? (int) $input['tax_year'] : null;
        $title = $year !== null
            ? trans('annual_report.form.title_with_year', ['year' => $year, 'client' => $client], 'he')
            : trans('annual_report.form.title', ['client' => $client], 'he');

        $saved = $this->definitions->create($actor, $workspace, AnnualReportFormTemplate::definition(Str::limit($title, 250, '')));

        return $saved['form'];
    }

    /**
     * @param  list<array{width:float,height:float}>  $pages
     * @param  array{ip:?string,user_agent:?string}  $context
     */
    private function persist(
        User $actor,
        Workspace $workspace,
        Form $form,
        array $input,
        UploadedFile $file,
        string $bytes,
        array $pages,
        ?PhoneNumber $phone,
        string $token,
        array $context,
        array $statements,
    ): AnnualReportRequest {
        $locked = Form::query()->whereKey($form->id)->lockForUpdate()->firstOrFail();
        try {
            $template = FormDocumentTemplate::store($locked, $bytes, (string) $file->getClientOriginalName(), $pages);
        } catch (PlanLimitException) {
            throw ValidationException::withMessages(['source_pdf' => trans('annual_report.errors.storage')]);
        }

        $signatureField = AnnualReportFormTemplate::signatureField($locked);
        $template['zones'] = FormDocumentTemplate::validateZones([[
            'id' => (string) Str::uuid(),
            'field_id' => $signatureField['id'],
            'page' => (int) $input['signature_page'],
            'x' => (float) $input['signature_x'],
            'y' => (float) $input['signature_y'],
            'width' => (float) $input['signature_width'],
            'height' => (float) $input['signature_height'],
            'font_size' => 12,
        ]], $locked->properties ?? [], $template['pages']);

        $expiresAt = now()->addDays((int) config('annual_report.link_ttl_days', 30));
        $locked->forceFill([
            'document_template' => $template,
            'presentation_style' => 'classic',
            'pdf_settings' => AnnualReportFormTemplate::PDF_SETTINGS,
            'visibility' => 'public',
            'published_at' => now(),
            'closes_at' => $expiresAt,
            'folder_id' => $this->folder($workspace)->id,
        ])->save();

        $identification = (string) $input['attestation_identification'];
        $smsConsent = $phone !== null && ($input['delivery_channel'] ?? null) === AnnualReportRequest::CHANNEL_SMS;
        $agreed = $this->statements->attestationAgreed($identification, $smsConsent);
        $now = now();
        $attestation = [
            'version' => $statements['version'],
            'identification' => $identification,
            'contact_ownership' => true,
            'sms_consent' => $smsConsent,
            'statement_sha256' => $agreed['sha256'],
            'attested_at' => $now->toIso8601String(),
            'attested_by' => self::person($actor),
            'ip' => $context['ip'],
            'user_agent' => $context['user_agent'],
        ];

        $usesPasscode = in_array($input['identity_method'], [AnnualReportRequest::METHOD_PASSCODE, AnnualReportRequest::METHOD_BOTH], true);
        $request = AnnualReportRequest::create([
            'uuid' => (string) Str::uuid(),
            'workspace_id' => $workspace->id,
            'form_id' => $locked->id,
            'created_by' => $actor->id,
            'client_name' => trim((string) $input['client_name']),
            'client_email' => strtolower(trim((string) $input['client_email'])),
            'client_phone' => $phone?->e164,
            'tax_year' => isset($input['tax_year']) && $input['tax_year'] !== '' ? (int) $input['tax_year'] : null,
            'delivery_channel' => $smsConsent ? AnnualReportRequest::CHANNEL_SMS : AnnualReportRequest::CHANNEL_EMAIL,
            'identity_method' => $input['identity_method'],
            'passcode_hash' => $usesPasscode ? Hash::make(self::normalizePasscode((string) $input['passcode'])) : null,
            'passcode_hint' => $usesPasscode ? trim((string) $input['passcode_hint']) : null,
            'token_hash' => AnnualReportRequest::hashToken($token),
            'token_issued_at' => $now,
            'expires_at' => $expiresAt,
            'status' => AnnualReportRequest::STATUS_SENT,
            'source_sha256' => $template['sha256'],
            'source_byte_length' => $template['byte_length'],
            'source_page_count' => count($template['pages']),
            'source_file_name' => $template['file_name'],
            'attestation' => $attestation,
            'created_ip' => $context['ip'],
            'created_user_agent' => $context['user_agent'],
            'sent_at' => $now,
            'sent_by' => self::person($actor),
            'sent_ip' => $context['ip'],
            'sent_user_agent' => $context['user_agent'],
        ]);

        $actorContext = [...$context, 'user_id' => $actor->id];
        $this->log->append($request, 'request_created', AnnualReportEvent::ACTOR_REPRESENTATIVE, $actorContext, [
            'file_name' => $template['file_name'],
            'source_sha256' => $template['sha256'],
            'byte_length' => (int) $template['byte_length'],
            'page_count' => count($template['pages']),
            'form_id' => (int) $locked->id,
            'tax_year' => $request->tax_year,
            'identity_method' => $request->identity_method,
        ]);
        $this->log->append($request, 'representative_attested', AnnualReportEvent::ACTOR_REPRESENTATIVE, $actorContext, [
            'identification' => $identification,
            'contact_ownership' => true,
            'sms_consent' => $smsConsent,
            'statement_version' => $statements['version'],
            'statement_sha256' => $agreed['sha256'],
        ]);

        return $request;
    }

    private function folder(Workspace $workspace): Folder
    {
        $name = (string) config('annual_report.folder_name', 'דוחות שנתיים');

        return Folder::query()->firstOrCreate(
            ['workspace_id' => $workspace->id, 'name' => $name],
            ['position' => (int) Folder::query()->where('workspace_id', $workspace->id)->max('position') + 1],
        );
    }

    /** Remove a form whose send failed before anything was sent. */
    private function discard(Form $form): void
    {
        try {
            Form::query()->whereKey($form->id)->first()?->forceDelete();
        } catch (Throwable $exception) {
            Log::warning('annual_report.discard_failed', ['form_id' => $form->id, 'exception' => $exception::class]);
        }
    }

    /**
     * A representative as named at the moment they acted: a later change to
     * the account must not rewrite who attested or sent.
     *
     * @return array{user_id:int,name:string,email:string}
     */
    public static function person(User $user): array
    {
        return ['user_id' => (int) $user->id, 'name' => (string) $user->name, 'email' => (string) $user->email];
    }

    /**
     * The pre-agreed code as typed: case, spaces and the separators people use
     * in dates (/ . -) do not matter.
     */
    public static function normalizePasscode(string $passcode): string
    {
        return mb_strtolower((string) preg_replace('/[\s\/.\-]+/u', '', trim($passcode)));
    }

    public static function maskEmail(string $email): string
    {
        [$local, $domain] = array_pad(explode('@', $email, 2), 2, '');
        $visible = mb_substr($local, 0, 1);

        return $visible . str_repeat('*', max(mb_strlen($local) - 1, 1)) . '@' . $domain;
    }

    public static function maskPhone(?string $phone): ?string
    {
        if ($phone === null || $phone === '') {
            return null;
        }
        $parsed = PhoneNumber::parse($phone);

        return $parsed instanceof PhoneNumber ? $parsed->masked() : null;
    }

    public static function assertPipeline(): void
    {
        if (! app(AnnualReportAccess::class)->pipelineAvailable()) {
            throw new RuntimeException('The PDF pipeline is unavailable.');
        }
    }
}
