<?php

use App\Http\Requests\AiReadDocumentRequest;
use App\Service\AI\AiAttachmentTypes;
use App\Service\AI\Documents\DocumentConversionLimits;
use App\Service\AI\Documents\DocumentReadingPlan;
use App\Service\Plans\PlanPolicy;

it('keeps Studio upload acceptance separate from ordinary AI attachments and reading', function () {
    expect(DocumentConversionLimits::toArray())->toBe([
        'studio_upload_max_bytes' => 25 * 1024 * 1024,
        'ai_attachment_max_bytes' => 15 * 1024 * 1024,
        'max_reading_units' => 40,
        'text_segment_chars' => 3000,
    ])->and(AiReadDocumentRequest::MAX_KILOBYTES)->toBe(AiAttachmentTypes::MAX_KILOBYTES_PER_FILE)
        ->and(DocumentReadingPlan::TEXT_SEGMENT_CHARS)->toBe(3000);
});

it('reports effective conversion limits before spending any AI allowance', function () {
    config([
        'studio.upload.max_kilobytes' => 8 * 1024,
        'services.openai.document_reading.max_pages' => 7,
    ]);
    $user = $this->actingAsTierUser('lite');
    $this->createUserWorkspace($user);

    $this->getJson(route('forms.ai.usage'))
        ->assertOk()
        ->assertJsonPath('ai_limits.document_conversion', [
            'studio_upload_max_bytes' => 8 * 1024 * 1024,
            'ai_attachment_max_bytes' => 15 * 1024 * 1024,
            'max_reading_units' => 7,
            'text_segment_chars' => 3000,
        ])
        ->assertJsonPath('ai_limits.attachment_max_bytes', 15 * 1024 * 1024)
        ->assertJsonPath('ai_limits.attachments_total_max_bytes', 40 * 1024 * 1024);

    expect(PlanPolicy::aiGenerationsUsed($user->fresh()))->toBe(0);
});

it('uses the reading plan minimum rather than advertising a zero or negative ceiling', function (int $configured) {
    config(['services.openai.document_reading.max_pages' => $configured]);

    expect(DocumentConversionLimits::toArray()['max_reading_units'])->toBe(1);
})->with([0, -10]);
