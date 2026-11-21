<?php

use Tests\Support\SubmissionWriterSourceScan;

it('keeps a reviewed inventory for every detected native response writer', function () {
    $root = dirname(__DIR__, 5);
    $groups = require $root.'/api/resources/contracts/submission-writers.php';
    $sources = [];
    foreach ($groups as $name => $group) {
        expect($name)->toBeString()
            ->and(array_keys($group))->toBe(['kind', 'boundary', 'sources', 'tests'])
            ->and($group['kind'])->toBeIn([
                'persistence', 'semantic', 'lifecycle', 'operational', 'storage-gated',
                'linked-record', 'projection', 'excluded', 'fixture',
            ])
            ->and($group['boundary'])->toBeString()->not->toBeEmpty()
            ->and($group['sources'])->toBeArray()->not->toBeEmpty()
            ->and($group['tests'])->toBeArray()->not->toBeEmpty();
        foreach ([...$group['sources'], ...$group['tests']] as $path) {
            expect($path)->toBeString()->not->toStartWith('/')->not->toContain('..');
            expect(is_file($root.'/'.$path), 'Missing submission-writer source or test: '.$path)->toBeTrue();
        }
        foreach ($group['sources'] as $path) {
            expect(array_key_exists($path, $sources), 'Duplicate submission-writer classification: '.$path)->toBeFalse();
            $sources[$path] = $name;
        }
    }
    $missing = array_diff(SubmissionWriterSourceScan::candidates($root), array_keys($sources));
    expect($missing, 'Classify and qualify new response-writer candidates in api/resources/contracts/submission-writers.php: '.implode(', ', $missing))
        ->toBe([]);
});

it('detects direct related builder and SQL write candidates without treating comments as writers', function (string $source, bool $expected) {
    expect(SubmissionWriterSourceScan::looksLikeWriter($source))->toBe($expected);
})->with([
    ['<?php FormSubmission::query()->insert($rows);', true],
    ['<?php FormSubmission::query()->toBase()->update($values);', true],
    ['<?php use App\Models\Forms\FormSubmission as Response; $row->saveQuietly();', true],
    ['<?php $form->submissions()->create($attributes);', true],
    ['<?php $row->participants()->whereKey($id)->update($attributes);', true],
    ['<?php function change(FormSubmissionParticipant $row) { $row->email = "next"; $row->save(); }', true],
    ['<?php DB::statement("UPDATE form_submissions SET status = ?", ["completed"]);', true],
    ['<?php FormSubmission::query()->toBase()->get();', false],
    ['<?php // FormSubmission::query()->delete();', false],
]);

it('keeps the public send-key ledger beside the native answer writers, never as one', function () {
    $root = dirname(__DIR__, 5);
    $groups = require $root.'/api/resources/contracts/submission-writers.php';

    // A repeated public send reaches a stored response only through the
    // native answer path; the ledger itself records which response a send
    // stored and never writes one.
    expect($groups['public_send_keys']['kind'])->toBe('linked-record')
        ->and($groups['public_send_keys']['sources'])->toContain(
            'api/app/Models/Forms/FormSubmissionSendKey.php',
            'api/app/Service/Forms/Submissions/PublicSendKey.php',
            'api/app/Console/Commands/PruneSubmissionSendKeys.php',
        )
        ->and($groups['native_answers']['sources'])->toContain(
            'api/app/Http/Controllers/Forms/PublicFormController.php',
            'api/app/Jobs/Form/StoreFormSubmissionJob.php',
        );
    foreach ($groups['public_send_keys']['sources'] as $path) {
        expect(SubmissionWriterSourceScan::looksLikeWriter((string) file_get_contents($root.'/'.$path)), $path)->toBeFalse();
    }
});
