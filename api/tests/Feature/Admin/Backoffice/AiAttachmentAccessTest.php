<?php

namespace Tests\Feature\Admin\Backoffice;

use App\Models\Forms\AI\AiFormCompletion;
use App\Models\User;
use App\Service\Storage\FileUploadPathService;
use Illuminate\Support\Facades\Config;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Facades\URL;

function aiAttachmentAdmin(): User
{
    Config::set('opnform.admin_emails', ['ai-attachment-admin@example.com']);
    Config::set('opnform.moderator_emails', ['ai-attachment-admin@example.com']);

    return User::factory()->create(['email' => 'ai-attachment-admin@example.com']);
}

function retainedCompletion(\Tests\TestCase $test, ?\App\Models\Forms\Form $form = null): AiFormCompletion
{
    $owner = User::factory()->create();
    $workspace = $test->createUserWorkspace($owner);
    $form ??= $test->createForm($owner, $workspace);
    $path = FileUploadPathService::getRetainedAiAttachmentPath(1, '2f1c8d40-0000-4000-8000-000000000000', 'contract.pdf');
    Storage::put($path, 'contract bytes');

    return AiFormCompletion::create([
        'user_id' => $owner->id,
        'form_id' => $form->id,
        'form_prompt' => 'build from contract',
        'status' => AiFormCompletion::STATUS_COMPLETED,
        'type' => AiFormCompletion::TYPE_FORM,
        'context' => [
            'attachments' => [[
                'id' => '2f1c8d40-0000-4000-8000-000000000000',
                'name' => 'contract.pdf',
                'mime_type' => 'application/pdf',
                'size' => 14,
                'path' => $path,
            ]],
        ],
        'attachments_expire_at' => now()->addDay(),
        'ip' => '127.0.0.1',
    ]);
}

beforeEach(function () {
    config(['filesystems.default' => 'local']);
    Storage::fake('local');
});

it('emits admin attachment metadata without storage paths and marks legacy rows unavailable', function () {
    $admin = aiAttachmentAdmin();
    $owner = User::factory()->create();
    $workspace = $this->createUserWorkspace($owner);
    $form = $this->createForm($owner, $workspace);
    $retained = retainedCompletion($this, $form);
    AiFormCompletion::create([
        'user_id' => $owner->id,
        'form_id' => $form->id,
        'form_prompt' => 'legacy',
        'status' => AiFormCompletion::STATUS_COMPLETED,
        'type' => AiFormCompletion::TYPE_FORM,
        'context' => [
            'attachments' => [[
                'id' => '2f1c8d40-0000-4000-8000-000000000001',
                'name' => 'old.pdf',
                'mime_type' => 'application/pdf',
                'size' => 10,
                'path' => 'tmp/ai/1/2f1c8d40-0000-4000-8000-000000000001/old.pdf',
            ]],
        ],
        'ip' => '127.0.0.1',
    ]);

    $items = $this->actingAs($admin)
        ->getJson(route('admin.backoffice.forms.show', $form->slug))
        ->assertSuccessful()
        ->json('admin.ai.items');

    $current = collect($items)->firstWhere('id', $retained->id);
    $legacy = collect($items)->firstWhere('prompt', 'legacy');

    expect($current['attachments'][0])
        ->toMatchArray([
            'id' => '2f1c8d40-0000-4000-8000-000000000000',
            'name' => 'contract.pdf',
            'mime_type' => 'application/pdf',
            'size' => 14,
            'available' => true,
        ])
        ->and($current['attachments'][0])->not->toHaveKey('path')
        ->and($legacy['attachments'][0]['available'])->toBeFalse()
        ->and($legacy['attachments'][0]['expires_at'])->toBeNull()
        ->and($legacy['attachments'][0])->not->toHaveKey('path');
});

it('returns an audited signed URL for admins and the signed route serves the file', function () {
    $admin = aiAttachmentAdmin();
    $completion = retainedCompletion($this);

    $payload = $this->actingAs($admin)
        ->postJson(route('admin.backoffice.ai-completions.attachments.link', [$completion, '2f1c8d40-0000-4000-8000-000000000000']))
        ->assertSuccessful()
        ->assertJsonPath('name', 'contract.pdf')
        ->json();

    $this->assertDatabaseHas('admin_audit_logs', [
        'action' => 'ai_attachment.accessed',
        'target_id' => (string) $completion->id,
    ]);

    $response = $this->get($payload['url'])->assertOk();
    expect($response->headers->get('content-disposition'))->toContain('attachment')
        ->and($response->headers->get('x-content-type-options'))->toBe('nosniff')
        ->and($response->baseResponse->getFile()->getContent())->toBe('contract bytes');
});

