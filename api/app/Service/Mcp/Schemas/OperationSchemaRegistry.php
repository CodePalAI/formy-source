<?php

namespace App\Service\Mcp\Schemas;

use App\Service\Mcp\Contracts\Classification;
use App\Service\Mcp\Contracts\OperationRegistry;
use App\Service\Mcp\Schemas\FormsLifecycle\TrashSchemas;
use App\Service\Mcp\Schemas\FormsLifecycle\UnpublishSchemas;
use App\Service\Mcp\Schemas\FormsLifecycle\CreateSchemas;
use App\Service\Mcp\Schemas\Cancellation\CancellationSchemas;
use InvalidArgumentException;
use JsonException;
use LogicException;

final class OperationSchemaRegistry
{
    /** @var array<string, OperationSchema> */
    private array $schemas = [];

    /** @param list<string> $integrationTypes Canonical resource data, never provider/user input. */
    public function __construct(private readonly OperationRegistry $operations, array $integrationTypes)
    {
        $read = fn (ValueSchema $data) => ['read' => $data];
        $authoring = AuthoringSchemas::saved($operations->get('forms.settings.draft'));
        $saved = ['saved' => $authoring, 'unchanged' => $authoring];
        $target = ValueSchema::object(CoreSchemas::target());
        $pagedTarget = ValueSchema::object(CoreSchemas::target() + CoreSchemas::pagination());
        $settings = DraftSchemas::settingCases($operations->get('forms.settings.draft'));
        $jobTypes = array_keys(array_filter($operations->all(), fn ($operation) => in_array($operation->classification, [Classification::Direct, Classification::ApprovalGated], true)));
        $job = ReceiptSchemas::job($jobTypes);
        $definitions = [
            ['context.current', ValueSchema::object([]), $read(CoreSchemas::context()), ['actor', 'connection', 'grants', 'workspace_bounds', 'form_bounds']],
            ['account.profile.read', ValueSchema::object([]), $read(AccountSchemas::profile()), ['profile', 'verification_status', 'security_status']],
            ['workspaces.read', ValueSchema::object(CoreSchemas::pagination()), $read(CoreSchemas::page(CoreSchemas::workspace())), ['list', 'details_from_list']],
            ['workspaces.folders.read', FolderSchemas::input(), $read(CoreSchemas::page(FolderSchemas::folder())), ['list']],
            ['forms.list', ValueSchema::object(['workspace_id' => Scalars::id()] + CoreSchemas::pagination()), $read(CoreSchemas::page(CoreSchemas::formSummary())), ['workspace']],
            ['forms.read', $target, $read(CoreSchemas::formDefinition($settings)), ['structure', 'settings', 'status'], true],
            ['forms.fields.inspect', $target, $read(ValueSchema::object(CoreSchemas::target() + ['fields' => ValueSchema::list(CoreSchemas::fieldMetadata(), 200)])), ['current_fields'], true],
            ['forms.history.read', $pagedTarget, $read(CoreSchemas::page(CoreSchemas::history())), ['versions']],
            // Native result profile only; the runtime composes its separate ledger admission wrapper.
            ['forms.create', CreateSchemas::input(), ['saved' => CreateSchemas::result(), 'unchanged' => CreateSchemas::result()], CreateSchemas::variants()],
            ['forms.trash', TrashSchemas::input(), ['saved' => TrashSchemas::result(), 'unchanged' => TrashSchemas::result()], TrashSchemas::variants()],
            ['forms.visibility', UnpublishSchemas::input(), ['saved' => UnpublishSchemas::result(), 'unchanged' => UnpublishSchemas::result()], UnpublishSchemas::variants()],
            ['forms.fields.draft', DraftSchemas::fieldChanges(), $saved, DraftSchemas::FIELD_TYPES, true],
            ['forms.settings.draft', DraftSchemas::settings($settings), $saved, array_keys($settings), true],
            ['forms.calculations.draft', DraftSchemas::calculations(), $saved, ['computed_fields'], true],
            ['forms.logic.draft', DraftSchemas::logic(), $saved, ['clear_logic', 'conditions', 'and_or_groups', 'branches', 'reference_validation'], true],
            ['submissions.query', DataSchemas::query(), $read(CoreSchemas::page(DataSchemas::submission())), ['completed', 'partial', 'selected_fields', 'historical_fields', 'repeater_items'], true],
            ['submissions.detail', DataSchemas::detail(), $read(DataSchemas::submission()), ['detail', 'historical_schema', 'partial_state', 'provenance'], true],
            ['submissions.analytics', DataSchemas::summaryQuery(), $read(DataSchemas::summary()), ['counts', 'field_summary', 'missingness', 'partial_vs_completed'], true],
            ['submissions.export', DataSchemas::export(), ['awaiting_approval' => ReceiptSchemas::approval()], ['csv', 'json', 'xlsx', 'selected_fields', 'filtered_rows', 'completed'], true],
            ['artifacts.redeem', ValueSchema::object(['artifact_id' => Scalars::uuid()]), $read(CoreSchemas::artifact()), ['metadata']],
            ['integrations.read', $pagedTarget, $read(CoreSchemas::page(CoreSchemas::integration($integrationTypes))), ['inventory']],
            ['operations.status', ValueSchema::object(['operation_id' => Scalars::uuid()]), $read($job), ['submission_export', 'form_pdf_archive', 'bulk_replace', 'bulk_notice', 'bulk_undo', 'document_import']],
            ['operations.result', ValueSchema::object(['operation_id' => Scalars::uuid()]), $read($job), ['receipt', 'partial_outcomes', 'uncertain']],
            ['operations.cancel', CancellationSchemas::input(), ['saved' => CancellationSchemas::result(), 'unchanged' => CancellationSchemas::result()], ['pending_approval', 'queued', 'unstarted_items', 'supported_running_cancel']],
        ];
        foreach ($definitions as [$id, $input, $output, $variants]) {
            $metadata = $operations->get($id);
            if (in_array($metadata->classification, [Classification::Excluded, Classification::BrowserCompleted], true)
                || $metadata->availability === 'disabled_in_checkout') {
                throw new LogicException('Executable contracts cannot enable excluded, disabled, or secret browser operations.');
            }
            if (array_diff($variants, $metadata->variants) !== []) {
                throw new LogicException('Executable variants must be explicit subsets of the canonical operation contract.');
            }
        }
        foreach ($definitions as $definition) {
            [$id, $input, $output, $variants] = $definition;
            $this->schemas[$id] = new OperationSchema($id, $operations->get($id)->version, $input, $output, $variants, $definition[4] ?? false);
        }
    }

