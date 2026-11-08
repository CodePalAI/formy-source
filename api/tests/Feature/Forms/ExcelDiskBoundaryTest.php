<?php

use Illuminate\Support\Facades\File;
use Illuminate\Support\Facades\Storage;
use League\Flysystem\PathTraversalDetected;
use Maatwebsite\Excel\Concerns\FromArray;
use Maatwebsite\Excel\Excel;
use Maatwebsite\Excel\Files\Disk;
use Maatwebsite\Excel\Files\LocalTemporaryFile;

beforeEach(function () {
    $this->originalDirectory = getcwd();
    $this->fixtureDisk = Storage::fake('excel-disk-boundary');
    $this->fixtureRoot = $this->fixtureDisk->path('');
    $this->fixtureDisk->makeDirectory('output');
    $this->fixtureDisk->makeDirectory('temporary');
    $this->fixtureDisk->put('outside.txt', 'Owned sentinel outside the approved export disk.');
    config([
        'filesystems.disks.excel-boundary-output' => [
            'driver' => 'local',
            'root' => $this->fixtureDisk->path('output'),
            'throw' => true,
        ],
        'excel.temporary_files.local_path' => $this->fixtureDisk->path('temporary'),
        'excel.temporary_files.remote_disk' => null,
    ]);
    $this->approvedDisk = Storage::disk('excel-boundary-output');
    $this->source = new LocalTemporaryFile($this->fixtureDisk->path('source.csv'));
    $this->source->put("short\n");
    $this->exportDisk = new Disk($this->approvedDisk);
});

afterEach(function () {
    if (isset($this->originalDirectory)) {
        expect(chdir($this->originalDirectory))->toBeTrue();
    }
    if (isset($this->fixtureRoot)) {
        expect(File::deleteDirectory($this->fixtureRoot))->toBeTrue();
    }
});

it('resolves an existing absolute destination inside the approved disk without overwriting another file', function () {
    $destination = $this->fixtureDisk->path('outside.txt');

    expect($this->exportDisk->copy($this->source, $destination))->toBeTrue()
        ->and($this->fixtureDisk->get('outside.txt'))->toBe('Owned sentinel outside the approved export disk.')
        ->and($this->approvedDisk->get($destination))->toBe("short\n");
});

it('rejects traversal even when it resolves to an existing file in the process working directory', function () {
    expect(chdir($this->approvedDisk->path('')))->toBeTrue();

    expect(fn () => $this->exportDisk->copy($this->source, '../outside.txt'))
        ->toThrow(PathTraversalDetected::class);
    expect($this->fixtureDisk->get('outside.txt'))->toBe('Owned sentinel outside the approved export disk.');
});

it('truncates an existing disk-relative export rather than leaving previous content behind', function () {
    $this->approvedDisk->put('result.csv', 'previous export content that must not remain');
    expect(chdir($this->approvedDisk->path('')))->toBeTrue();

    expect($this->exportDisk->copy($this->source, 'result.csv'))->toBeTrue()
        ->and($this->approvedDisk->get('result.csv'))->toBe("short\n");
});

it('removes the generated temporary export when the configured destination fails', function () {
    $export = new class () implements FromArray {
        public function array(): array
        {
            return [['owned fixture']];
        }
    };

    expect(fn () => app(Excel::class)->store($export, 'result.csv', 'missing-excel-boundary-disk', Excel::CSV))
        ->toThrow(InvalidArgumentException::class);
    expect($this->fixtureDisk->allFiles('temporary'))->toBe([]);
});
