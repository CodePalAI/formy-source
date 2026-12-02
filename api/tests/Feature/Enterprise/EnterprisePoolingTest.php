<?php

use App\Exceptions\PlanLimitException;
use App\Jobs\Form\GenerateAiForm;
use App\Models\Enterprise\EnterpriseUsageCounter;
use App\Models\Enterprise\EnterpriseUsageLedgerEntry;
use App\Models\Forms\AI\AiFormCompletion;
use App\Models\User;
use App\Models\Workspace;
use App\Service\AI\AiCompletionAcceptance;
use App\Service\AI\Prompts\Studio\DescribeQuickTemplatePrompt;
use App\Service\Enterprise\EnterpriseAiQuota;
use App\Service\Enterprise\EnterpriseQuota;
use App\Service\Enterprise\EnterpriseUsage;
use App\Service\Plans\PlanPolicy;
use App\Service\Studio\StudioTemplateDescriber;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\Queue;
use Tests\Helpers\ScriptedCompleter;
use Tests\Helpers\StudioFakes;
use Tests\Support\EnterpriseFixtures;

/**
 * One organisation, one pool. Two of its workspaces and three colleagues,
 * each on a different plan of their own (Free, Lite, Pro), all draw AI from
 * the single counter of the contract year: nobody is held to a monthly
 * allowance of their own while working on the organisation's forms, and
 * every way of breaking the pool down adds back up to it.
 */
beforeEach(function () {
    $this->travelTo(CarbonImmutable::parse('2026-03-15 09:00:00', 'UTC'));
    StudioFakes::configure();

    $this->customer = EnterpriseFixtures::customer(['name' => 'מועצה אזורית הדוגמה']);
    $this->contract = EnterpriseFixtures::activeContract($this->customer);

    $this->north = poolingWorkspace('מחוז צפון');
    $this->south = poolingWorkspace('מחוז דרום');

    // Three colleagues, each on a plan of their own. The Free one also has a
    // workspace of their own, outside the organisation.
    $this->free = $this->createUser(['name' => 'נועה חופשית']);
    $this->personal = $this->createUserWorkspace($this->free);
    $this->lite = $this->createUserOnTier('lite', $this->createUser(['name' => 'דני לייט']));
    $this->pro = $this->createUserOnTier('pro', $this->createUser(['name' => 'רות פרו']));

    EnterpriseFixtures::addMember($this->north, $this->free);
    EnterpriseFixtures::addMember($this->north, $this->lite);
    EnterpriseFixtures::addMember($this->south, $this->lite);
    EnterpriseFixtures::addMember($this->south, $this->pro);
});

afterEach(function () {
    $this->travelBack();
});

/** A workspace of the organisation's, named `$name`, owned by someone on Free. */
function poolingWorkspace(string $name): Workspace
{
    $test = test();
    $owner = $test->createUser();
    $workspace = $test->createUserWorkspace($owner);
    $workspace->forceFill(['name' => $name])->save();
    EnterpriseFixtures::link($test->customer, $workspace, $owner);

    return $workspace->fresh();
}

/** The contract year's AI counter: the organisation's one pool. */
function poolingCounter(): EnterpriseUsageCounter
{
    return EnterpriseUsageCounter::query()
        ->where('enterprise_contract_id', test()->contract->id)
        ->where('metric', EnterpriseAiQuota::METRIC)
        ->sole();
}

/** The AI meter of a workspace's usage page, as `$viewer` sees it. */
function poolingMeter(User $viewer, Workspace $workspace): array
{
    test()->actingAs($viewer);

    return test()->getJson(route('open.workspaces.enterprise.usage', $workspace))->assertOk()->json('enterprise.ai');
}

/** A request for a new form from a description, as the editor sends it. */
function poolingCompletion(User $user): array
{
    return [
        'user_id' => $user->id,
        'form_prompt' => 'טופס הרשמה לחוג קיץ',
        'status' => AiFormCompletion::STATUS_PENDING,
        'type' => AiFormCompletion::TYPE_FORM,
        'ip' => '127.0.0.1',
    ];
}

/**
 * Breakdown rows keyed by their key, sorted, without the key itself.
 *
 * @param  list<array<string, mixed>>  $rows
 */
function poolingRows(array $rows): array
{
    $keyed = [];
    foreach ($rows as $row) {
        $keyed[$row['key']] = array_diff_key($row, ['key' => true]);
    }
    ksort($keyed);

    return $keyed;
}

/** @param  list<array{units: int}>  $rows */
function poolingSum(array $rows): int
{
    return array_sum(array_column($rows, 'units'));
}

