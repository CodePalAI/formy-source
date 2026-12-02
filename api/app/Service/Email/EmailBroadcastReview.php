<?php

namespace App\Service\Email;

use App\Http\Resources\Admin\Backoffice\EmailBroadcastResource;
use App\Models\Email\EmailBroadcast;
use App\Models\Email\EmailSegment;
use App\Models\Email\EmailTemplate;
use App\Models\User;
use App\Service\Observability\SchedulerWatchdog;
use DOMDocument;
use Illuminate\Http\Exceptions\HttpResponseException;
use Illuminate\Support\Carbon;
use Throwable;

class EmailBroadcastReview
{
    public const TEMPLATE_FIELDS = [
        'uuid', 'key', 'name', 'version', 'category', 'status', 'body_format', 'content',
        'default_locale', 'advertising_label_enabled', 'from_name', 'from_email', 'reply_to', 'trigger_key',
    ];

    public function __construct(
        private readonly EmailAudienceResolver $resolver,
        private readonly EmailAudiencePreview $audience,
        private readonly EmailBroadcastContext $context,
        private readonly EmailTemplateRenderer $renderer,
        private readonly EmailTemplateValidator $validator,
        private readonly TemplateMailer $mailer,
        private readonly EmailSendWindow $window,
        private readonly EmailDeliverabilityGuard $deliverability,
    ) {
    }

    public function inspect(EmailBroadcast $broadcast, string $action, ?Carbon $scheduledAt = null): array
    {
        $live = $broadcast->template();
        $template = $broadcast->renderTemplate($live);
        $filter = $broadcast->audience();
        $blockers = [];

        if (! $this->validAction($broadcast, $action)) {
            $blockers[] = 'invalid_state';
        }
        if (! config('email.broadcasts.enabled', true)) {
            $blockers[] = 'broadcasts_disabled';
        }
        if ($action === 'schedule' && ($scheduledAt === null || ! $scheduledAt->isFuture())) {
            $blockers[] = 'invalid_schedule';
        }
        if ($live === null) {
            $blockers[] = 'template_unavailable';
        } elseif ($live->status !== EmailTemplate::STATUS_ACTIVE) {
            $blockers[] = 'template_inactive';
        }
        if ($broadcast->audience_locked_at === null && $this->resolver->validationErrors($filter) !== []) {
            $blockers[] = 'invalid_audience';
        }
        if ($template !== null) {
            try {
                if ($this->validator->validate($template) !== []) {
                    $blockers[] = 'template_invalid';
                }
            } catch (Throwable) {
                $blockers[] = 'template_invalid';
            }
        }

        $projection = $this->audience->forBroadcast($broadcast, $template);
        $eligible = $projection['payload']['eligible_count'];
        if ($eligible === null) {
            $blockers[] = 'eligibility_unknown';
        } elseif ($eligible === 0) {
            $blockers[] = $projection['payload']['matched_count'] === 0 ? 'empty_audience' : 'no_eligible_recipients';
        }

        $preview = null;
        $user = $projection['representative'];
        if ($template !== null && $user instanceof User) {
            try {
                $preview = $this->context->configured($broadcast, function () use ($broadcast, $template, $user) {
                    $data = $this->mailer->withGlobals($this->context->build($broadcast, $user, $user->email), $user->email);
                    foreach (['unsubscribe_url', 'preferences_url', 'verification_url'] as $key) {
                        $data[$key] = '#email-preview';
                    }
                    if ($this->validator->validateContext($template, $data) !== []) {
                        throw new \UnexpectedValueException('The saved campaign does not provide the template context.');
                    }

                    return $this->renderer->render($template, $data);
                });
                $preview['html'] = $this->inertHtml($preview['html']);
                $preview['recipient'] = [
                    'id' => $user->id, 'name' => $user->name,
                    'email' => \App\Models\Email\EmailSuppression::normalize($user->email),
                ];
            } catch (Throwable) {
                $preview = null;
                $blockers[] = 'template_unrenderable';
            }
        }

        $delivery = $this->delivery($broadcast, $template, $action);
        $fields = $template?->only(self::TEMPLATE_FIELDS);
        $configuration = $broadcast->dispatch_snapshot['configuration']
            ?? ($template === null ? [] : $this->context->configuration($template));
        $sender = $broadcast->dispatch_snapshot['sender']
            ?? ($template === null ? null : $this->context->sender($template));
        if ($sender !== null) {
            $addresses = array_merge([$sender['from']], $sender['reply_to']);
            foreach ($addresses as $address) {
                if (! is_array($address) || filter_var($address['address'] ?? '', FILTER_VALIDATE_EMAIL) === false) {
                    $blockers[] = 'sender_invalid';
                    break;
                }
            }
            $from = $sender['from']['address'] ?? null;
            if (is_string($from) && filter_var($from, FILTER_VALIDATE_EMAIL) !== false
                && ! app(SenderDomainPolicy::class)->allows($from)) {
                $blockers[] = 'sender_domain_not_allowed';
            }
        }
        $settings = $this->settings($template);
        $publicTemplate = $template?->only([
            'uuid', 'key', 'name', 'version', 'category', 'status',
            'from_name', 'from_email', 'reply_to', 'default_locale',
        ]);
        if ($publicTemplate !== null) {
            $publicTemplate['status'] = $live->status;
        }
        $fingerprint = self::fingerprint([
            'action' => $action,
            'scheduled_at' => $scheduledAt?->copy()->utc()->toIso8601String(),
            'broadcast' => $broadcast->only([
                'uuid', 'name', 'description', 'template_key', 'email_segment_id', 'status',
                'context', 'throttle_per_minute', 'scheduled_at', 'audience_locked_at',
            ]),
            'filter' => $filter,
            'template' => $fields,
            'configuration' => $configuration,
            'sender' => $sender,
            'live_template' => $live?->only(['uuid', 'key', 'status']),
            'audience' => $projection['digest'],
            'settings' => $settings,
            'hold' => $delivery['reason'],
        ]);

        return [
            'response' => [
                'fingerprint' => $fingerprint,
                'reviewed_at' => now()->toIso8601String(),
                'broadcast' => (new EmailBroadcastResource($broadcast))->resolve(),
                'template' => $publicTemplate,
                'sender' => $sender,
                'preview' => $preview,
                'audience' => $projection['payload'],
                'can_proceed' => $blockers === [],
                'blockers' => array_values(array_unique($blockers)),
                'delivery' => $delivery,
            ],
            'recipient_digest' => $projection['recipient_digest'],
            'template' => $fields,
            'configuration' => $configuration,
            'sender' => $sender,
            'filter' => $filter,
        ];
    }

