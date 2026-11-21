<?php

use App\Integrations\Handlers\ExternalAutomationIntegration;
use App\Integrations\Handlers\MakeIntegration;
use App\Service\AI\Prompts\Form\FormChatEditPrompt;
use App\Service\Forms\ExternalSubmissionFileLinkPolicy;
use Illuminate\Support\Facades\Queue;

/**
 * What the assistant tells an owner who asks how to connect a form to Make.
 *
 * It used to answer only the rare question: pre-fill links and the signing
 * API, values travelling *into* Formy. The question owners actually ask is the
 * other direction — every new response reaching a scenario — and that answer
 * was missing entirely. An owner who asks and is told about something else
 * has paid for a message and still has no connection.
 *
 * The walkthrough now carries numbers and names that live in code: a timeout,
 * a link lifetime, the keys of the payload, the plan the card is on. Each is
 * pinned here to its source, so the prose cannot keep promising a number the
 * code has since changed.
 */
function makeKnowledge(): string
{
    $template = FormChatEditPrompt::PROMPT_TEMPLATE;

    $start = strpos($template, 'Connecting the form to Make');
    expect($start)->not->toBeFalse('The Make walkthrough has been renamed or removed.');

    $end = strpos($template, 'Pre-filling fields in advance', $start);
    expect($end)->not->toBeFalse('The section after the Make walkthrough has moved.');

    // Collapsed, because the prose wraps wherever it wraps and a number can
    // land on the line after the word that introduces it.
    return preg_replace('/\s+/u', ' ', substr($template, $start, $end - $start));
}

function makePayloadForm($test)
{
    $user = $test->createUser();
    $workspace = $test->createUserWorkspace($user);
    $form = $test->createForm($user, $workspace);

    $form->update([
        'properties' => [
            ['id' => 'full_name', 'name' => 'שם מלא', 'type' => 'text'],
            ['id' => 'phone', 'name' => 'טלפון', 'type' => 'phone_number'],
            ['id' => 'campaign', 'name' => 'קמפיין', 'type' => 'text', 'hidden' => true],
            ['id' => 'intro', 'name' => 'פתיח', 'type' => 'nf-text', 'content' => '<p>שלום</p>'],
        ],
    ]);

    return $form->fresh();
}

beforeEach(function () {
    Queue::fake();
});

it('answers the direction owners ask about first, in the order the setup happens', function () {
    $section = makeKnowledge();

    $steps = [
        'Webhooks › Custom webhook',
        '"אינטגרציות"',
        '"כתובת ה-Webhook מ-Make"',
        'Redetermine data structure',
        'Map from data',
        'switch the scenario on in Make',
    ];

    $positions = array_map(fn (string $step) => strpos($section, $step), $steps);

    foreach ($steps as $i => $step) {
        expect($positions[$i])->not->toBeFalse("The Make walkthrough no longer mentions {$step}.");
    }

    $sorted = $positions;
    sort($sorted);
    expect($positions)->toBe($sorted, 'The Make walkthrough steps are out of order.');

    // The reverse direction is mentioned, but after the answer, not instead of it.
    expect(strpos($section, 'Values travelling the other way'))->toBeGreaterThan(end($positions));
});

it('never sends an owner looking for a Formy app in Make', function () {
    // The Formy Make app is not in Make's public library. An owner told to
    // search for it searches, finds nothing, and concludes the integration
    // does not exist.
    expect(makeKnowledge())->toContain('never send an owner to look for one');
});

it('offers Make on the plan the integration catalogue puts it on', function () {
    $catalogue = json_decode(
        file_get_contents(resource_path('data/forms/integrations.json')),
        true,
        flags: JSON_THROW_ON_ERROR
    );

    expect($catalogue['make']['required_tier'])->toBe('free');
    expect(makeKnowledge())->toContain('included on every plan, Free too');
});

it('names the delivery timeout the handler uses', function () {
    $timeout = (new ReflectionClass(ExternalAutomationIntegration::class))
        ->getConstant('DELIVERY_TIMEOUT_SECONDS');

    expect($timeout)->toBeInt();
    expect(makeKnowledge())->toContain("up to {$timeout} seconds");
});

it('names the file link lifetime the workspace setting enforces', function () {
    $default = ExternalSubmissionFileLinkPolicy::DEFAULT_EXPIRATION_HOURS;
    $longestDays = max(ExternalSubmissionFileLinkPolicy::ALLOWED_EXPIRATION_HOURS) / 24;

    expect(makeKnowledge())
        ->toContain("after {$default} hours")
        ->toContain("up to {$longestDays} days");
});

it('describes the payload a Make scenario actually receives', function () {
    $form = makePayloadForm($this);

    $payload = MakeIntegration::shapeWebhookData(
        MakeIntegration::formatWebhookData($form, [
            'submission_id' => 42,
            'full_name' => 'דנה לוי',
            'campaign' => 'אביב',
        ])
    );

    // Every key the prompt tells the owner to map is really there.
    foreach (['form_id', 'form_title', 'form_slug', 'submission_id', 'data'] as $key) {
        expect($payload)->toHaveKey($key);
        expect(makeKnowledge())->toContain($key);
    }

    // Each answer holds value, name and type, and the prompt says to map value.
    expect($payload['data']['full_name'])->toMatchArray([
        'value' => 'דנה לוי',
        'name' => 'שם מלא',
        'type' => 'text',
    ]);
    expect(makeKnowledge())->toContain('Map value, never the title');

    // Hidden fields travel; a layout block and an unanswered question do not.
    expect($payload['data'])->toHaveKey('campaign');
    expect($payload['data'])->not->toHaveKey('intro');
    expect($payload['data'])->not->toHaveKey('phone');
    expect(makeKnowledge())
        ->toContain('Hidden fields are included')
        ->toContain('can be missing from data altogether');

    // The deprecated blocks are stripped for Make, so the prompt must not offer them.
    expect($payload)->not->toHaveKey('submission');
    expect($payload)->not->toHaveKey('message');
});

it('builds array pre-fill links the way the form reads them', function () {
    $initialization = file_get_contents(base_path('../client/lib/forms/composables/useFormInitialization.js'));

    expect($initialization)->toContain("key.endsWith('[]')");
    expect(FormChatEditPrompt::PROMPT_TEMPLATE)->toContain('?<מזהה השדה>[]=א&<מזהה השדה>[]=ב');
});
