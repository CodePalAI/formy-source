<?php

use App\Service\AI\AiAttachment;
use App\Service\AI\Prompts\Form\FormChatEditPrompt;
use App\Service\AI\Prompts\Form\FormChatOperationSchemas;
use App\Service\AI\Prompts\Prompt;
use App\Service\OpenAi\GptCompleter;
use Illuminate\Support\Facades\Storage;

/**
 * What the chat is told about a file it is sent.
 *
 * It used to be told not to rebuild the form from an attachment, and had one
 * answer's worth of room to write whatever it did instead - so a long form sent
 * to an empty one came back as its first page. It is now offered an import,
 * which hands the whole file to the document reader.
 */
beforeEach(function () {
    Storage::fake();
});

function importPromptAttachment(): AiAttachment
{
    $path = 'ai-attachments/staging/1/intake.txt';
    Storage::put($path, 'שם מלא: ____ טלפון: ____');

    return new AiAttachment('att-1', 'intake.txt', 'text/plain', 40, $path);
}

function importPrompt(array $attachments, array $blocksByRef = []): FormChatEditPrompt
{
    return new FormChatEditPrompt(
        formPrompt: 'תבנה את הטופס מהקובץ',
        formTitle: 'טופס חדש',
        blocksByRef: $blocksByRef,
        attachments: $attachments,
    );
}

function importPromptSchema(FormChatEditPrompt $prompt): array
{
    $property = new ReflectionProperty(Prompt::class, 'jsonSchema');
    $property->setAccessible(true);

    return $property->getValue($prompt);
}

function importPromptText(FormChatEditPrompt $prompt): string
{
    $method = new ReflectionMethod(Prompt::class, 'buildPrompt');
    $method->setAccessible(true);

    return $method->invoke($prompt);
}

it('offers a whole-file import only on a turn that carries a file', function () {
    $with = importPromptSchema(importPrompt([importPromptAttachment()]));
    $without = importPromptSchema(importPrompt([]));

    expect($with['properties'])->toHaveKey(FormChatOperationSchemas::DOCUMENT_IMPORT)
        ->and($with['required'])->toContain(FormChatOperationSchemas::DOCUMENT_IMPORT)
        ->and($with['properties']['operations']['description'])->toContain('document_import')
        ->and($without['properties'])->not->toHaveKey(FormChatOperationSchemas::DOCUMENT_IMPORT)
        ->and($without['required'])->not->toContain(FormChatOperationSchemas::DOCUMENT_IMPORT);
});

it('tells the chat to import a form rather than rewrite it, and never to stop at the first page', function () {
    $text = importPromptText(importPrompt([importPromptAttachment()]));

    expect($text)->toContain('`document_import`')
        ->toContain('never answer')
        ->toContain('with the first page')
        ->toContain('intake.txt')
        ->not->toContain('Do not rebuild the form from an attachment');
});

it('gives a turn with a file room to answer', function () {
    $property = new ReflectionProperty(Prompt::class, 'maxTokens');
    $property->setAccessible(true);

    expect($property->getValue(importPrompt([importPromptAttachment()])))->toBeGreaterThanOrEqual(16_000);
});

it('hands the import request back cleaned', function () {
    $prompt = importPrompt([importPromptAttachment()], ['b1' => ['id' => 'x', 'type' => 'text', 'name' => 'שם מלא']]);
    $completer = Mockery::mock(GptCompleter::class);
    $completer->shouldReceive('setPurpose', 'setJsonSchema', 'setSystemMessage', 'useStreaming', 'setReasoningEffort', 'completeChat')
        ->andReturnSelf();
    $completer->shouldReceive('getArray')->andReturn([
        'intent' => 'edit', 'summary' => 'מעתיקים את הטופס מהקובץ.', 'answer' => null, 'limitations' => [],
        'needs_conditional_logic' => false, 'operations' => [], 'form_title' => null,
        'settings_operations' => [], 'notification_operations' => [], 'form_operations' => [], 'follow_ups' => [],
        'document_import' => ['attachments' => [1, 4], 'after_ref' => 'b1'],
    ]);
    $prompt->setGptCompleter($completer);

    expect($prompt->execute()['document_import'])->toBe(['attachments' => [1], 'after_ref' => 'b1']);
});

it('reads a turn without the key as asking for no import', function () {
    $prompt = importPrompt([]);
    $completer = Mockery::mock(GptCompleter::class);
    $completer->shouldReceive('setPurpose', 'setJsonSchema', 'setSystemMessage', 'useStreaming', 'setReasoningEffort', 'completeChat')
        ->andReturnSelf();
    $completer->shouldReceive('getArray')->andReturn([
        'intent' => 'answer', 'summary' => 'אפשר לחבר את הטופס ל-Make.', 'answer' => null, 'limitations' => [],
        'needs_conditional_logic' => false, 'operations' => [], 'form_title' => null,
        'settings_operations' => [], 'notification_operations' => [], 'form_operations' => [], 'follow_ups' => [],
    ]);
    $prompt->setGptCompleter($completer);

    expect($prompt->execute()['document_import'])->toBeNull();
});
