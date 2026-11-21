<?php

namespace App\Service\Mcp\Schemas\FormsLifecycle;

use App\Models\Forms\Form;
use App\Service\Mcp\Schemas\ContractViolation;
use App\Service\Mcp\Schemas\CoreSchemas;
use App\Service\Mcp\Schemas\ErrorCode;
use App\Service\Mcp\Schemas\Scalars;
use App\Service\Mcp\Schemas\SchemaValidator;
use App\Service\Mcp\Schemas\ValueSchema;
use App\Service\Mcp\Schemas\ViolationCode;
use stdClass;

/**
 * The `forms.visibility` contract: `publish` makes forms public and `draft`
 * unpublishes them. One input, preview and result shape serves both; the
 * variant decides which transition, consequences and outcomes are truthful.
 */
final class UnpublishSchemas
{
    public const OPERATION = 'forms.visibility';

    public const MAX_TARGETS = 25;

    public const PUBLISH = 'publish';

    public const DRAFT = 'draft';

    public static function variants(): array
    {
        return [self::PUBLISH, self::DRAFT];
    }

    /** The visibility a target ends in once the variant commits. */
    public static function visibility(string $variant): string
    {
        return $variant === self::PUBLISH ? 'public' : 'draft';
    }

    public static function transition(string $variant, string $visibility): string
    {
        if ($visibility === self::visibility($variant)) {
            return 'no_op';
        }

        return $variant === self::PUBLISH ? 'publish' : 'unpublish';
    }

    public static function outcome(string $variant, bool $changed): string
    {
        if ($variant === self::PUBLISH) {
            return $changed ? 'published' : 'already_public';
        }

        return $changed ? 'unpublished' : 'already_draft';
    }

    public static function input(): ValueSchema
    {
        return ValueSchema::object([
            'variant' => ValueSchema::enum(self::variants()),
            'workspace_id' => Scalars::id(),
            'targets' => ValueSchema::list(ValueSchema::object([
                'form_id' => Scalars::id(),
                'expected_revision' => Scalars::id(),
            ]), self::MAX_TARGETS, 1),
            'idempotency_key' => Scalars::uuid(),
        ]);
    }

    public static function validateInput(stdClass $arguments): stdClass
    {
        $input = (new SchemaValidator())->validate(self::input(), $arguments);
        $ids = array_column($input->targets, 'form_id');
        if (count(array_unique($ids)) !== count($ids)) {
            throw ContractViolation::at(ErrorCode::InvalidInput, '$.targets', ViolationCode::Inconsistent);
        }
        usort($input->targets, fn (stdClass $left, stdClass $right) => $left->form_id <=> $right->form_id);

        return $input;
    }

    public static function consequences(string $variant, bool $changed): array
    {
        if (! $changed) {
            return ['no_change'];
        }

        return $variant === self::PUBLISH ? [
            'public_form_and_links_available',
            'responses_run_integrations_and_notifications',
            'counts_toward_active_form_limit',
            'requires_verified_email',
            'first_publication_follows_native_publishing',
            'normal_platform_safety_checks',
        ] : [
            'public_form_and_edit_links_unavailable',
            'preserves_submissions_versions_and_integrations',
            'does_not_cancel_issued_signing_requests',
            'does_not_recall_prior_deliveries',
            'other_links_and_jobs_keep_existing_access_checks',
            'normal_platform_safety_checks',
        ];
    }

    public static function preview(): ValueSchema
    {
        return ValueSchema::object([
            'kind' => ValueSchema::enum(['form_lifecycle']),
            'version' => ValueSchema::integer(1, 1),
            'operation_type' => ValueSchema::enum([self::OPERATION]),
            'operation_version' => ValueSchema::integer(1, 1),
            'variant' => ValueSchema::enum(self::variants()),
            'targets' => ValueSchema::list(ValueSchema::object(CoreSchemas::target() + [
                'expected_revision' => Scalars::id(),
                'title' => ValueSchema::text(500, 1),
                'visibility' => ValueSchema::enum(Form::VISIBILITY),
                'transition' => ValueSchema::enum(['publish', 'unpublish', 'no_op']),
            ]), self::MAX_TARGETS, 1),
            'counts' => self::counts(),
            'consequences' => ValueSchema::list(ValueSchema::enum(array_values(array_unique([
                ...self::consequences(self::PUBLISH, true), ...self::consequences(self::DRAFT, true), ...self::consequences(self::DRAFT, false),
            ]))), 6, 1, true),
            'cost' => ValueSchema::object(['kind' => ValueSchema::enum(['not_applicable'])]),
            'quota' => ValueSchema::list(ValueSchema::object([]), 0),
            'effect' => ValueSchema::enum(['not_executed']),
        ]);
    }

    public static function result(): ValueSchema
    {
        return ValueSchema::object([
            'kind' => ValueSchema::enum(['form_lifecycle_result']),
            'version' => ValueSchema::integer(1, 1),
            'operation_type' => ValueSchema::enum([self::OPERATION]),
            'operation_version' => ValueSchema::integer(1, 1),
            'variant' => ValueSchema::enum(self::variants()),
            'observation' => ValueSchema::enum(['recorded']),
            'items' => ValueSchema::list(ValueSchema::object(CoreSchemas::target() + [
                'previous_revision' => Scalars::id(),
                'revision' => Scalars::id(),
                'etag' => ValueSchema::text(80, 1, '^"form-[1-9][0-9]*-v[1-9][0-9]*"$'),
                'outcome' => ValueSchema::enum(['published', 'already_public', 'unpublished', 'already_draft']),
            ]), self::MAX_TARGETS, 1),
            'counts' => self::counts(),
            'effect' => ValueSchema::enum(['committed']),
        ]);
    }

    private static function counts(): ValueSchema
    {
        return ValueSchema::object([
            'targets' => ValueSchema::integer(1, self::MAX_TARGETS),
            'changes' => ValueSchema::integer(0, self::MAX_TARGETS),
            'unchanged' => ValueSchema::integer(0, self::MAX_TARGETS),
        ]);
    }
}
