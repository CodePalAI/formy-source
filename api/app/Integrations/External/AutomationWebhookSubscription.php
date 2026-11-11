<?php

namespace App\Integrations\External;

use App\Models\Forms\Form;
use App\Models\Forms\FormSubmission;
use App\Models\Integration\FormIntegration;
use App\Models\User;
use App\Service\Forms\FormDefinitionOperations;
use App\Service\Forms\FormSubmissionDataFactory;
use App\Service\Payments\PaymentFacts;
use Illuminate\Support\Facades\Cache;

/**
 * Subscribe / unsubscribe / sample, for an automation platform's own app.
 *
 * A subscription created here is an ordinary `FormIntegration` row, not a
 * parallel concept: the same card renders it, the same delivery history
 * records it, the same toggle pauses it and the same handler ships it. The
 * only thing the platform owns is the URL.
 */
class AutomationWebhookSubscription
{
    public function __construct(private readonly AutomationProvider $provider)
    {
    }

    public static function for(AutomationProvider $provider): self
    {
        return new self($provider);
    }

    /**
     * Attach a hook URL to a form.
     *
     * Re-attaching the same URL updates the existing row rather than adding a
     * second one. A platform that retries an attach - or a scenario cloned and
     * re-activated against the same hook - would otherwise leave the form
     * delivering the same submission twice, which reads to the owner as a
     * Formy bug and cannot be untangled from the integrations list because
     * both rows look identical.
     */
    public function subscribe(User $actor, Form $form, string $hookUrl, ?string $providerUrl = null): FormIntegration
    {
        return app(FormDefinitionOperations::class)->withLiveForm(
            $actor, $form,
            fn (Form $locked) => $this->subscribeLocked($locked, $hookUrl, $providerUrl),
            'manageIntegrations',
        );
    }

    private function subscribeLocked(Form $form, string $hookUrl, ?string $providerUrl): FormIntegration
    {
        $data = [$this->provider->hookUrlKey() => $hookUrl];

        if (is_string($providerUrl) && trim($providerUrl) !== '') {
            $data['provider_url'] = trim($providerUrl);
        }

        $existing = $this->query($form, $hookUrl)->first();

        if ($existing) {
            $existing->update([
                'status' => FormIntegration::STATUS_ACTIVE,
                'data' => array_merge((array) $existing->data, $data),
            ]);

            return $existing->refresh();
        }

        return $form->integrations()->create([
            'integration_id' => $this->provider->integrationId(),
            'status' => FormIntegration::STATUS_ACTIVE,
            'data' => $data,
        ]);
    }

    /**
     * Detach a hook URL. Returns how many rows went, so a caller can tell a
     * real unsubscribe from a no-op without a second query.
     */
    public function unsubscribe(Form $form, string $hookUrl): int
    {
        return $this->query($form, $hookUrl)->delete();
    }

    /**
     * The payload shape a delivery will carry, for the platform to build its
     * field mapping against before a single real submission exists.
     *
     * Built through the provider's own handler, so a key the handler strips is
     * absent here too. Falls back to generated answers when the form has never
     * been filled in - the alternative is an empty mapping screen at exactly
     * the moment someone is setting the scenario up.
     *
     * Only completed responses count: a draft holds whatever the respondent
     * had typed when they left, which no delivery ever carries. A real
     * response brings its `submission_id`, as the delivery does - Zapier keys
     * each record by it - and the cache is keyed by the response the sample
     * was built from, so the first real response replaces generated answers at
     * once instead of after the cache expires, by which time the person setting
     * up the trigger has mapped the made-up ones.
     *
     * @return array<int, array<string, mixed>>
     */
    public function sample(Form $form): array
    {
        $lastSubmission = $form->submissions()
            ->where('status', FormSubmission::STATUS_COMPLETED)
            ->latest()
            ->first();

        $submissionData = $lastSubmission
            ? [...(array) $lastSubmission->data, 'submission_id' => $lastSubmission->id]
            : (new FormSubmissionDataFactory($form))->asFormSubmissionData()->createSubmissionData();

        $handler = $this->provider->handler();
        $source = $lastSubmission ? (string) $lastSubmission->id : 'generated';
        $cacheKey = "automation-sample-{$this->provider->value}-{$form->id}-{$source}";

        return (array) Cache::remember($cacheKey, 60 * 5, function () use ($handler, $form, $submissionData, $lastSubmission) {
            $data = $handler::formatWebhookData($form, $submissionData);

            // A real response brings the payment Cardcom confirmed. Generated
            // answers have none, so a payment form shows an example of it.
            if ($lastSubmission === null && ($payment = PaymentFacts::sample($form)) !== null) {
                $data['payment'] = $payment;
            }

            return [$handler::shapeWebhookData($data)];
        });
    }

    /**
     * Scoped by `integration_id` as well as URL. `webhook_url` is shared with
     * the plain Webhook, n8n, Pabbly, Albato and Activepieces rows, so URL
     * alone would let one platform's detach delete a webhook someone had
     * configured by hand against the same endpoint - which is precisely what
     * an owner does today while waiting for the platform's app.
     */
    private function query(Form $form, string $hookUrl)
    {
        return $form->integrations()
            ->where('integration_id', $this->provider->integrationId())
            ->where('data->' . $this->provider->hookUrlKey(), $hookUrl);
    }
}
