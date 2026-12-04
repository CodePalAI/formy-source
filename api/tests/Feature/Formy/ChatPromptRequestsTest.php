<?php

use App\Service\AI\FormChat\FormChatConnections;
use App\Service\AI\FormChat\FormChatLifecycle;
use App\Service\AI\Prompts\Form\FormChatEditPrompt;
use App\Service\AI\Prompts\Form\FormChatOperationSchemas;

/*
 * What the assistant is told about the two other changes it requests rather
 * than makes: a connection from a pasted address, and whether the form is
 * published, closed or locked. The executor enforces them
 * (`AiChatConnectionsTest`, `AiChatLifecycleTest`); these pin the
 * instructions, the labels they quote and what the model is shown.
 */

function requestsSection(string $heading, string $next): string
{
    $template = FormChatEditPrompt::PROMPT_TEMPLATE;
    $start = strpos($template, $heading);
    expect($start)->not->toBeFalse("The section \"{$heading}\" has been renamed or removed.");

    return preg_replace('/\s+/u', ' ', substr($template, $start, strpos($template, $next, $start) - $start));
}

it('teaches a connection as a request, from an address the owner pasted', function () {
    $section = requestsSection('Connecting an address — `connect_integration`', 'Publishing, closing and the password');

    expect($section)->toContain('ask never assert')
        ->toContain('exactly as they pasted it')
        ->toContain('Never write, complete or correct an address')
        ->toContain('Google Sheets, Google Drive, Telegram and Morning sign in to an account')
        ->toContain('Never say it is connected, active or sending');
});

it('teaches publishing, closing and the password as requests, with no invented password', function () {
    $section = requestsSection('Publishing, closing and the password — `set_form_lifecycle`', 'Writing the summary');

    expect($section)->toContain('ask never assert')
        ->toContain('exactly as the owner typed it')
        ->toContain('Never make up a password')
        ->toContain('runs the editor\'s own publish button')
        ->toContain('max_submissions_count');
});

it('quotes only labels the interface renders', function () {
    $locale = json_decode(file_get_contents(base_path('../client/i18n/lang/he.json')), true, flags: JSON_THROW_ON_ERROR);
    $rendered = [];
    array_walk_recursive($locale, function ($value) use (&$rendered) {
        $rendered[] = $value;
    });
    $text = requestsSection('Connecting an address — `connect_integration`', 'Writing the summary');

    preg_match_all('/"([^"]*[\x{0590}-\x{05FF}][^"]*)"/u', $text, $matches);
    expect($matches[1])->not->toBeEmpty();
    foreach (array_unique($matches[1]) as $label) {
        expect(in_array($label, $rendered, true))->toBeTrue("The section quotes \"{$label}\", which the interface does not render.");
    }
});

it('shows the model the form\'s connections and state in its own blocks', function () {
    $prompt = new FormChatEditPrompt('תחברו את הטופס', 'טופס', [], [], [], [
        FormChatConnections::PARAM_CONTEXT => ['saved' => true, 'form_id' => 3, 'existing' => [
            ['integration_id' => 'webhook', 'status' => 'active', 'url' => 'https://example.com/hook/secret'],
        ]],
        FormChatLifecycle::PARAM_CONTEXT => ['saved' => true, 'visibility' => 'draft'],
    ]);
    $build = new ReflectionMethod($prompt, 'buildPrompt');
    $build->setAccessible(true);
    $text = $build->invoke($prompt);

    expect($text)->toContain("<current_connections>\n")
        ->toContain('- webhook to example.com (active)')
        ->not->toContain('hook/secret')
        ->toContain("<current_form_state>\n")
        ->toContain('State: draft, not published.');
});

it('offers both requests in the answer schema, strictly', function () {
    $operations = collect(FormChatOperationSchemas::build()['properties']['form_operations']['items']['anyOf'])->keyBy('title');

    foreach (['ConnectIntegration', 'SetFormLifecycle'] as $title) {
        $operation = $operations[$title];
        expect($operation['required'])->toBe(array_keys($operation['properties']))
            ->and($operation['additionalProperties'])->toBeFalse();
    }
    expect($operations['ConnectIntegration']['properties']['service']['enum'])->toBe(array_keys(FormChatConnections::SERVICES));
});