    public static function application(): self
    {
        return self::fromDirectories(base_path('resources/mcp'), resource_path('data/forms'));
    }

    public static function fromDirectories(string $manifestDirectory, string $integrationDirectory): self
    {
        $path = $integrationDirectory.'/integrations.json';
        if (! is_readable($path)) {
            throw new InvalidArgumentException('The canonical integration catalog is required.');
        }
        try {
            $catalog = json_decode(file_get_contents($path), true, 32, JSON_THROW_ON_ERROR);
        } catch (JsonException) {
            throw new InvalidArgumentException('The canonical integration catalog must be valid JSON.');
        }
        if (! is_array($catalog) || $catalog === []) {
            throw new InvalidArgumentException('The canonical integration catalog must be a nonempty map.');
        }

        return new self(OperationRegistry::fromDirectory($manifestDirectory), array_keys($catalog));
    }

    /** @return array<string, OperationSchema> */
    public function all(): array
    {
        return $this->schemas;
    }

    public function get(string $operationId): OperationSchema
    {
        return $this->schemas[$operationId] ?? throw new ContractViolation(ErrorCode::UnsupportedContract);
    }

    public function operationVersion(string $operationId): int
    {
        return $this->operations->get($operationId)->version;
    }

    /** This is contract readiness, never authorized tools/list or handler availability. */
    public function readiness(string $operationId): array
    {
        $metadata = $this->operations->get($operationId);
        $schema = $this->schemas[$operationId] ?? null;

        return [
            'operation' => $operationId, 'version' => $metadata->version,
            'schema' => $schema === null ? 'planned' : 'executable',
            'supported_variants' => $schema?->variants ?? [],
            'handler' => 'not_implemented', 'production_ready' => false,
        ];
    }
}
