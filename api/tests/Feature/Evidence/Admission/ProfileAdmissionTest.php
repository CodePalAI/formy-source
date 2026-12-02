<?php

use App\Models\Forms\Form;
use App\Services\Evidence\Admission\ProfileAdmission;
use App\Services\Evidence\Plane\EvidencePlane;
use App\Services\Evidence\Plane\PlaneLease;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Str;
use App\Services\Evidence\Admission\ExternalMedia;

beforeEach(function (): void {
    config([
        'evidence.enabled' => true,
        'evidence.pilot_workspace_ids' => [],
        'evidence.binding.secret' => str_repeat('b', 32),
        'opnform.custom_code.enable_self_hosted' => false,
    ]);
    Cache::forget('evidence.plane_readiness.v1');
    $this->app->bind(EvidencePlane::class, fn () => new class () implements EvidencePlane {
        public function lease(): PlaneLease
        {
            return new PlaneLease((string) Str::uuid(), 1, 'running', CarbonImmutable::now('UTC'), CarbonImmutable::now('UTC')->addMinute());
        }
        public function status(): array
        {
            return ['state' => 'running', 'epoch' => 1];
        }
        public function intake(string $requestId, string $workspaceId, array $objects): array
        {
            return [];
        }
        public function upload(array $upload, string $bytes): void
        {
        }
        public function submitManifest(string $requestId, int $epoch, string $manifestBytes): array
        {
            return [];
        }
        public function publishCompletion(string $requestId, string $completionId, int $epoch, string $payloadBytes): array
        {
            return [];
        }
        public function lookupCompletion(string $completionId): array
        {
            return [];
        }
        public function submitDelivery(string $completionId, int $epoch, string $deliveryBytes): array
        {
            return [];
        }
        public function objectUrl(string $requestId, string $digestHex): array
        {
            return [];
        }
        public function root(string $date): array
        {
            return [];
        }
        public function proof(string $completionId): array
        {
            return [];
        }
        public function trustBundle(): array
        {
            return [];
        }
        public function signLegacyRoot(string $snapshotId, int $epoch, string $rootBytes): array
        {
            return [];
        }
        public function pause(array $actor, string $reasonCode, ?string $note): array
        {
            return [];
        }
        public function resume(array $actor, string $changeRef, string $remediation, array $readiness): array
        {
            return [];
        }
        public function controlLog(?string $since = null): array
        {
            return [];
        }
        public function placeHold(string $holdId, array $scope, string $reasonCode, array $actor): array
        {
            return [];
        }
        public function releaseHold(string $holdId, array $actor, string $changeRef): array
        {
            return [];
        }
        public function holds(): array
        {
            return [];
        }
        public function requestDeletion(string $requestId, array $actor, string $reasonCode): array
        {
            return [];
        }
    });
});

function admissionForm(array $overrides = []): Form
{
    $user = test()->createProUser();
    $workspace = test()->createUserWorkspace($user);
    config(['evidence.pilot_workspace_ids' => [(string) $workspace->id]]);

    $data = array_replace([
        'properties' => [[
            'id' => 'sig',
            'name' => 'Signature',
            'type' => 'signature',
            'hidden' => false,
            'required' => true,
        ]],
        'signing_document_type' => 'business_agreement',
        'signing_evidence_profile' => 'protected',
        'signing_signer_capacity' => 'self',
        'custom_css' => null,
        'custom_code' => null,
    ], $overrides);
    $blockedPurpose = in_array((string) ($data['signing_document_type'] ?? ''), (array) config('evidence.allowlist.groups.blocked', []), true) ? $data['signing_document_type'] : null;
    if ($blockedPurpose !== null) {
        $data['signing_document_type'] = 'business_agreement';
    }
    $form = test()->createForm($user, $workspace, $data);
    if ($blockedPurpose !== null) {
        $form->newQuery()->forDefinitionWrite()->whereKey($form->id)->update(['signing_document_type' => $blockedPurpose]);
        $form->refresh();
    }

    return $form;
}

