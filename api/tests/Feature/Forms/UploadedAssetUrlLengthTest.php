<?php

use App\Http\Resources\FormResource;
use App\Models\Template;
use App\Service\Storage\StorageFileNameParser;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Tests\Support\TemplateContentFixture;

/**
 * B-H03: on 2026-10-18 the editor's save failed 34 times in a row, with
 * SQLSTATE 22001, because a logo uploaded from a file with a long Hebrew name
 * came back as a 309-character URL and `forms.logo_picture` was varchar(255).
 *
 * The URL of an uploaded image is now short to begin with, the columns that
 * hold one are `text`, and an address no image needs is a validation error
 * rather than a server error.
 */
beforeEach(function () {
    Storage::fake();
});

/** About 200 Hebrew letters and dashes, as a long document's file name is. */
function longHebrewFileName(): string
{
    return mb_substr(str_repeat('קלאסית-הגדולה-נובמבר---מבט-אל-העבר--התאמות-', 5), 0, 200);
}

/** The production URL the save choked on, with a 200-character name. */
function longHebrewAssetUrl(): string
{
    return 'https://formy.co.il/forms/assets/' . rawurlencode(longHebrewFileName()) . '_' . Str::uuid() . '.jpg';
}

function savedForm($test, $form, array $changes)
{
    $payload = array_merge((new FormResource($form))->toArray(request()), $changes);

    return $test->putJson(route('open.forms.update', $form), $payload, ['If-Match' => $payload['etag']]);
}

it('keeps a logo uploaded from a file with a 200-letter Hebrew name, through the upload and the save', function () {
    $user = $this->actingAsUser();
    $form = $this->createForm($user, $this->createUserWorkspace($user));
    $upload = $this->post('/upload-file', ['file' => UploadedFile::fake()->image('logo.png')])->assertCreated()->json();

    $url = $this->postJson('/open/forms/assets/upload', [
        'url' => longHebrewFileName() . '_' . $upload['uuid'] . '.png',
    ])->assertOk()->json('url');

    $name = rawurldecode(basename(parse_url($url, PHP_URL_PATH)));
    expect(mb_strlen(longHebrewFileName()))->toBe(200)
        ->and(strlen(rawurlencode(longHebrewFileName())))->toBeGreaterThan(900)
        // Short enough for any column and any page, and still named after the file.
        ->and(strlen($url))->toBeLessThanOrEqual(255)
        ->and($name)->toStartWith('קלאסית-הגדולה')
        ->and($name)->toEndWith('_' . $upload['uuid'] . '.png')
        ->and(Storage::exists('assets/forms/' . $name))->toBeTrue();

    savedForm($this, $form, ['logo_picture' => $url])->assertOk();

    expect($form->fresh()->logo_picture)->toBe($url);
});

it('saves a logo and a cover whose addresses run far past 255 characters', function () {
    $user = $this->actingAsUser();
    $form = $this->createForm($user, $this->createUserWorkspace($user));
    $logo = longHebrewAssetUrl();
    $cover = longHebrewAssetUrl();

    savedForm($this, $form, ['logo_picture' => $logo, 'cover_picture' => $cover])->assertOk();

    expect(strlen($logo))->toBeGreaterThan(1000)
        ->and($form->fresh()->logo_picture)->toBe($logo)
        ->and($form->fresh()->cover_picture)->toBe($cover);
});

it('answers an address no image needs with a validation error, not a server error', function () {
    $user = $this->actingAsUser();
    $form = $this->createForm($user, $this->createUserWorkspace($user));
    $tooLong = 'https://cdn.example.test/' . str_repeat('a', 2048) . '.png';

    savedForm($this, $form, ['logo_picture' => $tooLong, 'cover_picture' => $tooLong])
        ->assertUnprocessable()
        ->assertJsonValidationErrors(['logo_picture', 'cover_picture']);

    expect($form->fresh()->logo_picture)->toBeNull();
});

it('says what to do about a logo address that is too long, in Hebrew', function () {
    $user = $this->actingAsUser();
    $form = $this->createForm($user, $this->createUserWorkspace($user));
    app()->setLocale('he');

    savedForm($this, $form, ['logo_picture' => 'https://cdn.example.test/' . str_repeat('a', 2048) . '.png'])
        ->assertUnprocessable()
        ->assertJsonValidationErrors([
            'logo_picture' => 'כתובת הלוגו ארוכה מדי: אפשר עד 2048 תווים. העלו את התמונה עצמה, או הדביקו כתובת קצרה יותר.',
        ]);
});

it('refuses an asset reference whose extension names another upload, and leaves that one alone', function () {
    $this->actingAsUser();
    $upload = $this->post('/upload-file', ['file' => UploadedFile::fake()->image('logo.png')])->assertCreated()->json();
    $victim = (string) Str::uuid();
    Storage::put('assets/forms/' . $victim, 'someone else\'s logo');

    $this->postJson('/open/forms/assets/upload', [
        'url' => 'x_' . $upload['uuid'] . '.png/' . $victim,
    ])->assertUnprocessable()->assertJsonValidationErrors('url');

    expect(Storage::get('assets/forms/' . $victim))->toBe('someone else\'s logo')
        ->and(Storage::exists($upload['key']))->toBeTrue();
});

it('keeps a template image address longer than its old 500-character column', function () {
    $content = TemplateContentFixture::bind();
    $user = $this->createUser(['email' => 'admin@opnform.com']);
    $this->actingAsUser($user);
    $form = $this->makeForm($user, $this->createUserWorkspace($user));
    $image = longHebrewAssetUrl();

    $this->postJson(route('templates.create'), [
        'name' => 'תבנית עם תמונה',
        'slug' => 'long-image-template',
        'short_description' => 'תיאור קצר',
        'description' => 'תיאור',
        'image_url' => $image,
        'form' => $form->getAttributes(),
        'questions' => [],
    ])->assertSuccessful();

    expect(Template::where('slug', 'long-image-template')->value('image_url'))->toBe($image);

    $content->delete();
});

it('stores the addresses of uploaded images in text columns', function (string $table, string $column) {
    expect(Schema::getColumnType($table, $column))->toBe('text');
})->with([
    ['forms', 'logo_picture'],
    ['forms', 'cover_picture'],
    ['templates', 'image_url'],
]);

it('names an uploaded asset within the URL budget the columns were sized for', function () {
    $uuid = (string) Str::uuid();
    $name = StorageFileNameParser::parse(longHebrewFileName() . "_{$uuid}.png")->getAssetFileName();

    expect(strlen(route('forms.assets.show', [$name])))->toBeLessThanOrEqual(255);
});
