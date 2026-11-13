<?php

use App\Models\Integration\FormIntegration;
use Illuminate\Support\Facades\Http;

/**
 * A Google Apps Script web app answering from a cold start can take longer
 * than five seconds. On 2026-10-01 both deliveries one form made to its script
 * failed at exactly that ceiling (cURL error 28 after 5001 ms, nothing
 * received), so neither response reached its owner's sheet.
 */
it('gives a slow receiver ten seconds before abandoning the delivery', function () {
    $timeouts = [];
    Http::fake(function ($request, array $options) use (&$timeouts) {
        $timeouts[] = $options['timeout'] ?? null;

        // Apps Script answers a POST with a redirect to the script's output.
        return Http::response('', 302, ['Location' => 'https://script.googleusercontent.com/macros/echo']);
    });

    $user = $this->actingAsProUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    $this->postJson(route('open.forms.integrations.create', $form), [
        'status' => 'active',
        'integration_id' => 'webhook',
        'logic' => null,
        'data' => ['webhook_url' => 'https://93.184.216.34/macros/s/abc/exec'],
    ])->assertSuccessful();

    $this->postJson(route('forms.answer', $form->slug), $this->generateFormSubmissionData($form))
        ->assertSuccessful();

    expect($timeouts)->toBe([10]);

    $this->assertDatabaseHas('form_integrations_events', [
        'integration_id' => FormIntegration::where('integration_id', 'webhook')->value('id'),
        'status' => 'success',
    ]);
});