    /** Read existing policy and scheduler evidence without resolving or rendering an audience. */
    public function delivery(EmailBroadcast $broadcast, ?EmailTemplate $template = null, ?string $action = null): array
    {
        $template ??= $broadcast->renderTemplate();
        $category = $template?->category;
        $enabled = (bool) config('email.broadcasts.enabled', true);
        $pauseReason = $category === null ? null : $this->deliverability->blockReason($category);
        $windowReason = $category === null ? null : $this->window->blockReason($category);
        $hold = ! $enabled ? 'broadcasts_disabled' : ($pauseReason !== null ? 'deliverability_paused' : $windowReason);

        return [
            'held' => $hold !== null,
            'reason' => $hold,
            'deliverability_reason' => $pauseReason,
            'next_opening_at' => $enabled && $pauseReason === null && $windowReason !== null
                ? $this->window->nextOpening($category)->toIso8601String() : null,
            'timezone' => config('email.send_window.timezone', 'Asia/Jerusalem'),
            'broadcasts_enabled' => $enabled,
            'scheduler_last_success_at' => app(SchedulerWatchdog::class)
                ->lastSuccessAt('formy:email:run-broadcasts')?->toIso8601String(),
            'membership' => $action === 'schedule' ? 'at_start' : $broadcast->membership(),
            'legacy_unpinned' => $broadcast->audience_locked_at !== null && $broadcast->dispatch_snapshot === null,
        ];
    }

    /** Must run inside the transaction that owns the broadcast transition. */
    public function assertMatches(
        EmailBroadcast $broadcast,
        string $action,
        string $fingerprint,
        ?Carbon $scheduledAt = null,
    ): array {
        EmailTemplate::query()->where('key', $broadcast->template_key)->lockForUpdate()->first();
        if ($broadcast->email_segment_id !== null) {
            EmailSegment::query()->whereKey($broadcast->email_segment_id)->lockForUpdate()->first();
        }

        $review = $this->inspect($broadcast, $action, $scheduledAt);
        if (! hash_equals($review['response']['fingerprint'], $fingerprint)) {
            $this->stale();
        }
        if (! $review['response']['can_proceed']) {
            $errors = [];
            foreach ($review['response']['blockers'] as $blocker) {
                $field = match (true) {
                    $blocker === 'invalid_state' => 'status',
                    str_starts_with($blocker, 'template_') => 'template_key',
                    in_array($blocker, ['invalid_audience', 'empty_audience', 'no_eligible_recipients'], true) => 'audience_filter',
                    default => 'review_fingerprint',
                };
                $errors[$field][] = $blocker;
            }
            throw new HttpResponseException(response()->json([
                'message' => __('This broadcast cannot be approved. Refresh its review.'),
                'code' => 'review_blocked',
                'blockers' => $review['response']['blockers'],
                'errors' => $errors,
            ], 422));
        }

        return $review;
    }

