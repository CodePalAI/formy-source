<?php

namespace App\Integrations\Handlers;

use App\Models\AdminAlert;
use App\Models\Forms\Form;
use App\Models\Integration\FormIntegration;
use App\Service\Admin\AdminAlertService;
use App\Service\Integrations\EmailRiskExemption;
use App\Models\Integration\FormIntegrationsEvent;
use App\Notifications\Forms\FormEmailNotification;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Notification;
use App\Open\MentionParser;
use App\Open\RecipientChips;
use App\Service\Forms\FormSubmissionFormatter;
use Illuminate\Validation\ValidationException;
use Illuminate\Support\Facades\Auth;

class EmailIntegration extends AbstractIntegrationHandler
{
    public const RISKY_USERS_LIMIT = 120;

    private const MENTION_PATTERN = '/<span\b[^>]*\bmention[^>]*>.*?<\/span>/is';

    /**
     * The tags `MentionParser::domToText()` turns into a line break. The
     * recipient input is a contenteditable, so pressing Enter yields `<div>` or
     * `<p>` just as often as `<br>` — and stripping those without a separator
     * glues two addresses into one unusable token.
     */
    private const BLOCK_TAG_PATTERN = '/<\/?(?:div|p|br|h[1-6]|ul|ol|li)\b[^>]*>/i';

    private ?int $deliveredRecipientCount = null;

    /** Whether the resolved recipients include an address taken from an answer. */
    private bool $answerDerivedRecipients = false;

    public static function getValidationRules(?Form $form): array
    {
        $rules = [
            'send_to' => ['required'],
            'sender_name' => ['required', 'string', 'max:1000'],
            'sender_email' => 'email|nullable',
            'subject' => ['required', 'string', 'max:2000'],
            'email_content' => 'required',
            'attach_pdf' => ['nullable', 'boolean'],
            'embed_uploaded_images' => ['nullable', 'boolean'],
            'include_submission_data' => 'boolean',
            'include_hidden_fields_submission_data' => ['nullable', 'boolean'],
            'reply_to' => 'nullable',
            'link_edit_submission' => ['nullable', 'boolean'],
            'logo_url' => ['nullable', 'url', 'starts_with:https://'],
            'font_family' => ['nullable', 'string', 'max:255'],
            'font_color' => ['nullable', 'string', 'regex:/^#[0-9A-Fa-f]{6}$/'],
            'outer_background_color' => ['nullable', 'string', 'regex:/^#[0-9A-Fa-f]{6}$/'],
            'inner_background_color' => ['nullable', 'string', 'regex:/^#[0-9A-Fa-f]{6}$/'],
        ];

        if ($form->hasFeature('email_advanced_recipients') || self::isUnmanagedSelfHosted()) {
            $rules['send_to'][] = self::validRecipientsRule();

            return $rules;
        }

        $rules['send_to'][] = self::validRecipientsRule();

        // Free plan users can only send to a single email address (avoid spam)
        $rules['send_to'][] = function ($attribute, $value, $fail) {
            if (self::plainRecipientTokens((string) $value)->count() > 1) {
                $fail(trans('validation.email_integration.single_recipient_only'));
            }
        };

        // Free plan users can only send to their own email address
        $rules['send_to'][] = function ($attribute, $value, $fail) {
            $currentUser = Auth::user();
            $userEmail = $currentUser->email;
            $sendToEmail = self::plainRecipientTokens((string) $value)->first() ?? '';

            if (self::containsMention((string) $value) || $sendToEmail !== $userEmail) {
                $fail(trans('validation.email_integration.own_address_only', ['email' => $userEmail]));
            }
        };

        // Free plan users can only have a single email integration per form (avoid spam)
        if (!request()->route('integrationid')) {
            $existingEmailIntegrations = FormIntegration::where('form_id', $form->id)
                ->where('integration_id', 'email')
                ->count();
            if ($existingEmailIntegrations > 0) {
                throw ValidationException::withMessages([
                    'data.send_to' => [trans('validation.email_integration.limit_per_form')]
                ]);
            }
        }

        return $rules;
    }

    /**
     * A recipient list that resolves to nothing sends nothing, quietly. Catch it
     * at save time rather than letting the owner discover it from an empty inbox.
     */
    private static function validRecipientsRule(): \Closure
    {
        return function ($attribute, $value, $fail) {
            $content = (string) $value;
            $tokens = self::plainRecipientTokens($content);
            $invalid = $tokens
                ->reject(fn (string $token): bool => (bool) filter_var($token, FILTER_VALIDATE_EMAIL))
                ->values();

            if ($invalid->isNotEmpty()) {
                $fail(trans('validation.email_integration.invalid_recipients', [
                    'addresses' => $invalid->implode(', '),
                ]));

                return;
            }

            if ($tokens->isEmpty() && ! self::containsMention($content)) {
                $fail(trans('validation.email_integration.no_recipients'));
            }
        };
    }

