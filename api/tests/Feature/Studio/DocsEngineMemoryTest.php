<?php

use App\Service\Studio\Engine\DocsEngineClient;
use App\Service\Studio\Engine\EngineFile;
use App\Service\Studio\StudioStorage;
use Illuminate\Http\Client\Factory;
use Illuminate\Http\Client\PendingRequest;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Storage;
use Tests\Helpers\StudioFakes;

/*
 * A call to the docs engine carries its files inline, base64-encoded in one
 * JSON body. Laravel's PendingRequest refers to itself, so a sent request is
 * garbage only PHP's cycle collector frees; left to it, every call's body
 * stayed in memory until the next collection, and a worker making a few
 * forecast calls ran out of memory on the next one (FORMY-PHP-4X).
 */

/** Every PendingRequest made from here on, held weakly. */
function trackedPendingRequests(): ArrayObject
{
    $made = new ArrayObject;
    Http::swap(new class($made) extends Factory
    {
        public function __construct(private ArrayObject $made)
        {
            parent::__construct();
        }

        protected function newPendingRequest()
        {
            $request = parent::newPendingRequest();
            $this->made[] = WeakReference::create($request);

            return $request;
        }
    });

    return $made;
}

beforeEach(function () {
    Storage::fake();
    StudioFakes::configure();
});

it('frees each request it sent, with the files it carried, once the call returns', function () {
    $made = trackedPendingRequests();
    Http::fake(fn (Request $request) => StudioFakes::forecast($request));
    $client = app(DocsEngineClient::class);

    foreach ([1, 2, 3] as $batch) {
        $files = [];
        foreach (range(1, 3) as $i) {
            $files["d{$batch}{$i}"] = EngineFile::fromContents("f{$i}.pdf", str_repeat('x', 4096));
        }
        $client->forecast($files, ['rules' => []]);
    }

    expect($made)->toHaveCount(3);
    foreach ($made as $request) {
        expect($request->get())->toBeNull();
    }
});

it('reads a stored file into a forecast without keeping its bytes', function () {
    $path = 'studio/1/memory-test/original.pdf';
    app(StudioStorage::class)->disk()->put($path, '%PDF-1.7 stored');
    $file = EngineFile::fromPath($path, 'original.pdf');
    $sent = [];
    Http::fake(function (Request $request) use (&$sent) {
        $sent[] = base64_decode((string) $request['inputs'][0]['input_b64']);

        return StudioFakes::forecast($request);
    });

    app(DocsEngineClient::class)->forecast(['d1' => $file], ['rules' => []]);

    expect($sent)->toBe(['%PDF-1.7 stored'])
        ->and((fn () => $this->contents)->call($file))->toBeNull();
});

it('keeps a stored file it will send again, as match and then apply do', function () {
    $path = 'studio/1/memory-test/kept.pdf';
    app(StudioStorage::class)->disk()->put($path, '%PDF-1.7 kept');
    $file = EngineFile::fromPath($path, 'kept.pdf');

    expect($file->payload('inline'))->toBe(['input_b64' => base64_encode('%PDF-1.7 kept'), 'filename' => 'kept.pdf'])
        ->and((fn () => $this->contents)->call($file))->toBe('%PDF-1.7 kept');
});