it('draws every colleague\'s AI, in every workspace, from the one pool of the contract year', function () {
    $ai = app(EnterpriseAiQuota::class);
    $contract = $this->contract;

    $expected = 0;
    foreach ([
        'north-free' => [$this->north, $this->free, EnterpriseAiQuota::OP_FORM_GENERATE],
        'north-lite' => [$this->north, $this->lite, EnterpriseAiQuota::OP_FORM_CHAT],
        'south-lite' => [$this->south, $this->lite, EnterpriseAiQuota::OP_STUDIO_CHAT],
        'south-pro' => [$this->south, $this->pro, EnterpriseAiQuota::OP_STUDIO_RUN],
        'south-pro-fields' => [$this->south, $this->pro, EnterpriseAiQuota::OP_FORM_FIELDS],
    ] as $key => [$workspace, $user, $operation]) {
        $entry = $ai->chargeOperation($workspace, $user, $operation, 'pool:' . $key);

        expect($entry)->not->toBeNull()
            ->and((int) $entry->units)->toBe($contract->weight($operation));
        $expected += $contract->weight($operation);
    }

    // An eight-page document in the north: the base and the three pages past it.
    $units = $ai->documentUnits($contract, 8);
    expect($units)->toBe(5 + 3);
    $ai->charge($this->north, $this->free, EnterpriseAiQuota::OP_DOCUMENT, $units, 'pool:document');
    $expected += $units;

    $counter = poolingCounter();
    $ledger = EnterpriseUsageLedgerEntry::query()->get();
    $ids = fn (string $column) => $ledger->pluck($column)->map(fn ($id) => (int) $id)->unique()->sort()->values()->all();

    expect((int) $counter->used)->toBe($expected)
        ->and($ledger)->toHaveCount(6)
        ->and($ids('enterprise_usage_counter_id'))->toBe([$counter->id])
        ->and($ids('workspace_id'))->toBe(collect([$this->north->id, $this->south->id])->sort()->values()->all())
        ->and($ids('user_id'))->toBe(collect([$this->free->id, $this->lite->id, $this->pro->id])->sort()->values()->all());

    // Every workspace's usage page shows the organisation's one pool, to
    // whoever looks: the north sees what was spent in the south, and back.
    $limit = $contract->quota(EnterpriseAiQuota::METRIC);
    foreach ([[$this->free, $this->north], [$this->lite, $this->north], [$this->lite, $this->south], [$this->pro, $this->south]] as [$viewer, $workspace]) {
        expect(poolingMeter($viewer, $workspace))
            ->toMatchArray(['used' => $expected, 'limit' => $limit, 'remaining' => $limit - $expected]);
    }
});

it('holds nobody to a monthly AI allowance of their own inside the organisation\'s workspaces', function () {
    Queue::fake();
    $acceptance = app(AiCompletionAcceptance::class);
    $allowance = (int) config('plans.tiers.free.limits.ai_generations_per_month');
    $weight = $this->contract->weight(EnterpriseAiQuota::OP_FORM_GENERATE);

    expect(PlanPolicy::tierForUser($this->free))->toBe('free')
        ->and(PlanPolicy::tierForUser($this->lite))->toBe('lite')
        ->and(PlanPolicy::tierForUser($this->pro))->toBe('pro')
        ->and(PlanPolicy::aiGenerationsAllowance($this->free))->toBe($allowance)
        ->and($allowance)->toBeGreaterThan(0);
    foreach ([[$this->free, $this->north], [$this->lite, $this->north], [$this->lite, $this->south], [$this->pro, $this->south]] as [$user, $workspace]) {
        expect(PlanPolicy::aiGenerationsAllowance($user, $workspace))->toBeNull();
    }

    // The Free colleague asks the editor for more new forms than Free gives
    // in a month, through the gate every editor AI request is accepted by.
    $times = $allowance + 2;
    for ($i = 0; $i < $times; $i++) {
        $acceptance->accept($this->free, poolingCompletion($this->free), $this->north);
    }
    // And their colleagues on Lite and Pro, in the other workspace.
    $acceptance->accept($this->lite, poolingCompletion($this->lite), $this->south);
    $acceptance->accept($this->pro, poolingCompletion($this->pro), $this->south);

    $charged = EnterpriseUsageLedgerEntry::query()
        ->where('operation', EnterpriseAiQuota::OP_FORM_GENERATE)
        ->where('status', EnterpriseUsageLedgerEntry::STATUS_CHARGED);
    expect((clone $charged)->where('user_id', $this->free->id)->where('workspace_id', $this->north->id)->count())->toBe($times)
        ->and((clone $charged)->where('workspace_id', $this->south->id)->count())->toBe(2)
        ->and((int) poolingCounter()->used)->toBe(($times + 2) * $weight)
        ->and(PlanPolicy::aiGenerationsUsed($this->free))->toBe(0)
        ->and(PlanPolicy::aiGenerationsUsed($this->lite))->toBe(0)
        ->and(PlanPolicy::aiGenerationsUsed($this->pro))->toBe(0);
    Queue::assertPushed(GenerateAiForm::class, $times + 2);

    // In a workspace of their own the Free colleague is on Free, as ever:
    // the month's allowance, then a refusal, and the pool is not touched.
    for ($i = 0; $i < $allowance; $i++) {
        $acceptance->accept($this->free, poolingCompletion($this->free), $this->personal);
    }
    $refusal = null;
    try {
        $acceptance->accept($this->free, poolingCompletion($this->free), $this->personal);
    } catch (PlanLimitException $exception) {
        $refusal = $exception;
    }

    expect($refusal?->limitCode)->toBe('ai_generations')
        ->and(PlanPolicy::aiGenerationsUsed($this->free))->toBe($allowance)
        ->and((int) poolingCounter()->used)->toBe(($times + 2) * $weight)
        ->and(EnterpriseUsageLedgerEntry::query()->where('workspace_id', $this->personal->id)->exists())->toBeFalse();
});

