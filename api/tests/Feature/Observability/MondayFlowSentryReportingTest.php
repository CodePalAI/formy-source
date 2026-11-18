<?php

use App\Events\Forms\FormSubmitted;
use App\Listeners\Forms\NotifyFormSubmission;
use App\Models\Forms\FormSubmission;
use App\Models\Integration\FormIntegration;
use App\Service\Observability\AutomationDeliveryFailed;
use App\Service\Observability\AutomationDeliveryReporter;
use App\Services\Pdf\WebhookPdfPayloadDecorator;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Facades\URL;
use Sentry\ClientBuilder;
use Sentry\Event;
use Sentry\Severity;
use Sentry\State\Hub;
use Sentry\Transport\Result;
use Sentry\Transport\ResultStatus;
use Sentry\Transport\TransportInterface;

/*
 * The monday.com guide's flow is Formy → a Make webhook → a monday.com item,
 * with the signed PDF's link when the form opts in. Everything on Formy's side
 * of that flow that can fail quietly must reach Sentry. Three places do:
 * - the delivery to Make;
 * - attaching the PDF link to the payload;
 * - giving up on a PDF render that did not finish in time.
 * Make and monday.com report their own steps to the scenario owner.
 */

beforeEach(function () {
    $this->originalSentryHub = \Sentry\SentrySdk::getCurrentHub();
});

afterEach(function () {
    \Sentry\SentrySdk::setCurrentHub($this->originalSentryHub);
});

/** A Sentry hub whose transport records events. Uniquely named: Pest shares one process. */
function captureMondayFlowEvents(): ArrayObject
{
    $captured = new ArrayObject();

    $transport = new class ($captured) implements TransportInterface {
        public function __construct(private ArrayObject $captured)
        {
        }

        public function send(Event $event): Result
        {
            $this->captured[] = $event;

            return new Result(ResultStatus::success());
        }

        public function close(?int $timeout = null): Result
        {
            return new Result(ResultStatus::success());
        }
    };

    $client = (new ClientBuilder(new \Sentry\Options([
        'dsn' => 'https://public@example.test/1',
        'before_send' => [\App\Service\Observability\SentryUrlScrubber::class, 'scrubEvent'],
        'before_breadcrumb' => [\App\Service\Observability\SentryUrlScrubber::class, 'scrubBreadcrumb'],
    ])))->setTransport($transport)->getClient();

    $hub = new Hub($client);
    \Sentry\SentrySdk::setCurrentHub($hub);
    // An HTTP request resolves the container's `sentry` singleton, whose
    // factory makes its own hub current; hand it this one instead.
    app()->instance('sentry', $hub);

    return $captured;
}

/** @return list<Event> */
function mondayFlowEventsFingerprinted(ArrayObject $captured, string $first): array
{
    return array_values(array_filter(
        iterator_to_array($captured),
        fn (Event $event) => ($event->getFingerprint()[0] ?? null) === $first,
    ));
}

function mondayFlowEventJson(Event $event): string
{
    return json_encode([
        'message' => $event->getMessage(),
        'exceptions' => array_map(fn ($e) => [$e->getType(), $e->getValue()], $event->getExceptions()),
        'contexts' => $event->getContexts(),
        'tags' => $event->getTags(),
        'extra' => $event->getExtra(),
        'breadcrumbs' => array_map(fn ($b) => [$b->getMessage(), $b->getMetadata()], $event->getBreadcrumbs()),
    ], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
}

it('gives a failed Make delivery its own Sentry issue, without the webhook token or the answers', function () {
    Http::fake([
        'https://example.com/*' => Http::response('There is no scenario listening for this webhook.', 410),
    ]);
    // Listen rather than spy: a spied Log facade hands null to every
    // Log::channel() caller on the way, which aborts the request before the
    // failure is reported.
    $logged = [];
    \Illuminate\Support\Facades\Event::listen(\Illuminate\Log\Events\MessageLogged::class, function ($event) use (&$logged) {
        $logged[] = [$event->level, $event->message];
    });

    $user = $this->actingAsProUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, [
        'properties' => [
            ['id' => 'name', 'name' => 'שם מלא', 'type' => 'text', 'hidden' => false, 'required' => true],
        ],
    ]);

    $this->postJson(route('open.forms.integrations.create', $form), [
        'status' => 'active',
        'integration_id' => 'make',
        'logic' => null,
        'data' => ['webhook_url' => 'https://example.com/make-hook/secret-token-abc'],
    ])->assertSuccessful();

    $captured = captureMondayFlowEvents();

    $this->postJson(route('forms.answer', $form->slug), $this->generateFormSubmissionData($form->fresh(), ['name' => 'נועה סודית']))
        ->assertSuccessful();

    $events = mondayFlowEventsFingerprinted($captured, 'automation-delivery');
    expect($events)->toHaveCount(1);

    $event = $events[0];
    expect($event->getFingerprint())->toBe(['automation-delivery', 'make', 'http_410']);
    expect($event->getLevel())->toEqual(Severity::error());
    expect($event->getTags())->toMatchArray([
        'integration_platform' => 'make',
        'delivery_failure' => 'http_410',
    ]);
    expect($event->getExceptions()[0]->getType())->toBe(AutomationDeliveryFailed::class);
    expect($event->getContexts()['automation_delivery'])->toMatchArray([
        'platform' => 'make',
        'status' => 410,
        'host' => 'example.com',
        'form_id' => $form->id,
        'reply' => 'There is no scenario listening for this webhook.',
    ]);

    $json = mondayFlowEventJson($event);
    expect($json)->not->toContain('secret-token-abc');
    expect($json)->not->toContain('נועה סודית');

    // The owner still sees the failure in the integration history.
    $integration = FormIntegration::where('integration_id', 'make')->firstOrFail();
    expect($integration->events()->where('status', 'error')->count())->toBe(1);

    // And it is one Sentry issue, not this one plus the shared line.
    expect($logged)->toContain(['warning', 'Automation delivery failed'])
        ->not->toContain(['error', 'Integration failed']);
});

