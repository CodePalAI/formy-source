<?php

namespace App\Service\Mcp\Contracts;

use InvalidArgumentException;

final readonly class OperationContract
{
    /**
     * @param list<string> $variants
     * @param list<string> $routes Exact Laravel METHOD URI templates; no HEAD aliases.
     * @param list<string> $sources Repository-relative paths.
     * @param list<string> $catalogs References, not copies of existing domain schemas.
     * @param list<string> $requiredTests
     */
    private function __construct(
        public string $id,
        public int $version,
        public string $domain,
        public string $intent,
        public Classification $classification,
        public string $justification,
        public ?string $plannedTool,
        public ?string $browserStep,
        public array $variants,
        public array $routes,
        public array $sources,
        public array $catalogs,
        public AuthorizationRequirements $authorization,
        public Disclosure $disclosure,
        public OperationSemantics $semantics,
        public PlannedSchema $input,
        public PlannedSchema $output,
        public string $owner,
        public string $documentation,
        public array $requiredTests,
        public string $example,
        public string $implementation,
        public string $availability,
    ) {
    }

    public static function fromArray(array $data, array $rules, array $schemas, array $catalogs): self
    {
        ContractData::keys($data, [
            'id', 'version', 'domain', 'intent', 'classification', 'risk', 'reason',
            'tool', 'browser_step', 'variants', 'routes', 'sources', 'catalogs',
            'rule', 'grants', 'disclosure', 'semantics', 'input', 'output', 'owner',
            'docs', 'tests', 'example', 'availability',
        ], [], 'operation');

        $id = ContractData::text($data['id'], 'operation.id');
        if (! preg_match('/^[a-z][a-z0-9]*(?:[._][a-z][a-z0-9_-]*)+$/D', $id)) {
            throw new InvalidArgumentException("{$id}: use a stable dotted operation ID.");
        }
        if (! is_int($data['version']) || $data['version'] < 1) {
            throw new InvalidArgumentException("{$id}: version must be a positive integer.");
        }
        $classification = Classification::from(ContractData::choice($data['classification'], array_column(Classification::cases(), 'value'), "{$id}.classification"));
        $risk = Risk::from(ContractData::choice($data['risk'], array_column(Risk::cases(), 'value'), "{$id}.risk"));
        if ($classification !== $risk->classification()) {
            throw new InvalidArgumentException("{$id}: {$risk->value} requires {$risk->classification()->value}, not {$classification->value}.");
        }
        $grants = array_map(
            fn (string $grant) => Grant::from(ContractData::choice($grant, array_column(Grant::cases(), 'value'), "{$id}.grants")),
            ContractData::strings($data['grants'], "{$id}.grants", $classification === Classification::Excluded),
        );
        $categories = array_map(fn (Grant $grant) => $grant->category(), $grants);
        if ($risk === Risk::Destructive && ! in_array('destructive', $categories, true)) {
            throw new InvalidArgumentException("{$id}: destructive operations need a separate destructive opt-in grant.");
        }
        if ($risk === Risk::Administration && ! in_array('administrative', $categories, true)) {
            throw new InvalidArgumentException("{$id}: administration needs an administrative opt-in grant.");
        }
        if ($classification === Classification::Direct && array_intersect($categories, ['destructive', 'administrative', 'financial', 'egress']) !== []) {
            throw new InvalidArgumentException("{$id}: privileged mutations cannot be classified direct.");
        }

        $tool = $data['tool'];
        if ($tool !== null && (! is_string($tool) || ! preg_match('/^formy_[a-z][a-z0-9_]{0,55}$/D', $tool)
            || preg_match('/(?:^|_)(?:execute|exec|eval|proxy|sql|shell|bash|http|fetch_url|run_code)(?:_|$)/', $tool))) {
            throw new InvalidArgumentException("{$id}: invalid or forbidden generic tool name.");
        }
        $step = $data['browser_step'];
        $disclosure = Disclosure::from(ContractData::choice($data['disclosure'], array_column(Disclosure::cases(), 'value'), "{$id}.disclosure"));
        if ($classification === Classification::BrowserCompleted) {
            ContractData::choice($step, ['authentication', 'secret_entry', 'human_signature', 'identity_verification', 'payment_authorization', 'provider_oauth', 'respondent_consent'], "{$id}.browser_step");
            if ($disclosure !== Disclosure::Continuation || $data['input'] !== 'continuation' || $data['output'] !== 'continuation') {
                throw new InvalidArgumentException("{$id}: human/secret completion returns only a secure continuation, never credentials or human proof.");
            }
        } elseif ($step !== null) {
            throw new InvalidArgumentException("{$id}: browser continuations are reserved for genuine human/security/secret steps.");
        } elseif ($disclosure === Disclosure::Continuation || $data['input'] === 'continuation' || $data['output'] === 'continuation') {
            throw new InvalidArgumentException("{$id}: ordinary customer operations cannot substitute an unclassified browser continuation.");
        }
        if ($classification === Classification::Excluded) {
            if ($tool !== null || $grants !== [] || $disclosure !== Disclosure::None || $data['input'] !== 'none' || $data['output'] !== 'none') {
                throw new InvalidArgumentException("{$id}: excluded operations cannot expose tools, grants or data.");
            }
        } elseif ($classification !== Classification::BrowserCompleted && $tool === null) {
            throw new InvalidArgumentException("{$id}: customer operations need an explicit planned tool.");
        } elseif ($data['input'] === 'none' || $data['output'] === 'none' || $disclosure === Disclosure::None) {
            throw new InvalidArgumentException("{$id}: customer operations require explicit input, output and disclosure contracts.");
        }

        $routes = ContractData::strings($data['routes'], "{$id}.routes", true);
        foreach ($routes as $route) {
            if (! preg_match('#^(GET|POST|PUT|PATCH|DELETE|OPTIONS) (?:[A-Za-z0-9_.-]+|\{[A-Za-z_][A-Za-z0-9_]*\??\})(?:/(?:[A-Za-z0-9_.-]+|\{[A-Za-z_][A-Za-z0-9_]*\??\}))*$#D', $route)) {
                throw new InvalidArgumentException("{$id}: invalid route [{$route}]; use exact METHOD URI, never wildcard exclusions.");
            }
        }
        $ruleId = ContractData::text($data['rule'], "{$id}.rule");
        if (! isset($rules[$ruleId])) {
            throw new InvalidArgumentException("{$id}: unknown authorization rule [{$ruleId}].");
        }
        if (($ruleId === 'excluded') !== ($classification === Classification::Excluded)) {
            throw new InvalidArgumentException("{$id}: only excluded inventory can use the excluded authorization rule.");
        }
        $collectionAuthority = match ($id) {
            'forms.list' => ['form.collection.read', [Grant::FormsRead], Disclosure::FormDefinition],
            'workspaces.read' => ['workspace.navigation.read', [Grant::WorkspacesRead], Disclosure::Metadata],
            default => null,
        };
        if (($collectionAuthority !== null && [$ruleId, $grants, $disclosure] !== $collectionAuthority)
            || ($collectionAuthority === null && in_array($ruleId, ['form.collection.read', 'workspace.navigation.read'], true))) {
            throw new InvalidArgumentException("{$id}: preserve the exact read-collection rule, metadata grant and disclosure; collection targets cannot substitute generic workspace authority.");
        }
        $references = ContractData::strings($data['catalogs'], "{$id}.catalogs", true);
        foreach ($references as $reference) {
            if (! array_key_exists($reference, $catalogs)) {
                throw new InvalidArgumentException("{$id}: unknown catalog [{$reference}].");
            }
        }
        $schema = function (string $direction) use ($data, $schemas, $id): PlannedSchema {
            $profile = ContractData::text($data[$direction], "{$id}.{$direction}");
            if (! isset($schemas[$direction][$profile])) {
                throw new InvalidArgumentException("{$id}: unknown {$direction} schema profile [{$profile}].");
            }

            return new PlannedSchema(
                "{$id}.{$direction}.v{$data['version']}",
                $profile,
                ContractData::strings($schemas[$direction][$profile], "schema {$direction}.{$profile}"),
            );
        };

        $contract = new self(
            $id,
            $data['version'],
            ContractData::text($data['domain'], "{$id}.domain"),
            ContractData::text($data['intent'], "{$id}.intent"),
            $classification,
            ContractData::text($data['reason'], "{$id}.reason"),
            $tool,
            $step,
            ContractData::strings($data['variants'], "{$id}.variants"),
            $routes,
            ContractData::paths($data['sources'], "{$id}.sources"),
            $references,
            AuthorizationRequirements::fromArray($ruleId, ContractData::object($rules[$ruleId], "rule {$ruleId}"), $grants, $disclosure, $classification),
            $disclosure,
            OperationSemantics::fromArray(ContractData::object($data['semantics'], "{$id}.semantics"), $risk, $id),
            $schema('input'),
            $schema('output'),
            ContractData::text($data['owner'], "{$id}.owner"),
            self::documentation($data['docs'], $id),
            ContractData::strings($data['tests'], "{$id}.tests"),
            ContractData::text($data['example'], "{$id}.example"),
            $classification === Classification::Excluded ? 'not_applicable' : 'planned',
            ContractData::choice($data['availability'], ['existing_surface', 'new_shared_operation', 'disabled_in_checkout', 'legacy_unwired'], "{$id}.availability"),
        );
        SourceBoundary::assert($contract);

        return $contract;
    }

    private static function documentation(mixed $value, string $id): string
    {
        $reference = ContractData::text($value, "{$id}.docs");
        [$path, $anchor] = array_pad(explode('#', $reference, 2), 2, '');
        ContractData::path($path, "{$id}.docs");
        if (! str_starts_with($path, 'docs/') || ! preg_match('/^[a-z][a-z0-9-]+$/D', $anchor)) {
            throw new InvalidArgumentException("{$id}.docs: expected a docs path and stable section anchor.");
        }

        return $reference;
    }
}
