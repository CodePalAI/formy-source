<?php

declare(strict_types=1);

/*
| Formy — what the AI form reader will accept.
|
| An organisation with a library of printable forms keeps them half in PDF and
| half in Word. Accepting only PDF asks them to convert hundreds of files by
| hand before they can start, so .docx is accepted and read as text.
|
| Legacy binary `.doc` is read too. The format is undocumented and only its
| text is recovered, but a library built up over two decades always has a .doc
| remainder, and asking somebody to open several hundred files and press
| "Save As" is the work the product was brought in to remove.
|
| Neither Word format is identified by its mime type. A .docx is a ZIP and a
| .doc is an Office container shared with Excel, so both are proved by opening
| the file and looking for the document inside.
*/

use App\Http\Requests\AiReadDocumentRequest;
use App\Service\AI\DocTextExtractor;
use App\Service\AI\DocxTextExtractor;
use App\Service\AI\Prompts\Form\ReadFormDocumentPrompt;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Facades\Storage;
use Tests\Support\CompoundFileBuilder;

function docxUpload(string $name = 'form.docx'): UploadedFile
{
    $path = tempnam(sys_get_temp_dir(), 'formy-upload-docx-');
    $zip = new ZipArchive();
    $zip->open($path, ZipArchive::OVERWRITE);
    $zip->addFromString('[Content_Types].xml', '<?xml version="1.0"?><Types/>');
    $zip->addFromString(
        'word/document.xml',
        '<?xml version="1.0"?><w:document xmlns:w="x"><w:body><w:p><w:r><w:t>טופס</w:t></w:r></w:p></w:body></w:document>'
    );
    $zip->close();

    return new UploadedFile($path, $name, DocxTextExtractor::MIME, null, true);
}

function legacyDocUpload(string $name = 'form.doc', ?string $mime = null): UploadedFile
{
    $path = tempnam(sys_get_temp_dir(), 'formy-upload-doc-');
    file_put_contents($path, CompoundFileBuilder::wordDocument(['המוסד לביטוח לאומי', 'שם מלא']));

    return new UploadedFile($path, $name, $mime ?? DocTextExtractor::MIME, null, true);
}

function aiDocumentZipUpload(string $name, string $mime, array $parts): UploadedFile
{
    $path = tempnam(sys_get_temp_dir(), 'formy-upload-document-');
    $zip = new ZipArchive();
    $zip->open($path, ZipArchive::OVERWRITE);

    foreach ($parts as $part => $contents) {
        $zip->addFromString($part, $contents);
    }

    $zip->close();

    return new UploadedFile($path, $name, $mime, null, true);
}

function aiDocumentTextUpload(string $name, string $mime, string $contents): UploadedFile
{
    $path = tempnam(sys_get_temp_dir(), 'formy-upload-text-document-');
    file_put_contents($path, $contents);

    return new UploadedFile($path, $name, $mime, null, true);
}

function aiDocumentUploadFor(string $extension): UploadedFile
{
    return match ($extension) {
        'xlsx' => aiDocumentZipUpload('טופס.xlsx', 'application/zip', [
            'xl/workbook.xml' => '<workbook><sheets><sheet name="א" r:id="rId1"/></sheets></workbook>',
            'xl/worksheets/sheet1.xml' => '<worksheet><sheetData><row><c t="inlineStr"><is><t>שם מלא</t></is></c></row></sheetData></worksheet>',
        ]),
        'ods' => aiDocumentZipUpload('טופס.ods', 'application/zip', [
            'content.xml' => '<office:document-content><table:table table:name="א"><table:table-row><table:table-cell><text:p>שם</text:p></table:table-cell></table:table-row></table:table></office:document-content>',
        ]),
        'pptx' => aiDocumentZipUpload('טופס.pptx', 'application/zip', [
            'ppt/slides/slide1.xml' => '<p:sld><a:p><a:r><a:t>שם מלא</a:t></a:r></a:p></p:sld>',
        ]),
        'odp' => aiDocumentZipUpload('טופס.odp', 'application/zip', [
            'content.xml' => '<office:document-content><draw:page draw:name="א"><text:p>שם מלא</text:p></draw:page></office:document-content>',
        ]),
        'odt' => aiDocumentZipUpload('טופס.odt', 'application/zip', [
            'content.xml' => '<office:document-content><text:p>שם מלא</text:p></office:document-content>',
        ]),
        'csv' => aiDocumentTextUpload('טופס.csv', 'application/vnd.ms-excel', "\xF9\xED,\xEB\xFA\xE5\xE1\xFA"),
        'tsv' => aiDocumentTextUpload('טופס.tsv', 'text/plain', "שם\tכתובת"),
        'rtf' => aiDocumentTextUpload('טופס.rtf', 'application/rtf', "{\\rtf1\\ansi\\ansicpg1255 \\'f9\\'ed}"),
        'txt' => aiDocumentTextUpload('טופס.txt', 'text/plain', 'שם מלא'),
        'md' => aiDocumentTextUpload('טופס.md', '', '# טופס'),
        'html' => aiDocumentTextUpload('טופס.html', 'text/html', '<html><body><p>שם מלא</p></body></html>'),
    };
}