it('charges Studio\'s describe-in-words to the same pool over HTTP, well past Free\'s monthly allowance', function () {
    StudioFakes::llm(fn (ScriptedCompleter $call) => ['org_name_he' => 'מועצה אזורית הדוגמה']
        + array_fill_keys(array_keys(DescribeQuickTemplatePrompt::schema()['properties']), null));
    config(['services.openai.api_key' => 'sk-test']);
    StudioTemplateDescriber::switchTo(true, 'test');

    $allowance = (int) config('plans.tiers.free.limits.ai_generations_per_month');
    $weight = $this->contract->weight(EnterpriseAiQuota::OP_STUDIO_DESCRIBE);
    $describe = fn (Workspace $workspace) => $this->postJson(route('studio.templates.quick.describe', $workspace), [
        'text' => 'מועצה אזורית הדוגמה, מחלקת הרישוי',
        'fields' => [],
    ])->assertOk()->assertJsonPath('fields.org_name_he', 'מועצה אזורית הדוגמה');

    $this->actingAs($this->free);
    for ($i = 0; $i <= $allowance; $i++) {
        $describe($this->north);
    }

    $described = EnterpriseUsageLedgerEntry::query()
        ->where('operation', EnterpriseAiQuota::OP_STUDIO_DESCRIBE)
        ->where('status', EnterpriseUsageLedgerEntry::STATUS_CHARGED);
    expect((clone $described)->where('user_id', $this->free->id)->where('workspace_id', $this->north->id)->count())->toBe($allowance + 1)
        ->and((int) poolingCounter()->used)->toBe(($allowance + 1) * $weight)
        ->and(PlanPolicy::aiGenerationsUsed($this->free))->toBe(0);

    // A colleague on Pro describes one in the other workspace: the same pool grows.
    $this->actingAs($this->pro);
    $describe($this->south);

    expect((clone $described)->where('user_id', $this->pro->id)->where('workspace_id', $this->south->id)->count())->toBe(1)
        ->and((int) poolingCounter()->used)->toBe(($allowance + 2) * $weight)
        ->and(EnterpriseUsageLedgerEntry::query()->pluck('enterprise_usage_counter_id')->map(fn ($id) => (int) $id)->unique()->values()->all())->toBe([poolingCounter()->id])
        ->and(poolingMeter($this->free, $this->north)['used'])->toBe(($allowance + 2) * $weight);
});

