<?php

use App\Models\Messaging\MessagingConsent;
use App\Models\Messaging\MessagingDelivery;
use App\Models\Messaging\MessagingSuppression;
use App\Services\Messaging\Drivers\MetaCloudProvider;
use App\Services\Messaging\MessageDispatcher;
use App\Services\Messaging\MetaTemplate;
use App\Services\Messaging\MetaTemplateFactory;
use App\Services\Messaging\OutboundMessage;
use App\Services\Messaging\PhoneNumber;
use App\Services\Messaging\RecipientConsent;
use App\Models\User;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Str;
use Tests\Helpers\WhatsappWelcomeFixtures as Welcome;

const WELCOME_LANE_VIDEO = 'https://formy.example.test/video/how-to/create-form-with-ai-portrait.42da57f3.mp4';
const WELCOME_LANE_SUFFIX = 'forms/create?utm_source=whatsapp&utm_medium=welcome&utm_campaign=general';

beforeEach(function () {
    Welcome::configureMeta();
    Http::preventStrayRequests();
});

function welcomeLaneMessage(User $user, array $overrides = []): OutboundMessage
{
    return new OutboundMessage(...array_merge([
        'to' => PhoneNumber::parse($user->phone),
        'channel' => OutboundMessage::CHANNEL_WHATSAPP,
        'body' => 'not sent by the Meta driver',
        'context' => ['user_id' => $user->id],
        'metaTemplate' => MetaTemplateFactory::accountWelcome('נועה', 'יוצרים טופס עם AI ומשנים אותו בשיחה', WELCOME_LANE_VIDEO, WELCOME_LANE_SUFFIX),
        'purpose' => OutboundMessage::PURPOSE_ACCOUNT_WELCOME,
    ], $overrides));
}

function welcomeLaneTemplate(array $components): MetaTemplate
{
    return new MetaTemplate('formy_account_welcome', 'he', $components, OutboundMessage::PURPOSE_ACCOUNT_WELCOME);
}

function welcomeLaneComponents(array $replace = []): array
{
    return array_replace([
        ['type' => 'header', 'parameters' => [['type' => 'video', 'video' => ['link' => WELCOME_LANE_VIDEO]]]],
        ['type' => 'body', 'parameters' => [['type' => 'text', 'text' => 'נועה'], ['type' => 'text', 'text' => 'בונים טופס']]],
        ['type' => 'button', 'sub_type' => 'url', 'index' => '0', 'parameters' => [['type' => 'text', 'text' => WELCOME_LANE_SUFFIX]]],
    ], $replace);
}

it('builds the video-header template with two body parameters and the dynamic button', function () {
    $template = MetaTemplateFactory::accountWelcome(' נועה ', 'בונים טופס', WELCOME_LANE_VIDEO, WELCOME_LANE_SUFFIX);

    expect($template->toPayload())->toBe([
        'name' => 'formy_account_welcome',
        'language' => ['code' => 'he'],
        'components' => welcomeLaneComponents(),
    ])->and($template->purpose)->toBe('account_welcome');
});

it('builds no welcome template it cannot send', function (array $config, array $arguments) {
    config($config);

    expect(MetaTemplateFactory::accountWelcome(...$arguments))->toBeNull();
})->with([
    'no template configured' => [['messaging.meta.welcome_template' => null], ['נועה', 'בונים טופס', WELCOME_LANE_VIDEO, WELCOME_LANE_SUFFIX]],
    'empty name' => [[], [' ', 'בונים טופס', WELCOME_LANE_VIDEO, WELCOME_LANE_SUFFIX]],
    'topic over a line' => [[], ['נועה', "בונים\nטופס", WELCOME_LANE_VIDEO, WELCOME_LANE_SUFFIX]],
    'plain http video' => [[], ['נועה', 'בונים טופס', 'http://formy.example.test/video.mp4', WELCOME_LANE_SUFFIX]],
    'button suffix with a space' => [[], ['נועה', 'בונים טופס', WELCOME_LANE_VIDEO, 'forms/create?a=b c']],
    'absolute button URL' => [[], ['נועה', 'בונים טופס', WELCOME_LANE_VIDEO, 'https://evil.example/']],
]);