it('advertises word documents alongside pdf and images', function () {
    $accepted = AiReadDocumentRequest::acceptedMimeTypes();

    expect($accepted)->toContain('application/pdf')
        ->and($accepted)->toContain(DocxTextExtractor::MIME)
        ->and($accepted)->toContain('image/png')
        ->and($accepted)->toContain(DocTextExtractor::MIME)
        ->and(ReadFormDocumentPrompt::SUPPORTED_DOCUMENT_MIMES)->toContain(DocxTextExtractor::MIME)
        ->and(ReadFormDocumentPrompt::SUPPORTED_DOCUMENT_MIMES)->toContain(DocTextExtractor::MIME)
        ->and(ReadFormDocumentPrompt::SUPPORTED_DOCUMENT_MIMES)->toContain('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
        ->and(ReadFormDocumentPrompt::SUPPORTED_DOCUMENT_MIMES)->toContain('text/html');
});

it('accepts a word document for reading', function () {
    Storage::fake();
    Queue::fake();
    $user = $this->actingAsUser();
    $this->createUserWorkspace($user);

    $response = $this->post(route('forms.ai.read-document'), [
        'file' => docxUpload(),
    ], ['Accept' => 'application/json']);

    // Past validation is all this asserts: the AI call itself is somebody
    // else's test, and whatever it answers here it is not a 422 about the file.
    expect($response->status())->not->toBe(422);
});

it('accepts a legacy .doc for reading', function () {
    Storage::fake();
    Queue::fake();
    $user = $this->actingAsUser();
    $this->createUserWorkspace($user);

    $response = $this->post(route('forms.ai.read-document'), [
        'file' => legacyDocUpload('טופס.doc'),
    ], ['Accept' => 'application/json']);

    expect($response->status())->not->toBe(422);
});

it('accepts a legacy .doc even when the browser reports a generic binary type', function () {
    // The mime a browser attaches to a .doc is not dependable: the same file
    // arrives as `application/msword` from one machine and as a generic binary
    // stream from the next. The extension and the container decide.
    Storage::fake();
    Queue::fake();
    $user = $this->actingAsUser();
    $this->createUserWorkspace($user);

    $response = $this->post(route('forms.ai.read-document'), [
        'file' => legacyDocUpload('טופס.doc', 'application/octet-stream'),
    ], ['Accept' => 'application/json']);

    expect($response->status())->not->toBe(422);
});

it('refuses a .doc that is not really a word document, with a way forward', function () {
    Storage::fake();
    Queue::fake();
    $user = $this->actingAsUser();
    $this->createUserWorkspace($user);

    $path = tempnam(sys_get_temp_dir(), 'formy-fake-doc-');
    file_put_contents($path, 'this is not a compound file');

    $response = $this->post(route('forms.ai.read-document'), [
        'file' => new UploadedFile($path, 'טופס.doc', DocTextExtractor::MIME, null, true),
    ], ['Accept' => 'application/json']);

    $response->assertStatus(422)->assertJsonValidationErrors('file');

    $message = $response->json('errors.file.0');

    expect($message)->toBe(trans('validation.ai_document_doc_unreadable'))
        ->and($message)->toContain('DOCX');
});

it('reads the text of a legacy .doc into the prompt', function () {
    $document = CompoundFileBuilder::wordDocument([
        'המוסד לביטוח לאומי',
        'טופס תביעה',
    ]);

    $prompt = new ReadFormDocumentPrompt($document, DocTextExtractor::MIME, 'טופס.doc');

    $reflection = new ReflectionMethod($prompt, 'documentContentPart');
    $part = $reflection->invoke($prompt);

    // Sent as text, not as a file: the model cannot open a legacy Word binary.
    expect($part['type'])->toBe('text')
        ->and($part['text'])->toContain('המוסד לביטוח לאומי')
        ->and($part['text'])->toContain('טופס תביעה');
});

it('accepts a word document even when fileinfo reports it as a plain zip', function () {
    Storage::fake();
    Queue::fake();
    $user = $this->actingAsUser();
    $this->createUserWorkspace($user);

    $upload = docxUpload();

    // The reason the rule opens the archive instead of trusting the mime type:
    // a .docx *is* a ZIP, and a host whose magic database predates the OOXML
    // rules says so. A `mimes:docx` rule would reject this.
    expect($upload->getMimeType())->toBe('application/zip');

    $response = $this->post(route('forms.ai.read-document'), [
        'file' => $upload,
    ], ['Accept' => 'application/json']);

    expect($response->status())->not->toBe(422);
});

it('refuses something merely named .docx', function () {
    Storage::fake();
    Queue::fake();
    $user = $this->actingAsUser();
    $this->createUserWorkspace($user);

    $response = $this->post(route('forms.ai.read-document'), [
        'file' => UploadedFile::fake()->create('not-really.docx', 10, DocxTextExtractor::MIME),
    ], ['Accept' => 'application/json']);

    $response->assertStatus(422)->assertJsonValidationErrors('file');

    expect($response->json('errors.file.0'))->toBe(trans('validation.ai_document_docx_unreadable'));
});

it('accepts new document text formats for reading', function (string $extension) {
    Storage::fake();
    Queue::fake();
    $user = $this->actingAsUser();
    $this->createUserWorkspace($user);

    $response = $this->post(route('forms.ai.read-document'), [
        'file' => aiDocumentUploadFor($extension),
    ], ['Accept' => 'application/json']);

    expect($response->status())->not->toBe(422);
})->with(['xlsx', 'ods', 'csv', 'tsv', 'pptx', 'odp', 'odt', 'rtf', 'txt', 'md', 'html']);

it('stores a staged spreadsheet with its canonical mime type', function () {
    Storage::fake();
    $user = $this->actingAsUser();
    $this->createUserWorkspace($user);

    $response = $this->post(route('forms.ai.attachments.store'), [
        'file' => aiDocumentUploadFor('xlsx'),
    ], ['Accept' => 'application/json']);

    $response->assertOk();

    expect($response->json('attachment.mime_type'))
        ->toBe('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
});

it('refuses renamed junk and mismatched office archives', function (UploadedFile $file) {
    Storage::fake();
    Queue::fake();
    $user = $this->actingAsUser();
    $this->createUserWorkspace($user);

    $this->post(route('forms.ai.read-document'), [
        'file' => $file,
    ], ['Accept' => 'application/json'])
        ->assertStatus(422)
        ->assertJsonValidationErrors('file');
})->with([
    'random bytes named xlsx' => fn () => aiDocumentTextUpload('not-really.xlsx', 'application/octet-stream', 'not a spreadsheet'),
    'docx renamed xlsx' => fn () => aiDocumentZipUpload('renamed.xlsx', 'application/zip', [
        'word/document.xml' => '<w:document><w:body><w:p><w:r><w:t>טופס</w:t></w:r></w:p></w:body></w:document>',
    ]),
]);