it('breaks the pool down by colleague, workspace, operation and month, and every view adds up to it', function () {
    $ai = app(EnterpriseAiQuota::class);
    $contract = $this->contract;
    $weight = fn (string $operation) => $contract->weight($operation);
    $document = $ai->documentUnits($contract, 8);

    // March.
    $ai->chargeOperation($this->north, $this->free, EnterpriseAiQuota::OP_FORM_GENERATE, 'march:free:1');
    $ai->chargeOperation($this->north, $this->free, EnterpriseAiQuota::OP_FORM_GENERATE, 'march:free:2');
    foreach ([1, 2, 3] as $turn) {
        $ai->chargeOperation($this->north, $this->lite, EnterpriseAiQuota::OP_FORM_CHAT, 'march:lite:chat:' . $turn);
    }
    $ai->chargeOperation($this->south, $this->lite, EnterpriseAiQuota::OP_STUDIO_CHAT, 'march:lite:studio');
    $ai->charge($this->south, $this->pro, EnterpriseAiQuota::OP_DOCUMENT, $document, 'march:pro:document');
    $ai->chargeOperation($this->south, $this->pro, EnterpriseAiQuota::OP_STUDIO_RUN, 'march:pro:run');
    // A run that failed and was given back: no view counts it.
    $ai->chargeOperation($this->south, $this->pro, EnterpriseAiQuota::OP_STUDIO_RUN, 'march:pro:failed');
    expect($ai->refund('march:pro:failed', 'model_failed'))->toBe($weight(EnterpriseAiQuota::OP_STUDIO_RUN));

    // April, the same contract year.
    $this->travelTo(CarbonImmutable::parse('2026-04-20 09:00:00', 'UTC'));
    $ai->chargeOperation($this->north, $this->free, EnterpriseAiQuota::OP_FORM_CHAT_FIRST, 'april:free:chat');

    $free = 2 * $weight(EnterpriseAiQuota::OP_FORM_GENERATE) + $weight(EnterpriseAiQuota::OP_FORM_CHAT_FIRST);
    $liteNorth = 3 * $weight(EnterpriseAiQuota::OP_FORM_CHAT);
    $liteSouth = $weight(EnterpriseAiQuota::OP_STUDIO_CHAT);
    $pro = $document + $weight(EnterpriseAiQuota::OP_STUDIO_RUN);
    $used = (int) poolingCounter()->used;
    expect($used)->toBe($free + $liteNorth + $liteSouth + $pro)
        ->and($used)->toBe(22);

    $usage = app(EnterpriseUsage::class);
    $metric = EnterpriseAiQuota::METRIC;
    $label = fn (string $operation) => __('enterprise.operations.' . $operation);

    $byUser = $usage->breakdown($contract, $metric, 'user');
    expect(poolingRows($byUser))->toBe(poolingRows([
        ['key' => $this->free->id, 'label' => 'נועה חופשית', 'units' => $free, 'count' => 3],
        ['key' => $this->lite->id, 'label' => 'דני לייט', 'units' => $liteNorth + $liteSouth, 'count' => 4],
        ['key' => $this->pro->id, 'label' => 'רות פרו', 'units' => $pro, 'count' => 2],
    ]))->and(poolingSum($byUser))->toBe($used);

    $byWorkspace = $usage->breakdown($contract, $metric, 'workspace');
    expect(poolingRows($byWorkspace))->toBe(poolingRows([
        ['key' => $this->north->id, 'label' => 'מחוז צפון', 'units' => $free + $liteNorth, 'count' => 6],
        ['key' => $this->south->id, 'label' => 'מחוז דרום', 'units' => $liteSouth + $pro, 'count' => 3],
    ]))->and(poolingSum($byWorkspace))->toBe($used);

    $byOperation = $usage->breakdown($contract, $metric, 'operation');
    expect(poolingRows($byOperation))->toBe(poolingRows([
        ['key' => 'form_generate', 'label' => $label('form_generate'), 'units' => 2 * $weight('form_generate'), 'count' => 2],
        ['key' => 'form_chat_first', 'label' => $label('form_chat_first'), 'units' => $weight('form_chat_first'), 'count' => 1],
        ['key' => 'form_chat', 'label' => $label('form_chat'), 'units' => $liteNorth, 'count' => 3],
        ['key' => 'studio_chat', 'label' => $label('studio_chat'), 'units' => $liteSouth, 'count' => 1],
        ['key' => 'document', 'label' => $label('document'), 'units' => $document, 'count' => 1],
        ['key' => 'studio_run', 'label' => $label('studio_run'), 'units' => $weight('studio_run'), 'count' => 1],
    ]))->and(poolingSum($byOperation))->toBe($used);

    $byMonth = $usage->breakdown($contract, $metric, 'month');
    expect($byMonth)->toBe([
        ['key' => '2026-03', 'label' => '2026-03', 'units' => $used - $weight('form_chat_first'), 'count' => 8],
        ['key' => '2026-04', 'label' => '2026-04', 'units' => $weight('form_chat_first'), 'count' => 1],
    ])->and(poolingSum($byMonth))->toBe($used);

    // The quota's own breakdown, before labels, is the same numbers.
    $raw = app(EnterpriseQuota::class)->breakdown($contract, $metric, 'workspace');
    expect(poolingRows($raw))->toBe(array_map(
        fn (array $row) => array_diff_key($row, ['label' => true]),
        poolingRows($byWorkspace),
    ));

    // One workspace's share, as its admin sees it: only its own, adding up to its own.
    $north = $usage->breakdown($contract, $metric, 'user', [$this->north->id]);
    expect(poolingRows($north))->toBe(poolingRows([
        ['key' => $this->free->id, 'label' => 'נועה חופשית', 'units' => $free, 'count' => 3],
        ['key' => $this->lite->id, 'label' => 'דני לייט', 'units' => $liteNorth, 'count' => 3],
    ]))->and(poolingSum($north))->toBe($free + $liteNorth);

    $south = $usage->breakdown($contract, $metric, 'operation', [$this->south->id]);
    expect(poolingSum($south))->toBe($liteSouth + $pro)
        ->and(poolingSum($north) + poolingSum($south))->toBe($used);
});
