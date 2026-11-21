<?php

use App\Service\Plans\PlanPolicy;
use App\Service\Storage\FileUploadPathService;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Facades\Storage;

it('deletes a temporary document when atomic AI acceptance refuses the request', function () {
    Storage::fake();
    Queue::fake();
    $user = $this->actingAsUser();
    $this->createUserWorkspace($user);

    $allowance = (int) PlanPolicy::aiGenerationsAllowance($user);
    for ($used = 0; $used < $allowance; $used++) {
        PlanPolicy::assertCanGenerateAi($user);
    }

    $this->post(route('forms.ai.read-document'), [
        'file' => UploadedFile::fake()->image('paper-form.png', 40, 40),
    ], ['Accept' => 'application/json'])
        ->assertForbidden()
        ->assertJsonPath('code', 'ai_generations');

    expect(Storage::allFiles(FileUploadPathService::getTmpFileUploadPath()))
        ->toBe([]);
});