it('evaluates admission rules and first failing rule order', function (): void {
    expect(app(ProfileAdmission::class)->evaluate(admissionForm(['properties' => []])))->toBeNull();

    $blockedForm = admissionForm([
        'signing_evidence_profile' => 'standard',
        'custom_css' => 'body{}',
    ]);
    $blockedForm->forceFill(['signing_document_type' => 'will']);
    $blocked = app(ProfileAdmission::class)->evaluate($blockedForm);
    expect($blocked->profile)->toBe('blocked')
        ->and($blocked->reasons[0]->code)->toBe('purpose_blocked');

    config(['evidence.enabled' => false]);
    $disabled = app(ProfileAdmission::class)->evaluate(admissionForm());
    expect($disabled->profile)->toBe('standard')
        ->and($disabled->reasons[0]->code)->toBe('service_disabled');
});

it('evaluates custom-code trigger matrix', function (): void {
    expect(app(ProfileAdmission::class)->evaluate(admissionForm(['custom_css' => 'body{}']))->reasons[0]->code)->toBe('custom_css_present')
        ->and(app(ProfileAdmission::class)->evaluate(admissionForm(['custom_code' => 'alert(1)']))->profile)->toBe('protected')
        ->and(app(ProfileAdmission::class)->evaluate(admissionForm(['custom_code' => 'alert(1)', 'custom_domain' => 'https://forms.example.test']))->reasons[0]->code)->toBe('custom_code_present');

    // The runtime rule: a self-hosted instance that allows custom code.
    config(['app.self_hosted' => true, 'opnform.custom_code.enable_self_hosted' => true]);
    expect(app(ProfileAdmission::class)->evaluate(admissionForm(['custom_code' => 'alert(1)']))->reasons[0]->code)->toBe('custom_code_present');
});

it('admits one case for every protected profile rule in order', function (string $name, array $formOverrides, ?Closure $setup, ?string $expectedCode, ?string $expectedProfile): void {
    $form = admissionForm($formOverrides);
    if ($setup) {
        $setup();
    }
    $decision = app(ProfileAdmission::class)->evaluate($form);

    if ($expectedCode === null) {
        expect($decision)->toBeNull();
    } else {
        expect($decision->reasons[0]->code)->toBe($expectedCode)
            ->and($decision->profile)->toBe($expectedProfile);
    }
})->with([
    'rule 1 no signature field' => ['rule 1', ['properties' => []], null, null, null],
    'rule 2 blocked purpose' => ['rule 2', ['signing_document_type' => 'will'], null, 'purpose_blocked', 'blocked'],
    'rule 3 service disabled' => ['rule 3', [], fn () => config(['evidence.enabled' => false]), 'service_disabled', 'standard'],
    'rule 4 purpose not allowed' => ['rule 4', ['signing_document_type' => 'general'], null, 'purpose_not_allowed', 'standard'],
    'rule 5 capacity not allowed' => ['rule 5', ['signing_signer_capacity' => 'parent_or_guardian'], null, 'capacity_not_allowed', 'standard'],
    'rule 6 workspace not enrolled' => ['rule 6', [], fn () => config(['evidence.pilot_workspace_ids' => []]), 'workspace_not_enrolled', 'standard'],
    'rule 8 form not opted in' => ['rule 8', ['signing_evidence_profile' => 'standard'], null, 'form_not_opted_in', 'standard'],
    'rule 9 custom css' => ['rule 9', ['custom_css' => 'body{}'], null, 'custom_css_present', 'standard'],
    'rule 9 external media' => ['rule 9', ['cover_picture' => 'https://images.unsplash.com/photo-1?w=1600'], null, 'external_media_present', 'standard'],
    'rule 10 multi party' => ['rule 10', ['signing_flow_enabled' => true], null, 'multi_party_not_in_pilot', 'standard'],
    'rule 11 editable submissions' => ['rule 11', ['editable_submissions' => true], null, 'editable_submissions_not_in_pilot', 'standard'],
    'rule 11 matching-record updates' => ['rule 11', ['database_fields_update' => ['amount_a']], null, 'editable_submissions_not_in_pilot', 'standard'],
]);


