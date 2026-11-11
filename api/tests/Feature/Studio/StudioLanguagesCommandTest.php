<?php

use App\Models\Studio\StudioDocument;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Tests\Helpers\DocumentFixtures;
use Tests\Helpers\StudioFakes;

/**
 * Bilingual Hebrew–Arabic forms read before the language rule counted the
 * Arabic a PDF prints as presentation forms were stored as Hebrew, so "forms
 * in Arabic" found none. The command reads them again from their text.
 */
it('reads a bilingual form\'s language again from its stored text', function () {
    Storage::fake();
    StudioFakes::configure();
    $text = 'טופס בקשה לתשלום דמי אבטלה למבוטח ' . str_repeat('ﻃﻠﺐ ﺩﻓﻊ ﺃﺟﺮﺓ ', 6);
    StudioFakes::engine(['inspect' => fn () => StudioFakes::inspect(['text' => $text, 'text_excerpt' => $text, 'language' => 'he'])]);
    [, $workspace] = StudioFakes::actingMember();

    $id = $this->post(route('studio.documents.store', $workspace), [
        'files' => [UploadedFile::fake()->createWithContent('t90200.pdf', DocumentFixtures::pdf(1))],
    ], ['Accept' => 'application/json'])->json('accepted.0.document.id');

    // Read with today's rule at upload; stored as Hebrew before it.
    expect(StudioDocument::find($id)->language)->toBe('mixed');
    StudioDocument::query()->whereKey($id)->update(['language' => 'he']);

    $this->artisan('studio:languages', ['workspace' => $workspace->id, '--dry-run' => true])
        ->expectsOutputToContain('Would change 1 document(s).')
        ->assertSuccessful();
    expect(StudioDocument::find($id)->language)->toBe('he');

    $this->artisan('studio:languages', ['workspace' => $workspace->id])
        ->expectsOutputToContain('Changed 1 document(s).')
        ->assertSuccessful();
    expect(StudioDocument::find($id)->language)->toBe('mixed');
});

it('reads a version\'s language from its text when the document points at it again', function () {
    Storage::fake();
    StudioFakes::configure();
    $text = 'טופס בקשה לתשלום דמי אבטלה למבוטח ' . str_repeat('ﻃﻠﺐ ﺩﻓﻊ ﺃﺟﺮﺓ ', 6);
    StudioFakes::engine(['inspect' => fn () => StudioFakes::inspect(['text' => $text, 'text_excerpt' => $text])]);
    [, $workspace] = StudioFakes::actingMember();
    $document = StudioDocument::find($this->post(route('studio.documents.store', $workspace), [
        'files' => [UploadedFile::fake()->createWithContent('t90200.pdf', DocumentFixtures::pdf(1))],
    ], ['Accept' => 'application/json'])->json('accepted.0.document.id'));

    // Inspected before the rule counted presentation forms; a rollback points at it again.
    $version = $document->currentVersion;
    \App\Models\Studio\StudioDocumentVersion::query()->whereKey($version->id)->update(['meta' => json_encode(['language' => 'he'] + $version->meta)]);
    app(\App\Service\Studio\StudioVersioning::class)->makeCurrent($document->fresh(), $version->fresh());

    expect($document->fresh()->language)->toBe('mixed');
});