    /**
     * The fixed addresses in a recipient list, with field mentions removed —
     * split exactly the way delivery splits them, so validation and delivery can
     * never disagree.
     *
     * @return \Illuminate\Support\Collection<int, string>
     */
    public static function plainRecipientTokens(string $content): Collection
    {
        $expanded = RecipientChips::expand($content);
        $withoutMentions = preg_replace(self::MENTION_PATTERN, ' ', $expanded) ?? $expanded;
        $lineBroken = preg_replace(self::BLOCK_TAG_PATTERN, ' ', $withoutMentions) ?? $withoutMentions;

        return self::splitRecipients(
            html_entity_decode(
                strip_tags($lineBroken),
                ENT_QUOTES | ENT_HTML5,
                'UTF-8'
            )
        );
    }

    /**
     * @return \Illuminate\Support\Collection<int, string>
     */
    private static function splitRecipients(string $content): Collection
    {
        // Recipients may be separated by a line break, a comma, a semicolon or
        // plain whitespace: the recipient input is a contenteditable, so an
        // address and a field mention regularly end up on the same line.
        $normalized = str_replace("\u{a0}", ' ', $content);

        return collect(preg_split('/[\s,;]+/u', $normalized) ?: [])
            ->map(fn ($token): string => trim((string) $token))
            ->filter(fn (string $token): bool => $token !== '')
            ->values();
    }

    /**
     * Whether a recipient list is addressed by interpolating an answer.
     *
     * Public because it is also how a notification's *audience* is told apart:
     * a recipient resolved from an answer is the person who filled the form in,
     * anything else is the owner. A second copy of that test would be a second
     * chance for the assistant to edit a row the delivery pipeline treats as
     * something else.
     */
    public static function containsMention(string $content): bool
    {
        return str_contains($content, 'mention-field-id');
    }

    protected function shouldRun(): bool
    {
        return (bool) $this->integrationData?->send_to && parent::shouldRun();
    }

    /**
     * The anti-phishing limit for brand-new accounts.
     *
     * A workspace whose owners all signed up in the last three days and that
     * has collected RISKY_USERS_LIMIT submissions may still email its own
     * people, but not anyone else: an address taken from an answer, or any
     * address that is not the verified email of a current member. Mailing
     * strangers is the phishing vector this guards; an owner notified about
     * their own survey is not (form 674, 2 Nov 2026: a new account's student
     * survey lost its owner notifications to this limit). An admin can lift
     * it early for a reviewed account (EmailRiskExemption).
     *
     * @param  \Illuminate\Support\Collection<int, string>  $recipients
     */
    private function riskLimitReached(Collection $recipients): bool
    {
        $workspace = $this->form->workspace;
        if ($recipients->isEmpty() || ! $workspace->is_risky
            || $workspace->submissions_count < self::RISKY_USERS_LIMIT) {
            return false;
        }

        // An admin reviewed this account and lifted the limit for it.
        if (EmailRiskExemption::covers($workspace)) {
            return false;
        }

        if ($this->answerDerivedRecipients) {
            return true;
        }

        // Members only, verified only: a pending invite is not a member, and
        // an unverified address is whatever the account typed at sign-up.
        $members = $workspace->users()
            ->whereNotNull('users.email_verified_at')
            ->pluck('users.email')
            ->map(fn ($email): string => mb_strtolower(trim((string) $email)))
            ->all();

        return $recipients->contains(fn (string $email): bool => ! in_array(mb_strtolower(trim($email)), $members, true));
    }

