<?php

use App\Jobs\Employees\DeleteEmployeeWorkspaceFiles;
use App\Models\Employees\EmployeeSettings;
use App\Service\Employees\EmployeeStorage;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Facades\Storage;

it('removes a deleted workspace\'s stored employee files', function () {
    Storage::fake(app(EmployeeStorage::class)->diskName());
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $other = $this->createUserWorkspace($user);
    EmployeeSettings::forWorkspace($workspace);

    $storage = app(EmployeeStorage::class);
    $mine = $storage->workspacePrefix($workspace->id) . '/cases/1/files/a/original.pdf';
    $theirs = $storage->workspacePrefix($other->id) . '/cases/2/files/b/original.pdf';
    $storage->put($mine, 'x');
    $storage->put($theirs, 'y');

    $workspace->delete();

    expect($storage->exists($mine))->toBeFalse()
        ->and($storage->exists($theirs))->toBeTrue();
});

it('leaves storage alone for a workspace that never opened employee onboarding', function () {
    Storage::fake(app(EmployeeStorage::class)->diskName());
    Queue::fake();
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);

    $workspace->delete();

    Queue::assertNotPushed(DeleteEmployeeWorkspaceFiles::class);
});
