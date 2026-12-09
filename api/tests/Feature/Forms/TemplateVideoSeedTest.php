<?php

use App\Models\Forms\FormSubmission;

/**
 * Template showcase captures seed demo responses straight into the database
 * (client/scripts/how-to-videos/seed-demo.php). A seeded response is on screen
 * beside one submitted on camera, in the responses table, its detail and its
 * exports, so it must be stored exactly as a real submission stores it.
 *
 * @param  array<int, array<string, mixed>> $submissions
 * @return array<string, mixed> what the script prints after SEED_JSON
 */
function seedDemoSubmissions(string $email, int $formId, array $submissions): array
{
    $payload = tempnam(sys_get_temp_dir(), 'seed-demo');
    file_put_contents($payload, json_encode(['form_id' => $formId, 'submissions' => $submissions], JSON_THROW_ON_ERROR));
    $env = ['SEED_MODE' => 'submissions', 'HOW_TO_EMAIL' => $email, 'SEED_PAYLOAD' => $payload];
    foreach ($env as $key => $value) {
        putenv("{$key}={$value}");
    }
    // The script runs only against a local stack.
    config(['app.url' => 'http://localhost']);
    ob_start();
    try {
        // In a scope of its own, as tinker runs it: its variables are not ours.
        (static function (string $script): void {
            require $script;
        })(base_path('../client/scripts/how-to-videos/seed-demo.php'));
    } finally {
        $printed = (string) ob_get_clean();
        foreach (array_keys($env) as $key) {
            putenv($key);
        }
        @unlink($payload);
    }

    return json_decode(substr($printed, strpos($printed, 'SEED_JSON ') + strlen('SEED_JSON ')), true, 512, JSON_THROW_ON_ERROR);
}

it('stores a seeded phone answer exactly as a real submission stores it', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, ['properties' => [
        ['id' => 'name', 'name' => 'שם מלא', 'type' => 'text'],
        ['id' => 'phone', 'name' => 'טלפון', 'type' => 'phone_number'],
        ['id' => 'typed', 'name' => 'טלפון לחירום', 'type' => 'phone_number', 'use_simple_text_input' => true],
    ]]);
    // What the phone field sends: the picker's country code, then the number.
    $answers = ['name' => 'נועה לוי', 'phone' => 'IL+972501234512', 'typed' => '050-1234512'];

    $this->postJson(route('forms.answer', $form->slug), $this->generateFormSubmissionData($form, $answers))
        ->assertSuccessful();
    $real = FormSubmission::latest('id')->firstOrFail()->data;

    $seeded = seedDemoSubmissions($user->email, $form->id, [['data' => $answers]]);
    $stored = FormSubmission::findOrFail($seeded['submissions'][0])->data;

    expect($real['phone'])->toBe('+972501234512')
        ->and($stored['phone'])->toBe($real['phone'])
        ->and($stored['typed'])->toBe($real['typed'])
        ->and($stored['name'])->toBe($real['name']);
});