function admissionFreeForm(array $overrides = []): Form
{
    $user = test()->createUser();
    $workspace = test()->createUserWorkspace($user);
    config(['evidence.pilot_workspace_ids' => [(string) $workspace->id]]);

    return test()->createForm($user, $workspace, array_replace([
        'properties' => [[
            'id' => 'sig',
            'name' => 'Signature',
            'type' => 'signature',
            'hidden' => false,
            'required' => true,
        ]],
        'signing_document_type' => 'business_agreement',
        'signing_evidence_profile' => 'protected',
        'signing_signer_capacity' => 'self',
    ], $overrides));
}

it('rule 7 rejects workspaces whose plan is not eligible', function (): void {
    $decision = app(ProfileAdmission::class)->evaluate(admissionFreeForm());

    expect($decision->reasons[0]->code)->toBe('plan_not_eligible')
        ->and($decision->profile)->toBe('standard');
});

it('keeps first failing reason when a form fails multiple rules', function (): void {
    config(['evidence.enabled' => false]);
    $decision = app(ProfileAdmission::class)->evaluate(admissionForm([
        'signing_document_type' => 'will',
        'custom_css' => 'body{}',
        'signing_evidence_profile' => 'standard',
    ]));

    expect($decision->profile)->toBe('blocked')
        ->and($decision->reasons[0]->code)->toBe('purpose_blocked');
});

it('detects nf-code blocks only when they would run for signers', function (array $overrides, ?Closure $setup, string $profile, ?string $firstReason, bool $blocks): void {
    $properties = [
        ['id' => 'code', 'name' => 'Code', 'type' => 'nf-code', 'content' => $overrides['content'] ?? '<img src=x onerror=alert(1)>'],
        ['id' => 'sig', 'name' => 'Signature', 'type' => 'signature', 'hidden' => false, 'required' => true],
    ];
    unset($overrides['content']);
    if ($setup) {
        $setup();
    }

    $decision = app(ProfileAdmission::class)->evaluate(admissionForm(array_replace(['properties' => $properties], $overrides)));

    expect($decision->profile)->toBe($profile)
        ->and($decision->customCode['blocks'])->toBe($blocks);
    if ($firstReason !== null) {
        expect($decision->reasons[0]->code)->toBe($firstReason);
    } else {
        expect($decision->reasons)->toBeEmpty();
    }
})->with([
    'custom domain code block' => [['custom_domain' => 'https://forms.example.test'], null, 'standard', 'custom_code_block_present', true],
    'empty content on custom domain' => [['custom_domain' => 'https://forms.example.test', 'content' => '   '], null, 'protected', null, false],
    'no custom domain' => [[], null, 'protected', null, false],
    'self hosted flag' => [[], fn () => config(['app.self_hosted' => true, 'opnform.custom_code.enable_self_hosted' => true]), 'standard', 'custom_code_block_present', true],
    'entitlement ignored on custom domain' => [['custom_domain' => 'https://forms.example.test'], null, 'standard', 'custom_code_block_present', true],
]);

it('exposes the nf-code block trigger in the admission payload', function (): void {
    $form = admissionForm([
        'custom_domain' => 'https://forms.example.test',
        'properties' => [
            ['id' => 'code', 'name' => 'Code', 'type' => 'nf-code', 'content' => '<b>customer html</b>'],
            ['id' => 'sig', 'name' => 'Signature', 'type' => 'signature', 'hidden' => false, 'required' => true],
        ],
    ]);

    expect(app(ProfileAdmission::class)->evaluate($form)->toArray()['custom_code'])
        ->toBe(['css' => false, 'js' => false, 'blocks' => true]);
});

function formyAssetUrl(string $name, string $extension = 'png'): string
{
    return route('forms.assets.show', ['assetFileName' => $name.'_'.Str::uuid().'.'.$extension]);
}

function admissionSignature(): array
{
    return ['id' => 'sig', 'name' => 'Signature', 'type' => 'signature', 'hidden' => false, 'required' => true];
}

