<?php

use App\Service\OpenAi\Utils\JsonFixer;
use Aws\Exception\InvalidJsonException;

it('keeps raw model output out of repair exceptions', function () {
    $secret = 'secret-customer-value-7f9f';
    $message = null;

    try {
        (new JsonFixer())->fix('{"secret":"' . $secret . '" garbage');
    } catch (InvalidJsonException $exception) {
        $message = $exception->getMessage();
    }

    expect($message)->not->toBeNull()
        ->and($message)->toContain('Could not repair the model JSON response')
        ->and($message)->not->toContain($secret);
});
