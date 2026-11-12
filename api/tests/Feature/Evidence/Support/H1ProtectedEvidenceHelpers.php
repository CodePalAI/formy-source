<?php

use App\Models\Evidence\EvidenceObject;
use App\Models\Forms\Form;
use App\Service\Storage\FileUploadPathService;
use App\Services\Evidence\Binding\DisplayBinding;
use App\Services\Evidence\Capture\DisclosureRegistry;
use App\Services\Evidence\Capture\FormDefinitionObject;
use App\Services\Evidence\Core\CanonicalJson;
use App\Services\Evidence\Core\JsonObject;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;

function h1_user_workspace(): array
{
    $user = test()->createProUser();
    $workspace = test()->createUserWorkspace($user);
    config(['evidence.pilot_workspace_ids' => [(string) $workspace->id]]);

    return [$user, $workspace];
}

function h1_form(array $overrides = []): Form
{
    [$user, $workspace] = h1_user_workspace();
    $properties = $overrides['properties'] ?? [
        ['id' => 'amount_a', 'name' => 'Amount A', 'type' => 'number', 'hidden' => false, 'required' => false],
        ['id' => 'amount_b', 'name' => 'Amount B', 'type' => 'number', 'hidden' => false, 'required' => false],
        ['id' => 'sig', 'name' => 'Signature', 'type' => 'signature', 'hidden' => false, 'required' => true],
        ['id' => 'file', 'name' => 'Attachment', 'type' => 'files', 'hidden' => false, 'required' => false, 'allowed_file_types' => 'pdf'],
    ];
    unset($overrides['properties']);

    $data = array_replace([
        'properties' => $properties,
        'visibility' => 'public',
        'language' => 'he',
        'signing_document_type' => 'business_agreement',
        'signing_evidence_profile' => 'protected',
        'signing_signer_capacity' => 'self',
        'require_signer_identity_verification' => false,
    ], $overrides);
    $blockedPurpose = in_array((string) ($data['signing_document_type'] ?? ''), (array) config('evidence.allowlist.groups.blocked', []), true) ? $data['signing_document_type'] : null;
    if ($blockedPurpose !== null) {
        $data['signing_document_type'] = 'business_agreement';
    }
    $form = test()->createForm($user, $workspace, $data);
    if ($blockedPurpose !== null) {
        // The model's saving hook refuses a blocked purpose; tests seed one directly.
        $form->newQuery()->forDefinitionWrite()->whereKey($form->id)->update(['signing_document_type' => $blockedPurpose]);
        $form->refresh();
    }

    return $form;
}

function h1_pdf_upload(Form $form, string $fieldId = 'file'): string
{
    $uuid = (string) Str::uuid();
    $client = "contract_{$uuid}.pdf";
    Storage::put(FileUploadPathService::getTmpFileUploadPath($uuid, $form, $fieldId), "%PDF-1.4\n1 0 obj<<>>endobj\n%%EOF");

    return $client;
}

function h1_good_consent(array $overrides = []): array
{
    $text = app(DisclosureRegistry::class)->text('he-v2', 'he');

    return array_replace([
        'accepted' => true,
        'disclosure_version' => 'he-v2',
        'agreement_locale' => 'he',
        'disclosure_hash' => hash('sha256', $text),
        'accepted_at' => '2026-09-23T09:00:00.123Z',
    ], $overrides);
}

function h1_payload(Form $form, array $overrides = []): array
{
    return array_replace([
        'amount_a' => '100.0',
        'amount_b' => 3.14,
        'sig' => 'data:image/png;base64,' . base64_encode("\x89PNG\r\n\x1A\n" . 'png-bytes'),
        'file' => [h1_pdf_upload($form)],
        'signature_consent' => h1_good_consent(),
        'signature_audit_trail' => [['type' => 'consent_accepted', 'at' => '2026-09-23T09:00:00.123Z']],
        'evidence' => [
            'binding' => h1_binding($form),
            'capacity_acknowledged' => true,
            'framed' => false,
        ],
        'expected_form_revision' => $form->fresh()->definition_revision,
    ], $overrides);
}

function h1_binding(Form $form): string
{
    $fresh = $form->fresh();
    return app(DisplayBinding::class)->issue($fresh, app(FormDefinitionObject::class)->definitionDigest($fresh))['token'];
}

function h1_to_array(mixed $value): mixed
{
    if ($value instanceof JsonObject) {
        $value = $value->toArray();
    }
    if (is_array($value)) {
        return array_map(fn (mixed $item): mixed => h1_to_array($item), $value);
    }

    return $value;
}

function h1_decode_object(EvidenceObject $object): array
{
    return h1_to_array(CanonicalJson::decodeCanonical(Storage::disk($object->disk)->get($object->path)));
}