it('admits only media uploaded to Formy on protected forms', function (string $case, bool $external): void {
    $asset = formyAssetUrl('תמונה של חוזה');
    $block = fn (string $type, string $key, string $url): array => ['properties' => [['id' => 'm', 'name' => 'Media', 'type' => $type, $key => $url], admissionSignature()]];
    $overrides = match ($case) {
        'no media' => [],
        'uploaded cover and logo' => ['cover_picture' => $asset, 'logo_picture' => formyAssetUrl('logo')],
        'external cover' => ['cover_picture' => 'https://images.unsplash.com/photo-1?w=1600'],
        'external logo' => ['logo_picture' => 'https://cdn.example.test/logo.png'],
        'uploaded image block' => $block('nf-image', 'image_block', $asset),
        'external image block' => $block('nf-image', 'image_block', 'https://cdn.example.test/terms.png'),
        'video block' => $block('nf-video', 'video_block', 'https://www.youtube.com/watch?v=abc'),
        'uploaded audio block' => $block('nf-audio', 'audio_block', formyAssetUrl('voice', 'mp3')),
        'external audio block' => $block('nf-audio', 'audio_block', 'https://cdn.example.test/voice.mp3'),
        'focused block picture' => ['properties' => [['id' => 'q', 'name' => 'Q', 'type' => 'text', 'image' => ['url' => 'https://images.unsplash.com/photo-2', 'layout' => 'right-split']], admissionSignature()]],
        'option picture' => ['properties' => [['id' => 'q', 'name' => 'Q', 'type' => 'select', 'select' => ['options' => [['id' => 'a', 'name' => 'A', 'image' => 'https://cdn.example.test/a.png']]]], admissionSignature()]],
        'uploaded option picture' => ['properties' => [['id' => 'q', 'name' => 'Q', 'type' => 'select', 'select' => ['options' => [['id' => 'a', 'name' => 'A', 'image' => $asset]]]], admissionSignature()]],
        'picture in the description' => ['description' => '<p>Terms<img srcset="'.$asset.' 1x, https://cdn.example.test/b.png 2x"></p>'],
        'uploaded picture in the description' => ['description' => '<p><img src="'.$asset.'" alt=""></p>'],
        'asset path on another host' => ['cover_picture' => 'https://evil.example.test/forms/assets/x_'.Str::uuid().'.png'],
        'asset route with a nested path' => ['cover_picture' => Str::beforeLast($asset, '/').'/nested/x_'.Str::uuid().'.png'],
        'asset name without the upload UUID' => ['cover_picture' => route('forms.assets.show', ['assetFileName' => 'logo.png'])],
    };

    $decision = app(ProfileAdmission::class)->evaluate(admissionForm($overrides));
    $codes = array_map(fn ($reason) => $reason->code, $decision->reasons);

    expect(in_array('external_media_present', $codes, true))->toBe($external)
        ->and($decision->profile)->toBe($external ? 'standard' : 'protected');
})->with([
    ['no media', false],
    ['uploaded cover and logo', false],
    ['external cover', true],
    ['external logo', true],
    ['uploaded image block', false],
    ['external image block', true],
    ['video block', true],
    ['uploaded audio block', false],
    ['external audio block', true],
    ['focused block picture', true],
    ['option picture', true],
    ['uploaded option picture', false],
    ['picture in the description', true],
    ['uploaded picture in the description', false],
    ['asset path on another host', true],
    ['asset route with a nested path', true],
    ['asset name without the upload UUID', true],
]);

it('lists each external media URL once', function (): void {
    $form = admissionForm([
        'cover_picture' => 'https://cdn.example.test/a.png',
        'logo_picture' => 'https://cdn.example.test/a.png',
        'properties' => [['id' => 'v', 'name' => 'V', 'type' => 'nf-video', 'video_block' => ' https://youtu.be/x '], admissionSignature()],
    ]);

    expect(app(ExternalMedia::class)->urls($form))->toBe(['https://cdn.example.test/a.png', 'https://youtu.be/x']);
});
