<?php

use App\Http\Resources\FormResource;
use App\Models\Forms\AI\AiFormCompletion;
use App\Service\AI\Prompts\Form\GeneratedFormCapabilities;
use App\Service\AI\Prompts\Form\GenerateFormPrompt;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Str;

/*
|--------------------------------------------------------------------------
| The generator does not author what the plan cannot keep
|--------------------------------------------------------------------------
|
| Reported as: create a simple form with AI on a Free account, and the moment
| it is saved a toast says one capability could not be kept on this plan —
| "SEO settings". The author never asked for SEO settings. The prompt did: it
| told the model to write `seo_meta` for public-facing forms, `FormCleaner`
| stripped it on save because Free does not include it, and the strip warning
| that exists to explain a *deliberate* loss instead announced one the product
| had quietly caused.
|
| So the account's entitlements ride with the generation params and the model
| is never asked for a capability that would be taken away again.
|
*/

/** Run a blueprint through the real generation post-processing. */
function generatedWithPlan(array $output, array $params): array
{
    $prompt = (new ReflectionClass(GenerateFormPrompt::class))->newInstanceWithoutConstructor();
    $prompt->formPrompt = 'טופס יצירת קשר';
    $prompt->params = $params + ['presentation_style' => 'classic'];

    return $prompt->processOutput($output);
}

/** The blueprint a public-facing form generation actually produces. */
function contactFormBlueprint(): array
{
    return [
        'title' => 'טופס יצירת קשר',
        'seo_meta' => [
            'page_title' => 'צרו קשר',
            'page_description' => 'נשמח לשמוע מכם בכל נושא',
        ],
        'properties' => [
            ['type' => 'text', 'core' => ['ref' => 'full_name', 'name' => 'שם מלא', 'required' => true]],
            ['type' => 'email', 'core' => ['ref' => 'email', 'name' => 'אימייל', 'required' => true]],
        ],
    ];
}

it('records what the requesting plan allows the generator to author', function () {
    $user = $this->actingAsUser();
    $this->createUserWorkspace($user);

    $this->postJson(route('forms.ai.generate'), [
        'form_prompt' => 'טופס יצירת קשר פשוט',
    ])->assertSuccessful();

    $params = AiFormCompletion::query()->latest('id')->firstOrFail()->generation_params;

    expect($params)->toHaveKey(GeneratedFormCapabilities::PARAM_KEY)
        ->and($params[GeneratedFormCapabilities::PARAM_KEY]['seo_meta'])->toBeFalse();
});

it('does not write SEO metadata into a form the plan will strip it from', function () {
    $user = $this->actingAsUser();
    $this->createUserWorkspace($user);

    $free = GeneratedFormCapabilities::forUser($user);

    expect(generatedWithPlan(contactFormBlueprint(), [GeneratedFormCapabilities::PARAM_KEY => $free]))
        ->not->toHaveKey('seo_meta');
});

it('saves a generated form without telling the author a capability was lost', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);

    $generated = generatedWithPlan(contactFormBlueprint(), [
        GeneratedFormCapabilities::PARAM_KEY => GeneratedFormCapabilities::forUser($user),
    ]);

    $skeleton = (new FormResource($this->makeForm($user, $workspace)))->toArray(request());

    $response = $this->postJson(route('open.forms.store'), array_merge(
        $skeleton,
        $generated,
        ['workspace_id' => $workspace->id],
    ))->assertSuccessful();

    // The regression: this used to come back naming `seo_meta`, seconds after
    // an author asked for a contact form and nothing else.
    expect($response->json('plan_strip_warnings') ?? [])->toBe([]);
});

it('still warns when the author supplied the paid value themselves', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);

    $skeleton = (new FormResource($this->makeForm($user, $workspace)))->toArray(request());

    $response = $this->postJson(route('open.forms.store'), array_merge(
        $skeleton,
        ['seo_meta' => ['page_title' => 'צרו קשר'], 'workspace_id' => $workspace->id],
    ))->assertSuccessful();

    // The counterpart to the test above, and the reason the warning exists: a
    // value the author typed into the SEO panel is worth telling them about.
    // It also proves that test is not passing because nothing warns any more.
    expect(collect($response->json('plan_strip_warnings') ?? [])->pluck('code'))
        ->toContain('seo_meta');
});

it('grounds explicit chat requests in the form workspace capabilities', function () {
    Queue::fake();
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    $response = $this->postJson(route('forms.ai.chat'), [
        'chat_prompt' => 'הציגו את שדה תעודת הזהות כשדה סיסמה',
        'form_id' => $form->id,
        'current_form_structure' => [
            'title' => 'טופס יצירת קשר',
            'properties' => [
                ['id' => Str::uuid()->toString(), 'type' => 'text', 'name' => 'תעודת זהות'],
            ],
        ],
    ])->assertSuccessful();

    $completion = AiFormCompletion::findOrFail($response->json('ai_form_completion_id'));
    $params = $completion->generation_params;

    // Explicit requests are accepted with authoritative context. Execution
    // receipts explain unavailable operations instead of claiming success.
    expect($params[GeneratedFormCapabilities::PARAM_KEY])
        ->toBe(GeneratedFormCapabilities::forWorkspace($workspace))
        ->and($params[GeneratedFormCapabilities::PARAM_KEY]['secret_input'])->toBeFalse()
        ->and($completion->context['workspace_id'])->toBe($workspace->id);
});

it('still writes SEO metadata for an account whose plan includes it', function () {
    $user = $this->actingAsUser();
    $this->createUserWorkspace($user);

    $entitled = GeneratedFormCapabilities::forUser($user);
    $entitled['seo_meta'] = true;

    expect(generatedWithPlan(contactFormBlueprint(), [GeneratedFormCapabilities::PARAM_KEY => $entitled]))
        ->toHaveKey('seo_meta');
});
