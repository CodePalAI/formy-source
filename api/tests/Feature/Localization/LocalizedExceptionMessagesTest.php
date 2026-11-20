<?php

use App\Exceptions\Handler;
use App\Models\Forms\Form;
use Illuminate\Database\Eloquent\ModelNotFoundException;
use Illuminate\Http\Exceptions\PostTooLargeException;
use Illuminate\Routing\Exceptions\InvalidSignatureException;
use Laravel\Sanctum\Exceptions\MissingAbilityException;
use Symfony\Component\HttpKernel\Exception\MethodNotAllowedHttpException;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;
use Symfony\Component\HttpKernel\Exception\ServiceUnavailableHttpException;

beforeEach(function () {
    $this->app->setLocale('he');
    $this->app->setFallbackLocale('he');
});

it('converts common framework exceptions to stable Hebrew messages', function ($exception, $expectedMessage) {
    $handler = app(Handler::class);
    $method = new ReflectionMethod($handler, 'convertExceptionToArray');
    $method->setAccessible(true);

    $payload = $method->invoke($handler, $exception);

    expect($payload['message'])->toBe($expectedMessage);
})->with([
    'invalid signature' => [new InvalidSignatureException(), 'הקישור אינו תקין או שפג תוקפו.'],
    'oversized request' => [new PostTooLargeException('The POST data is too large.'), 'הבקשה גדולה מדי. הקטינו את הקבצים או את כמות הנתונים ונסו שוב.'],
    'missing token ability' => [new MissingAbilityException(['forms:write']), 'לאסימון הגישה חסרה ההרשאה הנדרשת.'],
    'unsupported method' => [new MethodNotAllowedHttpException(['GET']), 'הפעולה המבוקשת אינה נתמכת בכתובת הזו.'],
    'maintenance mode' => [new ServiceUnavailableHttpException(), 'השירות אינו זמין כרגע. נסו שוב מאוחר יותר.'],
    'missing route' => [new NotFoundHttpException('The route could not be found.'), 'המשאב המבוקש לא נמצא.'],
    'missing model' => [(new ModelNotFoundException())->setModel(Form::class), 'המשאב המבוקש לא נמצא.'],
]);