    /**
     * A run held back by the risk limit is an expected state, not a fault. The
     * owner still sees it on the integration's events (an `error` event with
     * the same text); operators get one admin alert per workspace a day, not
     * a Sentry issue and a Slack line per submission.
     */
    protected function reportFailure(\Exception $exception, array $diagnosticData): void
    {
        if (! $exception instanceof EmailRiskLimitReached) {
            parent::reportFailure($exception, $diagnosticData);

            return;
        }

        $workspace = $this->form->workspace;
        Log::warning('Email integration held back by the new-account risk limit', [
            'form_id' => $this->form->id,
            'integration_id' => $this->formIntegration->id,
            'workspace_id' => $workspace->id,
        ]);

        $owner = $workspace->owners()->orderBy('users.id')->first();
        app(AdminAlertService::class)->raise(
            type: AdminAlert::TYPE_EMAIL_RISK_LIMIT,
            title: 'New account: email notifications to outside recipients held back',
            user: $owner,
            reason: sprintf(
                'Every owner of workspace %d signed up less than 3 days ago and it has %d submissions (limit %d), so emails to addresses outside its verified members are not sent. Sends to its own members still go out. The limit lifts on its own 3 days after the newest owner signed up.',
                $workspace->id,
                $workspace->submissions_count,
                self::RISKY_USERS_LIMIT,
            ),
            severity: AdminAlert::SEVERITY_WARNING,
            target: $workspace,
            meta: [
                'workspace_id' => $workspace->id,
                'form_id' => $this->form->id,
                'form_integration_id' => $this->formIntegration->id,
            ],
        );
    }

    public function handle(): void
    {
        if (!$this->shouldRun()) {
            $this->skipReason = $this->integrationData?->send_to
                ? 'conditions_not_met'
                : 'no_recipient_configured';

            return;
        }

        $recipients = $this->resolveRecipients();
        if ($this->riskLimitReached($recipients)) {
            throw new EmailRiskLimitReached(trans('messages.integration.email_temporarily_blocked'));
        }

        $this->deliveredRecipientCount = $recipients->count();
        if ($recipients->isEmpty() && $this->skipReason === null) {
            // Everything the owner configured resolved to nothing: an empty
            // field value, or an address that is not a valid one.
            $this->skipReason = 'no_valid_recipients';
        }

        Log::info('Sending email notification', [
            // Recipient addresses are respondent data and do not belong in the
            // application log; the count is what we need for diagnosis.
            'recipient_count' => $recipients->count(),
            'form_id' => $this->form->id,
            'form_slug' => $this->form->slug,
        ]);

        $recipients->each(function ($subscriber) {
            Notification::route('mail', $subscriber)->notify(
                new FormEmailNotification($this->event, $this->integrationData)
            );
        });
    }

    protected function successEvent(): array
    {
        if ($this->skipReason !== null && ! $this->deliveredRecipientCount) {
            return [
                'status' => FormIntegrationsEvent::STATUS_SKIPPED,
                'data' => ['reason' => $this->skipReason],
            ];
        }

        return [
            'status' => FormIntegrationsEvent::STATUS_SUCCESS,
            'data' => array_filter([
                'recipient_count' => $this->deliveredRecipientCount,
                // Some recipients were configured but could not be resolved.
                'reason' => $this->skipReason,
            ], fn ($value): bool => $value !== null),
        ];
    }

    /**
     * @return \Illuminate\Support\Collection<int, string>
     */
    private function resolveRecipients(): Collection
    {
        $sendTo = RecipientChips::expand((string) ($this->integrationData?->send_to ?? ''));

        if ($this->form->hasFeature('email_advanced_recipients') || self::isUnmanagedSelfHosted()) {
            $formatter = (new FormSubmissionFormatter($this->form, $this->submissionData))->outputStringsOnly()->showHiddenFields();
            $parser = new MentionParser(self::isolateMentions($sendTo), $formatter->getFieldsWithValue());
            $this->answerDerivedRecipients = self::containsMention($sendTo);

            return self::splitRecipients($parser->parseAsText())
                ->filter(fn (string $email): bool => (bool) filter_var($email, FILTER_VALIDATE_EMAIL))
                ->unique()
                ->values();
        }

        if (self::containsMention($sendTo)) {
            // A workspace that downgraded keeps the integration but loses mention
            // resolution: say so in the events log instead of dropping the field
            // recipient without a trace.
            $this->skipReason = 'recipients_require_upgrade';
        }

        return self::plainRecipientTokens($sendTo)
            ->filter(fn (string $email): bool => (bool) filter_var($email, FILTER_VALIDATE_EMAIL))
            ->unique()
            ->values();
    }

    /**
     * Put every mention on its own line before it is resolved. Mentions are
     * inserted at the caret, so `office@acme.com<span mention…>` is a normal
     * thing to store — and it would otherwise resolve to one glued token that
     * is not a valid address, silently dropping every recipient.
     */
    private static function isolateMentions(string $content): string
    {
        return (string) preg_replace(self::MENTION_PATTERN, '<br>$0<br>', $content);
    }

    private static function isUnmanagedSelfHosted(): bool
    {
        return config('app.self_hosted')
            && ! config('formy.managed_mail_transport');
    }
}
