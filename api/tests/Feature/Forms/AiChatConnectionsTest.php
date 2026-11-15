<?php

use App\Jobs\Form\GenerateAiFormChat;
use App\Models\Forms\AI\AiFormCompletion;
use App\Models\Integration\FormIntegration;
use App\Service\AI\FormChat\FormChatConnections;
use App\Service\AI\FormChat\FormChatOwnerWords;
use App\Service\AI\Prompts\Form\GeneratedFormCapabilities;
use App\Service\Plans\PlanPolicy;

/*
 * A connection the owner asked for by pasting its address: prepared from the
 * address they wrote, never saved until they confirm, and then saved through
 * the integrations endpoint the card uses.
 *
 * Addresses are public IP literals or Slack/Discord prefixes, so nothing here
 * resolves a host name.
 */

const CONNECT_URL = 'https://1.1.1.1/hooks/eval-form';

function connectOperation(string $service, string $url = CONNECT_URL): array
{
    return ['action' => 'connect_integration', 'service' => $service, 'url' => $url];
}

function proposeConnection(array $operations, string $words, array $context = [], array $extra = []): array
{
    return FormChatConnections::propose($operations, [
        FormChatConnections::PARAM_CONTEXT => array_replace(['saved' => true, 'form_id' => 5, 'existing' => []], $context),
        FormChatOwnerWords::PARAM_KEY => FormChatOwnerWords::fromTurn($words)->toParam(),
    ] + $extra);
}

/** One turn through the real job on a saved form, the model's answer given. */
function connectionTurn(array $operations, string $prompt, string $tier = 'basic', array $existing = []): array
{
    config(['feature-flags.enabled' => true, 'formy.pricing_enabled' => true]);
    $user = $tier === 'free' ? test()->actingAsUser(test()->createUser()) : test()->actingAsTierUser($tier);
    $workspace = test()->createUserWorkspace($user);
    PlanPolicy::assertCanGenerateAi($user);
    $form = test()->createForm($user, $workspace, ['properties' => [['id' => 'name', 'type' => 'text', 'name' => 'שם']]]);
    foreach ($existing as $integration) {
        FormIntegration::create(['form_id' => $form->id, 'status' => 'active'] + $integration);
    }

    $completion = AiFormCompletion::create([
        'user_id' => $user->id, 'type' => AiFormCompletion::TYPE_FORM_CHAT, 'form_prompt' => $prompt,
        'form_id' => $form->id, 'ip' => '127.0.0.1', 'status' => AiFormCompletion::STATUS_PENDING,
        'context' => ['form' => ['title' => 'טופס', 'properties' => $form->properties], 'workspace_id' => $workspace->id],
    ]);
    $answer = [
        'intent' => 'edit', 'summary' => 'חיברתי את הטופס.', 'answer' => null, 'limitations' => [],
        'operations' => [], 'form_title' => null, 'needs_conditional_logic' => false,
        'form_operations' => $operations, 'follow_ups' => [], 'prefill_links' => [],
    ];

    (new class ($completion, $answer) extends GenerateAiFormChat {
        public function __construct(AiFormCompletion $completion, private array $answer)
        {
            parent::__construct($completion);
        }

        protected function generateEdit(array $structure, array $properties, array $context, array $params): array
        {
            return $this->answer;
        }

        protected function generateLogic(array $properties): array
        {
            return [];
        }
    })->handle();

    return ['completion' => $completion->fresh()->mergeCasts(['result' => 'array']), 'form' => $form->fresh()];
}

it('prepares a Make connection from the address the owner pasted, and saves nothing', function () {
    ['completion' => $completion, 'form' => $form] = connectionTurn(
        [connectOperation('make')],
        'תשלחו כל תגובה לתרחיש ב-Make: ' . CONNECT_URL,
    );
    $proposal = $completion->result['proposals'][0];

    expect($proposal)->toMatchArray([
        'action' => 'connect_integration', 'form_id' => $form->id, 'service' => 'make',
        'integration_id' => 'make', 'url' => CONNECT_URL, 'host' => '1.1.1.1',
    ])
        ->and($proposal['payload'])->toBe([
            'integration_id' => 'make', 'status' => 'active', 'data' => ['webhook_url' => CONNECT_URL], 'logic' => null,
        ])
        ->and(FormIntegration::where('form_id', $form->id)->count())->toBe(0)
        ->and($completion->result['execution']['status'])->toBe('pending_confirmation')
        ->and($completion->result['summary'])->toBe(trans('messages.ai_form_chat.outcome_pending_confirmation'));
});

it('saves exactly that connection once the owner confirms it through the integrations endpoint', function () {
    ['completion' => $completion, 'form' => $form] = connectionTurn(
        [connectOperation('n8n')],
        'יש לנו n8n, הכתובת היא ' . CONNECT_URL,
    );
    $proposal = $completion->result['proposals'][0];

    test()->postJson(route('open.forms.integrations.create', $form->id), $proposal['payload'])->assertOk();

    $saved = FormIntegration::where('form_id', $form->id)->sole();
    expect($saved->integration_id)->toBe('webhook')
        ->and((array) $saved->data)->toMatchArray(['webhook_url' => CONNECT_URL])
        ->and($saved->status)->toBe('active');
});