it('bounds both the admin link and the storage redirect by the retention expiry', function () {
    $this->freezeSecond();
    config(['filesystems.default' => 's3']);
    Storage::fake('s3');
    $admin = aiAttachmentAdmin();
    $completion = retainedCompletion($this);
    $expiresAt = now()->addMinute();
    $completion->forceFill(['attachments_expire_at' => $expiresAt])->save();

    $payload = $this->actingAs($admin)
        ->postJson(route('admin.backoffice.ai-completions.attachments.link', [$completion, '2f1c8d40-0000-4000-8000-000000000000']))
        ->assertSuccessful()
        ->assertJsonPath('expires_in', 60)
        ->json();
    parse_str(parse_url($payload['url'], PHP_URL_QUERY), $query);
    expect((int) $query['expires'])->toBe($expiresAt->getTimestamp());

    $this->travel(30)->seconds();
    Storage::shouldReceive('exists')->with($completion->context['attachments'][0]['path'])->andReturnTrue();
    Storage::shouldReceive('temporaryUrl')->once()
        ->withArgs(fn (string $path, $expires, array $options): bool => $path === $completion->context['attachments'][0]['path']
            && $expires->equalTo($expiresAt)
            && $options['ResponseContentType'] === 'application/pdf')
        ->andReturn('https://files.example.test/preview.pdf');
    $this->get($payload['url'])->assertRedirect('https://files.example.test/preview.pdf');

    $this->travel(31)->seconds();
    $this->get($payload['url'])->assertForbidden();
});

it('does not renew a five-minute access window when redirecting to storage', function () {
    $this->freezeSecond();
    config(['filesystems.default' => 's3']);
    Storage::fake('s3');
    $admin = aiAttachmentAdmin();
    $completion = retainedCompletion($this);
    $expiresAt = now()->addMinutes(5);

    $payload = $this->actingAs($admin)
        ->postJson(route('admin.backoffice.ai-completions.attachments.link', [$completion, '2f1c8d40-0000-4000-8000-000000000000']))
        ->assertSuccessful()
        ->assertJsonPath('expires_in', 300)
        ->json();

    $this->travel(4)->minutes();
    Storage::shouldReceive('exists')->with($completion->context['attachments'][0]['path'])->andReturnTrue();
    Storage::shouldReceive('temporaryUrl')->once()
        ->withArgs(fn (string $path, $expires): bool => $expires->equalTo($expiresAt))
        ->andReturn('https://files.example.test/preview.pdf');
    $this->get($payload['url'])->assertRedirect('https://files.example.test/preview.pdf');
});

it('rejects non-admins, unknown attachments, purged files and unsigned downloads', function () {
    $admin = aiAttachmentAdmin();
    $completion = retainedCompletion($this);
    $nonAdmin = User::factory()->create();

    $this->actingAs($nonAdmin)
        ->postJson(route('admin.backoffice.ai-completions.attachments.link', [$completion, '2f1c8d40-0000-4000-8000-000000000000']))
        ->assertForbidden();

    $this->actingAs($admin)
        ->postJson(route('admin.backoffice.ai-completions.attachments.link', [$completion, 'unknown']))
        ->assertNotFound();

    $context = $completion->context;
    $context['attachments_purged_at'] = now()->toIso8601String();
    $completion->forceFill(['context' => $context])->save();

    $this->actingAs($admin)
        ->postJson(route('admin.backoffice.ai-completions.attachments.link', [$completion, '2f1c8d40-0000-4000-8000-000000000000']))
        ->assertNotFound();

    $this->get(route('ai-attachments.download', [$completion, '2f1c8d40-0000-4000-8000-000000000000']))
        ->assertForbidden();

    $expiredUrl = URL::temporaryPublicSignedRoute(
        'ai-attachments.download',
        now()->subMinute(),
        [$completion->id, '2f1c8d40-0000-4000-8000-000000000000'],
    );
    $this->get($expiredUrl)->assertForbidden();

    expect(DB::table('admin_audit_logs')->where('action', 'ai_attachment.accessed')->count())->toBe(0);
});

it('shows what a document import covered beside the file it came from', function () {
    $admin = aiAttachmentAdmin();
    $owner = User::factory()->create();
    $workspace = $this->createUserWorkspace($owner);
    $form = $this->createForm($owner, $workspace);
    $chat = AiFormCompletion::create([
        'user_id' => $owner->id,
        'form_id' => $form->id,
        'form_prompt' => 'תבנה את הטופס מהקובץ',
        'status' => AiFormCompletion::STATUS_COMPLETED,
        'type' => AiFormCompletion::TYPE_FORM_CHAT,
        'result' => json_encode([
            'summary' => 'העתקתי את הטופס.',
            'document_import' => [
                'imported' => 42, 'fields' => 42, 'limit' => 30, 'over_limit' => true,
                'pages_read' => 6, 'pages_total' => 6,
            ],
        ]),
        'ip' => '127.0.0.1',
    ]);
    $generation = AiFormCompletion::create([
        'user_id' => $owner->id,
        'form_id' => $form->id,
        'form_prompt' => 'build from scan',
        'status' => AiFormCompletion::STATUS_COMPLETED,
        'type' => AiFormCompletion::TYPE_FORM,
        'result' => json_encode(['import_report' => ['pages_read' => 38, 'pages_total' => 40, 'missing' => []]]),
        'ip' => '127.0.0.1',
    ]);
    $plain = retainedCompletion($this, $form);

    $items = collect($this->actingAs($admin)
        ->getJson(route('admin.backoffice.forms.show', $form->slug))
        ->assertSuccessful()
        ->json('admin.ai.items'));

    expect($items->firstWhere('id', $chat->id)['import'])->toBe([
        'questions' => 42, 'fields' => 42, 'limit' => 30, 'over_limit' => true,
        'pages_read' => 6, 'pages_total' => 6,
    ])
        ->and($items->firstWhere('id', $generation->id)['import'])->toMatchArray([
            'questions' => null, 'over_limit' => false, 'pages_read' => 38, 'pages_total' => 40,
        ])
        ->and($items->firstWhere('id', $plain->id)['import'])->toBeNull();
});