it('sends the welcome as a platform message: no workspace, pilot, workspace consent or plan credit', function () {
    Http::fake([Welcome::SEND_URL => Http::response(['messages' => [['id' => Welcome::MESSAGE_ID]]])]);
    config(['messaging.pilot_workspace_ids' => [], 'messaging.abuse.max_messages_per_workspace_per_hour' => 0]);
    $user = Welcome::account();

    $result = MessageDispatcher::make()->send(welcomeLaneMessage($user));

    expect($result->accepted)->toBeTrue()
        ->and(MessagingConsent::count())->toBe(0);
    $delivery = MessagingDelivery::sole();
    expect($delivery->user_id)->toBe($user->id)
        ->and($delivery->workspace_id)->toBeNull()
        ->and($delivery->purpose)->toBe('account_welcome')
        ->and($delivery->recipient_masked)->toBe('•••78')
        ->and($result->deliveryId)->toBe($delivery->uuid);
    Http::assertSent(fn ($request) => $request->url() === Welcome::SEND_URL
        && $request['to'] === '972522345678'
        && $request['template'] === [
            'name' => 'formy_account_welcome',
            'language' => ['code' => 'he'],
            'components' => welcomeLaneComponents([1 => ['type' => 'body', 'parameters' => [
                ['type' => 'text', 'text' => 'נועה'], ['type' => 'text', 'text' => 'יוצרים טופס עם AI ומשנים אותו בשיחה'],
            ]]]),
        ]
        && $request['biz_opaque_callback_data'] === $delivery->uuid);
});

it('refuses an account without welcome consent, or a number that opted out', function (string $case, string $code) {
    Http::fake();
    $user = Welcome::account(consent: $case !== 'no consent');
    if ($case === 'opted out') {
        MessagingSuppression::create([
            'channel' => 'whatsapp',
            'recipient_hash' => RecipientConsent::fingerprint(PhoneNumber::parse($user->phone)),
            'last_opt_out_at' => now(),
        ]);
    }

    $result = MessageDispatcher::make()->send(welcomeLaneMessage($user));

    expect($result->accepted)->toBeFalse()->and($result->errorCode)->toBe($code);
    Http::assertNothingSent();
    expect(MessagingDelivery::count())->toBe(0);
})->with([['no consent', 'consent_missing'], ['opted out', 'recipient_opted_out']]);

it('refuses a welcome that names no account', function () {
    Http::fake();
    $user = Welcome::account();

    $result = MessageDispatcher::make()->send(welcomeLaneMessage($user, ['context' => []]));

    expect($result->errorCode)->toBe('account_required');
    Http::assertNothingSent();
});

it('is unavailable without the welcome template, the sender or the WhatsApp switch', function (array $config) {
    Http::fake();
    $user = Welcome::account();
    config($config);

    $dispatcher = MessageDispatcher::make();
    $result = $dispatcher->send(welcomeLaneMessage($user, [
        'metaTemplate' => welcomeLaneTemplate(welcomeLaneComponents()),
    ]));

    expect($dispatcher->accountWelcomeReady())->toBeFalse()
        ->and($result->status)->toBe('unavailable');
    Http::assertNothingSent();
})->with([
    'no welcome template' => [['messaging.meta.welcome_template' => '']],
    'sender not ready' => [['messaging.meta.sender_ready' => false]],
    'WhatsApp switched off' => [['messaging.channels.whatsapp.enabled' => false]],
    'another WhatsApp driver' => [['messaging.channels.whatsapp.driver' => 'log']],
]);

it('stops at the platform hourly ceiling', function () {
    Http::fake([Welcome::SEND_URL => Http::response(['messages' => [['id' => Welcome::MESSAGE_ID]]])]);
    config(['messaging.account_welcome.max_per_hour' => 1]);
    Cache::flush();
    $first = Welcome::account(['email' => 'first@welcome-lane.invalid']);
    $second = Welcome::account(['email' => 'second@welcome-lane.invalid'], '+972532345678');

    $dispatcher = MessageDispatcher::make();
    expect($dispatcher->send(welcomeLaneMessage($first))->accepted)->toBeTrue();
    $capped = $dispatcher->send(welcomeLaneMessage($second));

    expect($capped->errorCode)->toBe('rate_limited')->and($capped->retryable)->toBeTrue();
    Http::assertSentCount(1);
});