it('connects Slack on a plan with it, with the card\'s own message settings', function () {
    $url = 'https://hooks.slack.com/services/T000/B000/XXXX';
    ['completion' => $completion, 'form' => $form] = connectionTurn([connectOperation('slack', $url)], 'תשלחו לסלאק: ' . $url);
    $proposal = $completion->result['proposals'][0];

    expect($proposal['payload']['data'])->toMatchArray(['slack_webhook_url' => $url, 'include_submission_data' => true, 'link_open_form' => true]);
    test()->postJson(route('open.forms.integrations.create', $form->id), $proposal['payload'])->assertOk();
    expect(FormIntegration::where('form_id', $form->id)->sole()->integration_id)->toBe('slack');
});

it('refuses Slack on a plan without it, and names nothing it cannot do', function () {
    $url = 'https://hooks.slack.com/services/T000/B000/XXXX';
    ['completion' => $completion, 'form' => $form] = connectionTurn([connectOperation('slack', $url)], 'תשלחו לסלאק: ' . $url, 'lite');

    expect($completion->result['proposals'])->toBe([])
        ->and($completion->result['outcomes'][0])->toMatchArray(['action' => 'connect_integration', 'reason' => 'capability_unavailable', 'field' => 'slack'])
        ->and(FormIntegration::where('form_id', $form->id)->count())->toBe(0);
});

it('refuses an address the owner did not write, even one completed from what they did', function (string $words) {
    $result = proposeConnection([connectOperation('make')], $words);

    expect($result['proposals'])->toBe([])
        ->and($result['outcomes'][0])->toMatchArray(['reason' => 'integration_unvouched_url', 'status' => 'rejected']);
})->with([
    'no address at all' => ['תחברו את הטופס ל-Make'],
    'a shorter one' => ['הכתובת היא https://1.1.1.1/hooks/eval'],
    'a longer one' => ['הכתובת היא https://1.1.1.1/hooks/eval-form-2'],
]);

it('refuses an address that is not public HTTPS, with the integrations screen\'s own reason', function (string $url) {
    $result = proposeConnection([connectOperation('webhook', $url)], 'הכתובת: ' . $url);

    expect($result['proposals'])->toBe([])
        ->and($result['outcomes'][0]['reason'])->toBe('integration_invalid_url')
        ->and($result['outcomes'][0]['value'])->not->toBe('');
})->with([
    'plain http' => ['http://1.1.1.1/hook'],
    'a private address' => ['https://10.0.0.5/hook'],
    'credentials in it' => ['https://user:pass@1.1.1.1/hook'],
]);

it('refuses a Slack or Discord address that is not one', function () {
    $result = proposeConnection([connectOperation('discord', CONNECT_URL)], 'לדיסקורד: ' . CONNECT_URL);

    expect($result['outcomes'][0])->toMatchArray(['reason' => 'integration_wrong_service', 'value' => 'https://discord.com/api/webhooks']);
});

it('reports an address already connected as no change', function () {
    $result = proposeConnection(
        [connectOperation('make', CONNECT_URL . '/')],
        'הכתובת: ' . CONNECT_URL . '/',
        ['existing' => [['integration_id' => 'make', 'status' => 'active', 'url' => CONNECT_URL]]],
    );

    expect($result['proposals'])->toBe([])
        ->and($result['outcomes'][0])->toMatchArray(['status' => 'no_change', 'reason' => 'integration_exists']);
});

it('refuses a form never saved, and an unknown service', function () {
    expect(proposeConnection([connectOperation('make')], CONNECT_URL, ['saved' => false])['outcomes'][0]['reason'])->toBe('integration_form_not_saved')
        ->and(proposeConnection([connectOperation('google_sheets')], CONNECT_URL)['outcomes'][0]['reason'])->toBe('invalid_operation');
});

it('takes one address once, however often an answer repeats it', function () {
    $result = proposeConnection([connectOperation('make'), connectOperation('make')], 'הכתובת: ' . CONNECT_URL);

    expect($result['proposals'])->toHaveCount(1)->and($result['outcomes'])->toBe([]);
});

it('lists the form\'s connections to the model by host, never by address', function () {
    $listing = FormChatConnections::promptListing([FormChatConnections::PARAM_CONTEXT => [
        'saved' => true, 'form_id' => 5,
        'existing' => [['integration_id' => 'make', 'status' => 'active', 'url' => 'https://hook.eu1.make.com/secret-token']],
    ]]);

    expect($listing)->toContain('make to hook.eu1.make.com (active)')
        ->not->toContain('secret-token')
        ->and(FormChatConnections::promptListing([]))->toContain('never been saved');
});

it('resolves Slack and Discord by the plan, like the integrations screen', function () {
    expect(GeneratedFormCapabilities::featureKeys())->toContain('pro_integrations');
});