it('names a connection failure by kind and cuts every url in its reason down to the host', function () {
    $captured = captureMondayFlowEvents();

    AutomationDeliveryReporter::report(
        new ConnectionException('cURL error 28: Operation timed out after 10001 milliseconds for https://hook.eu1.make.com/abc123secret?x=1'),
        'make',
        ['form_id' => 7, 'host' => 'hook.eu1.make.com'],
    );

    $events = mondayFlowEventsFingerprinted($captured, 'automation-delivery');
    expect($events)->toHaveCount(1);
    expect($events[0]->getFingerprint())->toBe(['automation-delivery', 'make', 'connection']);
    expect($events[0]->getExceptions()[0]->getValue())
        ->toContain('https://hook.eu1.make.com/[redacted]')
        ->not->toContain('abc123secret');
});

it('reports a PDF link that could not be attached instead of only logging it', function () {
    config(['pdf.enabled' => true, 'pdf.disk' => 'local']);
    Storage::fake('local');

    $user = $this->actingAsProUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);
    $form->pdf_settings = ['enabled' => true, 'include_in_webhooks' => 'url'];
    $form->save();

    $submission = $form->submissions()->create();
    $submission->forceFill(['pdf_path' => 'pdfs/forms/'.$form->id.'/report.pdf'])->save();
    Storage::disk('local')->put('pdfs/forms/'.$form->id.'/report.pdf', 'fake-pdf-bytes');

    URL::shouldReceive('temporaryPublicSignedRoute')->andThrow(new RuntimeException('signing key missing'));
    $captured = captureMondayFlowEvents();

    $out = WebhookPdfPayloadDecorator::decorate(['form_id' => $form->id, 'submission_id' => $submission->id], $form);

    expect($out)->not->toHaveKey('pdf_url');
    $events = mondayFlowEventsFingerprinted($captured, 'fail-open');
    expect($events)->toHaveCount(1);
    expect($events[0]->getFingerprint())->toBe(['fail-open', 'pdf.webhook_attachment']);
    expect($events[0]->getContexts()['fail_open'])->toMatchArray([
        'form_id' => $form->id,
        'submission_id' => $submission->id,
        'mode' => 'url',
    ]);
});

it('reports delivering without the PDF once the render wait gives up', function () {
    config(['pdf.enabled' => true]);

    $user = $this->actingAsProUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, [
        'pdf_settings' => ['enabled' => true, 'include_in_webhooks' => 'url'],
    ]);
    $submission = $form->submissions()->create([
        'form_id' => $form->id,
        'data' => [],
        'status' => FormSubmission::STATUS_COMPLETED,
    ]);
    expect($submission->fresh()->pdf_path)->toBeNull();

    $job = Mockery::mock(\Illuminate\Contracts\Queue\Job::class);
    $job->shouldReceive('attempts')->andReturn(7);
    $job->shouldReceive('release')->never();
    $listener = new NotifyFormSubmission();
    $listener->setJob($job);

    $captured = captureMondayFlowEvents();
    $listener->handle(new FormSubmitted($form->load('workspace', 'creator'), ['submission_id' => $submission->id]));

    $events = mondayFlowEventsFingerprinted($captured, 'fail-open');
    expect($events)->toHaveCount(1);
    expect($events[0]->getFingerprint())->toBe(['fail-open', 'pdf.delivered_without_artifact']);
    expect($events[0]->getContexts()['fail_open'])->toMatchArray([
        'form_id' => $form->id,
        'submission_id' => $submission->id,
        'channels' => ['automations'],
    ]);
});

it('stays quiet while it is still waiting for the render', function () {
    config(['pdf.enabled' => true]);

    $user = $this->actingAsProUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, [
        'pdf_settings' => ['enabled' => true, 'include_in_webhooks' => 'url'],
    ]);
    $submission = $form->submissions()->create([
        'form_id' => $form->id,
        'data' => [],
        'status' => FormSubmission::STATUS_COMPLETED,
    ]);

    $job = Mockery::mock(\Illuminate\Contracts\Queue\Job::class);
    $job->shouldReceive('attempts')->andReturn(2);
    $job->shouldReceive('release')->once();
    $listener = new NotifyFormSubmission();
    $listener->setJob($job);

    $captured = captureMondayFlowEvents();
    $listener->handle(new FormSubmitted($form->load('workspace', 'creator'), ['submission_id' => $submission->id]));

    expect(mondayFlowEventsFingerprinted($captured, 'fail-open'))->toBe([]);
});
