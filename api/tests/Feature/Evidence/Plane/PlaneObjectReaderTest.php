<?php

declare(strict_types=1);

use App\Services\Evidence\Core\Digest;
use App\Services\Evidence\Plane\EvidencePlane;
use App\Services\Evidence\Plane\PlaneObjectReader;
use App\Services\Evidence\Plane\PlaneException;
use GuzzleHttp\Client;
use GuzzleHttp\Handler\MockHandler;
use GuzzleHttp\HandlerStack;
use GuzzleHttp\Psr7\Response;

it('refuses downloaded object bytes with a digest mismatch', function () {
    $plane = Mockery::mock(EvidencePlane::class);
    $plane->shouldReceive('objectUrl')->once()->andReturn(['url' => 'https://plane.example/object', 'expires_at' => '2026-09-23T00:00:00.000Z']);
    $client = new Client(['handler' => HandlerStack::create(new MockHandler([new Response(200, [], 'wrong')]))]);
    $reader = new PlaneObjectReader($plane, $client);

    expect(fn () => $reader->read((string) Illuminate\Support\Str::uuid7(), Digest::of('right')))->toThrow(PlaneException::class);
});

it('refuses non-https object URLs for HTTP planes', function () {
    $plane = Mockery::mock(EvidencePlane::class);
    $plane->shouldReceive('objectUrl')->once()->andReturn(['url' => 'http://plane.example/object', 'expires_at' => '2026-09-23T00:00:00.000Z']);

    expect(fn () => (new PlaneObjectReader($plane))->read((string) Illuminate\Support\Str::uuid7(), Digest::of('right')))->toThrow(PlaneException::class);
});
