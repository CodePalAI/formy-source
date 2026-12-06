<?php

use App\Http\Controllers\Forms\FormController;
use App\Jobs\Form\StoreFormSubmissionJob;
use App\Service\Storage\FileUploadPathService;
use Illuminate\Support\Facades\Storage;

describe('database_fields_update field id guard', function () {
    it('rejects field ids that could break out of the JSON column selector', function ($fieldId) {
        expect(StoreFormSubmissionJob::isSafeFieldId($fieldId))->toBeFalse();
    })->with([
        'quote breakout' => "a' = 'a' and (select pg_sleep(5)) is null and 'x",
        'string concat exfiltration' => "a'||(select email from users limit 1)||'",
        'nested json arrow' => 'a->b',
        'double quote' => 'a"b',
        'whitespace' => 'a b',
        'empty' => '',
    ]);

    it('rejects non-string field ids', function () {
        expect(StoreFormSubmissionJob::isSafeFieldId(['a']))->toBeFalse()
            ->and(StoreFormSubmissionJob::isSafeFieldId(null))->toBeFalse();
    });

    it('accepts the uuid style ids the editor actually generates', function ($fieldId) {
        expect(StoreFormSubmissionJob::isSafeFieldId($fieldId))->toBeTrue();
    })->with([
        'uuid' => '9f2c1a44-6b1e-4f0a-9c3d-7a2b5e8d1c60',
        'snake case' => 'field_1',
        'alphanumeric' => 'abc123',
    ]);

    it('does not let an injected field id reach the submission query', function () {
        $user = $this->actingAsProUser();
        $workspace = $this->createUserWorkspace($user);

        $maliciousId = "a' = 'a' and (select pg_sleep(5)) is null and 'x";
        $form = $this->createForm($user, $workspace, [
            'properties' => [
                ['id' => $maliciousId, 'name' => 'Injected', 'type' => 'text'],
            ],
            'database_fields_update' => [$maliciousId],
        ]);

        $job = new StoreFormSubmissionJob($form, [$maliciousId => 'value']);

        expect(fn () => $job->handle())->toThrow(\Illuminate\Validation\ValidationException::class);

        expect($form->submissions()->count())->toBe(0);
    });
});

describe('shared form asset ownership', function () {
    it('refuses to pull an asset this form does not reference', function () {
        Storage::fake();

        $victim = $this->createUser();
        $victimWorkspace = $this->createUserWorkspace($victim);
        $victimForm = $this->createForm($victim, $victimWorkspace);

        $assetName = 'victim_cover-9f2c1a44-6b1e-4f0a-9c3d-7a2b5e8d1c60.png';
        $assetPath = FormController::ASSETS_UPLOAD_PATH . '/' . $assetName;
        Storage::put($assetPath, 'victim-image-bytes');

        $victimForm->cover_picture = route('forms.assets.show', [$assetName]);
        $victimForm->save();

        $attacker = $this->createProUser();
        $attackerWorkspace = $this->createUserWorkspace($attacker);
        $attackerForm = $this->createForm($attacker, $attackerWorkspace, [
            'properties' => [
                ['id' => 'file_1', 'name' => 'File', 'type' => 'files'],
            ],
        ]);

        $job = new StoreFormSubmissionJob($attackerForm, [
            'file_1' => [route('forms.assets.show', [$assetName])],
        ]);
        $job->handle();

        // The victim's asset must survive, and must not land in the attacker's form.
        expect(Storage::exists($assetPath))->toBeTrue()
            ->and(Storage::get($assetPath))->toBe('victim-image-bytes')
            ->and(Storage::exists(FileUploadPathService::getFileUploadPath($attackerForm->id, $assetName)))->toBeFalse();
    });

    it('still resolves an asset the form itself references, without removing it', function () {
        Storage::fake();

        $user = $this->actingAsProUser();
        $workspace = $this->createUserWorkspace($user);

        $assetName = 'own_cover-1a2b3c44-6b1e-4f0a-9c3d-7a2b5e8d1c60.png';
        $assetPath = FormController::ASSETS_UPLOAD_PATH . '/' . $assetName;
        Storage::put($assetPath, 'own-image-bytes');

        $form = $this->createForm($user, $workspace, [
            'properties' => [
                ['id' => 'file_1', 'name' => 'File', 'type' => 'files'],
            ],
        ]);
        $form->cover_picture = route('forms.assets.show', [$assetName]);
        $form->save();
        $form->refresh();

        $job = new StoreFormSubmissionJob($form, [
            'file_1' => [route('forms.assets.show', [$assetName])],
        ]);
        $job->handle();

        // Copied into the form's storage, and left in place in the shared directory.
        expect(Storage::exists($assetPath))->toBeTrue()
            ->and(Storage::exists(FileUploadPathService::getFileUploadPath($form->id, $assetName)))->toBeTrue();
    });
});
