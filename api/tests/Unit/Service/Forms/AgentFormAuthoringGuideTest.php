<?php

use App\Service\AI\Prompts\Form\GenerateFormFieldsPrompt;
use App\Service\AI\Prompts\Form\GenerateFormPrompt;
use App\Service\Forms\AgentFormAuthoringGuide;

uses(Tests\TestCase::class);

it('defines one Hebrew-first authoring baseline for native AI prompts', function () {
    $reference = AgentFormAuthoringGuide::reference();
    $completePrompt = AgentFormAuthoringGuide::completeFormPrompt();
    $fieldsPrompt = AgentFormAuthoringGuide::fieldsPrompt();

    expect($reference)
        ->toHaveKeys(['objective', 'rules'])
        ->and($reference['rules'])->toHaveKeys(['context', 'copy', 'fields', 'layout', 'completion', 'integrity'])
        ->and($completePrompt)->toContain(
            'natural modern Hebrew',
            'Use placeholders only for a useful example or expected format',
            'Use a contextual Hebrew submit label',
            'Do not invent legal consent',
        )
        ->and($fieldsPrompt)->toContain('pair at most two related short fields on a row')
        ->and($fieldsPrompt)->not->toContain('Use a contextual Hebrew submit label');
});

it('injects the shared baseline into complete-form and field prompts', function () {
    $formPrompt = new class ('צור טופס יצירת קשר') extends GenerateFormPrompt {
        public function compiled(): string
        {
            return $this->buildPrompt();
        }
    };

    $fieldsPrompt = new class ('הוסף פרטי קשר', 'טופס יצירת קשר') extends GenerateFormFieldsPrompt {
        public function compiled(): string
        {
            return $this->buildPrompt();
        }
    };

    expect($formPrompt->compiled())
        ->toContain('Form authoring quality baseline')
        ->toContain('Use a contextual Hebrew submit label')
        ->not->toContain('{authoringGuidelines}')
        ->and($fieldsPrompt->compiled())
        ->toContain('Use clear human-facing labels')
        ->not->toContain('{authoringGuidelines}');
});