    public function approve(EmailBroadcast $broadcast, array $review, ?User $actor): void
    {
        if ($broadcast->dispatch_snapshot !== null) {
            return;
        }

        $broadcast->forceFill(['dispatch_snapshot' => [
            'schema_version' => 1,
            'approved_at' => now()->toIso8601String(),
            'approved_by' => $actor?->id,
            'template' => $review['template'],
            'configuration' => $review['configuration'],
            'sender' => $review['sender'],
            'filter' => $review['filter'],
            'legacy_started' => $broadcast->started_at !== null,
        ]])->save();
    }

    public function assertMaterialized(EmailBroadcast $broadcast, array $review): void
    {
        if (! hash_equals($review['recipient_digest'], $this->audience->materializedDigest($broadcast))) {
            $this->stale();
        }
    }

    public function stale(): never
    {
        throw new HttpResponseException(response()->json([
            'message' => __('The broadcast changed since it was reviewed. Refresh the review before continuing.'),
            'code' => 'review_stale',
            'errors' => ['review_fingerprint' => [__('A fresh broadcast review is required.')]],
        ], 409));
    }

    public static function fingerprint(array $data): string
    {
        $canonical = function (mixed $value) use (&$canonical): mixed {
            if ($value instanceof \DateTimeInterface) {
                return Carbon::instance($value)->utc()->toIso8601String();
            }
            if (! is_array($value)) {
                return $value;
            }
            if (! array_is_list($value)) {
                ksort($value);
            }

            return array_map($canonical, $value);
        };

        return hash('sha256', json_encode($canonical($data), JSON_THROW_ON_ERROR));
    }

    private function validAction(EmailBroadcast $broadcast, string $action): bool
    {
        return match ($action) {
            'schedule' => $broadcast->isEditable(),
            'resume' => $broadcast->status === EmailBroadcast::STATUS_PAUSED && $broadcast->audience_locked_at !== null,
            'send' => in_array($broadcast->status, [
                EmailBroadcast::STATUS_DRAFT, EmailBroadcast::STATUS_SCHEDULED, EmailBroadcast::STATUS_PAUSED,
            ], true),
            default => false,
        };
    }

    private function settings(?EmailTemplate $template): array
    {
        return [
            'broadcasts' => config('email.broadcasts'),
            'window' => config('email.send_window'),
            'deliverability' => config('email.deliverability'),
            'pause' => $this->deliverability->pauseState(),
            'consent' => config('email.consent.enabled', true),
            'ledger' => config('email.ledger.enabled', true),
            'from' => config('mail.from'),
            'sender_identity' => config('email.sender_identity'),
            'advertising_label' => config('email.advertising_label'),
            'globals' => $this->mailer->withGlobals([]),
            'render_configuration' => $template === null ? null : $this->context->configuration($template),
            'mailer' => $template === null ? null : $this->mailer->mailerName($template),
        ];
    }

    private function inertHtml(string $html): string
    {
        $previous = libxml_use_internal_errors(true);
        try {
            $document = new DOMDocument('1.0', 'UTF-8');
            $document->loadHTML('<?xml encoding="UTF-8">'.$html, LIBXML_NONET);
            foreach (['script', 'iframe', 'object', 'embed', 'form', 'base', 'meta', 'link'] as $tag) {
                foreach (iterator_to_array($document->getElementsByTagName($tag)) as $node) {
                    $node->parentNode?->removeChild($node);
                }
            }
            foreach ($document->getElementsByTagName('*') as $node) {
                foreach (iterator_to_array($node->attributes) as $attribute) {
                    if (str_starts_with(strtolower($attribute->name), 'on')) {
                        $node->removeAttribute($attribute->name);
                    }
                }
                if ($node->hasAttribute('href')) {
                    $node->setAttribute('href', '#email-preview');
                }
            }
            $policy = $document->createElement('meta');
            $policy->setAttribute('http-equiv', 'Content-Security-Policy');
            $policy->setAttribute('content', "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; base-uri 'none'; form-action 'none'");
            $head = $document->getElementsByTagName('head')->item(0);
            if ($head === null) {
                $head = $document->createElement('head');
                $document->documentElement->insertBefore($head, $document->documentElement->firstChild);
            }
            $head->insertBefore($policy, $head->firstChild);

            return preg_replace('/<\?xml[^>]*>/', '', $document->saveHTML()) ?? '';
        } finally {
            libxml_clear_errors();
            libxml_use_internal_errors($previous);
        }
    }
}