it('accepts only the exact welcome shape for the welcome purpose', function (array $replace) {
    Http::fake();
    $user = Welcome::account();

    $result = (new MetaCloudProvider())->send(welcomeLaneMessage($user, [
        'metaTemplate' => welcomeLaneTemplate(welcomeLaneComponents($replace)),
        'correlationId' => (string) Str::uuid(),
    ]));

    expect($result->errorCode)->toBe('invalid_template_components');
    Http::assertNothingSent();
})->with([
    'an image header' => [[0 => ['type' => 'header', 'parameters' => [['type' => 'image', 'image' => ['link' => WELCOME_LANE_VIDEO]]]]]],
    'an http video' => [[0 => ['type' => 'header', 'parameters' => [['type' => 'video', 'video' => ['link' => 'http://formy.example.test/a.mp4']]]]]],
    'a video with an id instead of a link' => [[0 => ['type' => 'header', 'parameters' => [['type' => 'video', 'video' => ['id' => '123']]]]]],
    'one body parameter' => [[1 => ['type' => 'body', 'parameters' => [['type' => 'text', 'text' => 'נועה']]]]],
    'a body parameter over two lines' => [[1 => ['type' => 'body', 'parameters' => [['type' => 'text', 'text' => "נועה\nלוי"], ['type' => 'text', 'text' => 'בונים']]]]],
    'a button suffix with a space' => [[2 => ['type' => 'button', 'sub_type' => 'url', 'index' => '0', 'parameters' => [['type' => 'text', 'text' => 'a b']]]]],
    'a second button' => [[2 => ['type' => 'button', 'sub_type' => 'url', 'index' => '1', 'parameters' => [['type' => 'text', 'text' => 'home']]]]],
]);

it('keeps the existing purposes as strict as before', function () {
    Http::fake();
    config(['messaging.meta.invitation_template' => 'formy_document_invitation']);
    $user = Welcome::account();

    // The welcome's video header under the invitation purpose and name.
    $invitation = new MetaTemplate('formy_document_invitation', 'he', welcomeLaneComponents(), OutboundMessage::PURPOSE_INVITATION);
    $result = (new MetaCloudProvider())->send(welcomeLaneMessage($user, [
        'metaTemplate' => $invitation, 'purpose' => OutboundMessage::PURPOSE_INVITATION,
    ]));
    expect($result->errorCode)->toBe('invalid_template_components');

    // The welcome template name cannot stand in for the invitation.
    $renamed = new MetaTemplate('formy_account_welcome', 'he', [['type' => 'body', 'parameters' => [
        ['type' => 'text', 'text' => 'א'], ['type' => 'text', 'text' => 'ב'], ['type' => 'text', 'text' => 'ג'], ['type' => 'text', 'text' => 'https://formy.example.test/x'],
    ]]], OutboundMessage::PURPOSE_INVITATION);
    expect((new MetaCloudProvider())->send(welcomeLaneMessage($user, [
        'metaTemplate' => $renamed, 'purpose' => OutboundMessage::PURPOSE_INVITATION,
    ]))->errorCode)->toBe('template_mismatch');

    Http::assertNothingSent();
});

it('does not offer WhatsApp to workspaces when only the welcome is configured', function () {
    config(['messaging.meta.invitation_template' => null, 'messaging.pilot_workspace_ids' => []]);
    $dispatcher = MessageDispatcher::make();

    expect($dispatcher->accountWelcomeReady())->toBeTrue()
        ->and($dispatcher->supports('whatsapp'))->toBeFalse()
        ->and($dispatcher->canDeliver('whatsapp'))->toBeFalse();
});

it('reports the welcome template in the local readiness command', function () {
    $this->artisan('formy:messaging-status')
        ->expectsOutputToContain('Meta welcome template')
        ->expectsOutputToContain('Account welcome lane')
        ->assertSuccessful();
});
