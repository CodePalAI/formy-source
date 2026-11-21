<?php

use App\Exceptions\PlanLimitException;
use App\Models\Enterprise\EnterpriseContract;
use App\Models\Enterprise\EnterpriseCustomerWorkspace;
use App\Models\Enterprise\EnterpriseUsageCounter;
use App\Models\Enterprise\EnterpriseUsageLedgerEntry;
use App\Models\Forms\AI\AiFormCompletion;
use App\Models\Studio\StudioWorkspaceAccess;
use App\Models\User;
use App\Models\UserFeatureFlag;
use App\Models\Workspace;
use App\Service\AI\AiCompletionAcceptance;
use App\Service\AI\Prompts\Studio\DescribeQuickTemplatePrompt;
use App\Service\Enterprise\EnterpriseAiQuota;
use App\Service\Enterprise\EnterpriseAlerts;
use App\Service\Enterprise\EnterpriseContractLifecycle;
use App\Service\Enterprise\EnterpriseContracts;
use App\Service\Plans\MessagingCreditReceipt;
use App\Service\Plans\PlanPolicy;
use App\Service\Studio\StudioAccess;
use App\Service\Studio\StudioTemplateDescriber;
use Carbon\CarbonInterface;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Facades\Storage;
use Tests\Helpers\DocumentFixtures;
use Tests\Helpers\ScriptedCompleter;
use Tests\Helpers\StudioFakes;
use Tests\Support\EnterpriseFixtures;

/**
 * What a contract gives the workspaces linked to it, and the people working
 * in them: the contract's tier and features, Studio without an allowlist,
 * and a Free colleague working on the organisation's forms with the plan the
 * organisation bought, while their own workspace stays exactly as it was.
 * Then the phases: grace keeps every promise, the export window leaves Studio
 * read-only and hands the workspace back to its owners' plan, and closed
 * takes it all away. A contract that is only drafted, or not started yet,
 * gives nothing.
 */
beforeEach(function () {
    Storage::fake();
    StudioFakes::configure();
    StudioFakes::engine();

    $this->customer = EnterpriseFixtures::customer(['name' => 'עיריית הדוגמה']);

    // The organisation's workspace. Its owner's own account is Free, so all
    // it has beyond Free comes from the contract.
    $this->owner = $this->createUser();
    $this->workspace = $this->createUserWorkspace($this->owner);

    // A colleague whose own account is Free too, with a workspace of their own.
    $this->member = $this->createUser();
    $this->personal = $this->createUserWorkspace($this->member);
    EnterpriseFixtures::addMember($this->workspace, $this->member);
});

afterEach(function () {
    $this->travelBack();
});

/** Put the organisation's workspace under a contract made with `$attributes`. */
function entitlementsContract(array $attributes = [], ?CarbonInterface $startsAt = null): EnterpriseContract
{
    $test = test();
    $contract = EnterpriseFixtures::activeContract($test->customer, $attributes, $startsAt);
    EnterpriseFixtures::link($test->customer, $test->workspace, $test->owner);

    return $contract;
}

/** A workspace as the signed-in user's workspace list shows it. */
function entitlementsListed(Workspace $workspace): array
{
    $listed = collect(test()->getJson(route('open.workspaces.index'))->assertOk()->json())->firstWhere('id', $workspace->id);
    expect($listed)->toBeArray();

    return $listed;
}

/** The workspace's tier, read from a fresh model: a model keeps the tier it read once. */
function entitlementsTier(Workspace $workspace): string
{
    return PlanPolicy::tierForWorkspace($workspace->fresh());
}

/** The refusal `$attempt` throws, or null. */
/** @return array<string, mixed> an editor request for a new form, as the AI controller accepts it */
function entitlementsCompletion(User $user): array
{
    return [
        'user_id' => $user->id,
        'form_prompt' => 'טופס הרשמה לחוג קיץ',
        'status' => AiFormCompletion::STATUS_PENDING,
        'type' => AiFormCompletion::TYPE_FORM,
        'ip' => '127.0.0.1',
    ];
}

function entitlementsRefusal(Closure $attempt): ?PlanLimitException
{
    try {
        $attempt();
    } catch (PlanLimitException $refusal) {
        return $refusal;
    }

    return null;
}

/** Studio's describe-in-words switched on, with the model answering `$fields`. */
function entitlementsDescriber(array $fields): void
{
    StudioFakes::llm(fn (ScriptedCompleter $call) => $fields + array_fill_keys(array_keys(DescribeQuickTemplatePrompt::schema()['properties']), null));
    config(['services.openai.api_key' => 'sk-test']);
    StudioTemplateDescriber::switchTo(true, 'test');
}

/** The refusal a write in Studio gets once the contract's term and grace are over. */
function entitlementsAfterTermRefusal(EnterpriseContract $contract): string
{
    return trans('enterprise.studio.read_only', [
        'date' => EnterpriseAlerts::lastDay($contract->exportEndsAt()),
    ]);
}

/** Nothing of the contract reaches the organisation's workspace. */
function entitlementsGrantsNothing(EnterpriseContract $contract, string $phase): void
{
    $test = test();
    $workspace = $test->workspace->fresh();
    $ai = app(EnterpriseAiQuota::class);

    expect($contract->fresh()->phase())->toBe($phase)
        ->and(PlanPolicy::contractTier($workspace))->toBeNull()
        ->and(PlanPolicy::workspaceUnderContract($workspace))->toBeFalse()
        ->and(PlanPolicy::tierForWorkspace($workspace))->toBe('free')
        ->and(PlanPolicy::tierForActor($test->member, $workspace))->toBe('free')
        ->and(PlanPolicy::aiGenerationsAllowance($test->member, $workspace))->toBe(config('plans.tiers.free.limits.ai_generations_per_month'))
        ->and(PlanPolicy::workspaceFeatures($workspace)['document_studio'])->toBeFalse()
        ->and(PlanPolicy::workspaceFeatures($workspace)['activity_log'])->toBeFalse()
        ->and($ai->governs($workspace))->toBeFalse()
        ->and($ai->chargeOperation($workspace, $test->member, EnterpriseAiQuota::OP_FORM_GENERATE, 'nothing-' . $phase))->toBeNull();

    $test->actingAs($test->member);
    $test->getJson(route('studio.access', $test->workspace))->assertOk()->assertExactJson(['enabled' => false, 'can_write' => false]);
    $test->getJson(route('studio.documents.index', $test->workspace))->assertForbidden();
    $test->getJson(route('open.workspaces.enterprise.usage', $test->workspace))->assertOk()->assertExactJson(['enterprise' => null]);

    expect(entitlementsListed($test->workspace))->not->toHaveKey('enterprise')
        ->and(EnterpriseUsageLedgerEntry::query()->count())->toBe(0);
}

describe('in the term', function () {
    it('gives a linked workspace the contract tier and its features, whatever its owner pays', function () {
        expect(PlanPolicy::tierForUser($this->owner))->toBe('free')
            ->and(entitlementsTier($this->workspace))->toBe('free');

        $contract = entitlementsContract();
        $workspace = $this->workspace->fresh();

        expect($contract->phase())->toBe(EnterpriseContract::PHASE_ACTIVE)
            ->and(PlanPolicy::contractTier($workspace))->toBe('enterprise')
            ->and(PlanPolicy::workspaceUnderContract($workspace))->toBeTrue()
            ->and(PlanPolicy::tierForWorkspace($workspace))->toBe('enterprise')
            ->and(PlanPolicy::tierForActor($this->owner, $workspace))->toBe('enterprise')
            ->and(PlanPolicy::tierForActor($this->member, $workspace))->toBe('enterprise');

        // The enterprise tier sells neither; the contract adds both.
        expect(config('plans.tiers.enterprise.features.document_studio'))->toBeFalse()
            ->and(config('plans.tiers.enterprise.features.activity_log'))->toBeFalse()
            ->and(PlanPolicy::workspaceFeatures($workspace))->toMatchArray(['document_studio' => true, 'activity_log' => true])
            ->and($workspace->hasFeature('document_studio'))->toBeTrue()
            ->and($workspace->hasFeature('activity_log'))->toBeTrue();

        $this->actingAs($this->member);
        $listed = entitlementsListed($this->workspace);
        expect($listed['plan_tier'])->toBe('enterprise')
            ->and($listed['features'])->toMatchArray(['document_studio' => true, 'activity_log' => true]);
    });

    it('gives a Free member the contract inside its workspace and leaves their own workspace on Free', function () {
        entitlementsContract();
        $workspace = $this->workspace->fresh();
        $free = config('plans.tiers.free.limits');
        $enterprise = config('plans.tiers.enterprise.limits');

        expect(PlanPolicy::tierForUser($this->member))->toBe('free')
            // In the organisation's workspace: the organisation's plan, and AI from its pool.
            ->and(PlanPolicy::aiGenerationsAllowance($this->member, $workspace))->toBeNull()
            ->and(PlanPolicy::fieldsPerFormAllowance($this->member, $workspace))->toBe($enterprise['fields_per_form'])
            ->and(PlanPolicy::aiAttachmentsAllowance($this->member, $workspace))->toBe($enterprise['ai_attachments_per_request'])
            // In their own: Free, as before.
            ->and(PlanPolicy::contractTier($this->personal))->toBeNull()
            ->and(entitlementsTier($this->personal))->toBe('free')
            ->and(PlanPolicy::tierForActor($this->member, $this->personal))->toBe('free')
            ->and(PlanPolicy::aiGenerationsAllowance($this->member, $this->personal))->toBe($free['ai_generations_per_month'])
            ->and(PlanPolicy::fieldsPerFormAllowance($this->member, $this->personal))->toBe($free['fields_per_form'])
            ->and(PlanPolicy::aiAttachmentsAllowance($this->member, $this->personal))->toBe($free['ai_attachments_per_request'])
            ->and(PlanPolicy::aiAttachmentsAllowance($this->member))->toBe($free['ai_attachments_per_request']);

        $attachments = $enterprise['ai_attachments_per_request'];
        expect($attachments)->toBeGreaterThan($free['ai_attachments_per_request'])
            ->and(entitlementsRefusal(fn () => PlanPolicy::assertAiAttachmentCount($this->member, $attachments, $workspace)))->toBeNull()
            ->and(entitlementsRefusal(fn () => PlanPolicy::assertAiAttachmentCount($this->member, $attachments, $this->personal))?->limitCode)->toBe('ai_attachments_per_request');

        // More generations than Free has in a month, through the gate every
        // editor AI request is accepted by: none taken from the member's own
        // allowance, each from the organisation's pool.
        Queue::fake();
        $acceptance = app(AiCompletionAcceptance::class);
        for ($i = 0; $i <= $free['ai_generations_per_month']; $i++) {
            $acceptance->accept($this->member, entitlementsCompletion($this->member), $workspace);
        }
        expect(PlanPolicy::aiGenerationsUsed($this->member))->toBe(0)
            ->and(EnterpriseUsageLedgerEntry::query()->where('user_id', $this->member->id)->count())->toBe($free['ai_generations_per_month'] + 1);

        // Which still caps their own workspace.
        for ($i = 0; $i < $free['ai_generations_per_month']; $i++) {
            $acceptance->accept($this->member, entitlementsCompletion($this->member), $this->personal);
        }
        expect(entitlementsRefusal(fn () => $acceptance->accept($this->member, entitlementsCompletion($this->member), $this->personal))?->limitCode)->toBe('ai_generations')
            ->and(PlanPolicy::aiGenerationsUsed($this->member))->toBe($free['ai_generations_per_month']);
    });

    it('opens Studio to every member through the contract, with no allowlist row and no flag', function () {
        entitlementsContract();
        $this->actingAs($this->member);

        $this->getJson(route('studio.access', $this->workspace))->assertOk()->assertExactJson(['enabled' => true, 'can_write' => true]);
        $this->getJson(route('studio.documents.index', $this->workspace))->assertOk();
        $this->postJson(route('studio.templates.quick', $this->workspace), ['name_he' => 'תבנית הארגון'])->assertCreated();

        expect(StudioWorkspaceAccess::query()->count())->toBe(0)
            ->and(UserFeatureFlag::query()->count())->toBe(0)
            ->and($this->member->fresh()->moderator)->toBeFalsy()
            ->and(app(StudioAccess::class)->contractGrants($this->workspace))->toBeTrue()
            ->and(entitlementsListed($this->workspace)['features']['document_studio'])->toBeTrue();

        // The member's own workspace is not the organisation's.
        $this->getJson(route('studio.access', $this->personal))->assertOk()->assertExactJson(['enabled' => false, 'can_write' => false]);
        $this->getJson(route('studio.documents.index', $this->personal))->assertForbidden();
    });

    it('opens the activity log through the contract', function () {
        $this->actingAs($this->owner);
        $this->getJson(route('open.workspaces.activity-log.index', $this->workspace))
            ->assertForbidden()
            ->assertJson(['message' => trans('messages.activity_log.not_available')]);

        entitlementsContract();

        $this->getJson(route('open.workspaces.activity-log.index', $this->workspace))->assertOk();
        expect(entitlementsListed($this->workspace)['features']['activity_log'])->toBeTrue();
    });

    it('keeps Studio and the activity log closed when the contract does not include them', function () {
        entitlementsContract(['features' => ['document_studio' => false, 'sms' => true, 'whatsapp' => true, 'activity_log' => false]]);
        $workspace = $this->workspace->fresh();

        expect(PlanPolicy::tierForWorkspace($workspace))->toBe('enterprise')
            ->and(PlanPolicy::workspaceFeatures($workspace))->toMatchArray(['document_studio' => false, 'activity_log' => false])
            ->and(app(StudioAccess::class)->contractGrants($workspace))->toBeFalse();

        $this->actingAs($this->owner);
        $this->getJson(route('studio.access', $this->workspace))->assertOk()->assertExactJson(['enabled' => false, 'can_write' => false]);
        $this->getJson(route('studio.documents.index', $this->workspace))
            ->assertForbidden()
            ->assertJson(['message' => trans('studio.not_available')]);
        $this->getJson(route('open.workspaces.activity-log.index', $this->workspace))->assertForbidden();
    });

    it('lets a read-only member look around Studio and change nothing', function () {
        entitlementsContract();
        entitlementsDescriber(['org_name_he' => 'עיריית חיפה']);
        $viewer = $this->createUser();
        EnterpriseFixtures::addMember($this->workspace, $viewer, 'readonly');
        $this->actingAs($viewer);

        $this->getJson(route('studio.access', $this->workspace))->assertOk()->assertExactJson(['enabled' => true, 'can_write' => false]);
        $this->getJson(route('studio.documents.index', $this->workspace))->assertOk();

        $readOnly = ['message' => trans('studio.read_only')];
        $this->postJson(route('studio.templates.quick', $this->workspace), ['name_he' => 'x'])->assertForbidden()->assertJson($readOnly);
        $this->postJson(route('studio.templates.quick.describe', $this->workspace), ['text' => 'עיריית חיפה', 'fields' => []])->assertForbidden()->assertJson($readOnly);
        $this->postJson(route('studio.runs.store', $this->workspace), ['instruction' => 'החליפו את הלוגו'])->assertForbidden()->assertJson($readOnly);
        $this->postJson(route('studio.exports.store', $this->workspace), ['document_ids' => []])->assertForbidden()->assertJson($readOnly);

        expect(EnterpriseUsageLedgerEntry::query()->count())->toBe(0);
    });

    it('leaves a workspace the contract does not cover exactly as it was', function () {
        entitlementsContract();
        // The same owner's other workspace, never linked.
        $unlinked = $this->createUserWorkspace($this->owner);
        $ai = app(EnterpriseAiQuota::class);

        expect(PlanPolicy::contractTier($unlinked))->toBeNull()
            ->and(PlanPolicy::workspaceUnderContract($unlinked))->toBeFalse()
            ->and(entitlementsTier($unlinked))->toBe('free')
            ->and(PlanPolicy::tierForActor($this->owner, $unlinked))->toBe('free')
            ->and(PlanPolicy::workspaceFeatures($unlinked))->toMatchArray(['document_studio' => false, 'activity_log' => false])
            ->and(PlanPolicy::aiGenerationsAllowance($this->owner, $unlinked))->toBe(config('plans.tiers.free.limits.ai_generations_per_month'))
            ->and(PlanPolicy::fieldsPerFormAllowance($this->owner, $unlinked))->toBe(config('plans.tiers.free.limits.fields_per_form'))
            ->and($ai->governs($unlinked))->toBeFalse()
            ->and($ai->chargeOperation($unlinked, $this->owner, EnterpriseAiQuota::OP_FORM_GENERATE, 'unlinked-1'))->toBeNull()
            ->and(app(StudioAccess::class)->contractGrants($unlinked))->toBeFalse();

        Queue::fakeFor(fn () => app(AiCompletionAcceptance::class)->accept($this->owner, entitlementsCompletion($this->owner), $unlinked));
        expect(PlanPolicy::aiGenerationsUsed($this->owner))->toBe(1);

        $this->actingAs($this->owner);
        $this->getJson(route('studio.access', $unlinked))->assertOk()->assertExactJson(['enabled' => false, 'can_write' => false]);
        $this->getJson(route('open.workspaces.activity-log.index', $unlinked))->assertForbidden();
        $this->getJson(route('open.workspaces.enterprise.usage', $unlinked))->assertOk()->assertExactJson(['enterprise' => null]);

        $listed = entitlementsListed($unlinked);
        expect($listed)->not->toHaveKey('enterprise')
            ->and($listed['plan_tier'])->toBe('free')
            ->and(EnterpriseUsageLedgerEntry::query()->count())->toBe(0);
    });

    it('governs nothing where pricing is off, and writes no ledger rows', function () {
        $contract = entitlementsContract();
        config(['formy.pricing_enabled' => false]);
        app(EnterpriseContracts::class)->forgetAll();
        $workspace = $this->workspace->fresh();
        $ai = app(EnterpriseAiQuota::class);

        expect(app(EnterpriseContracts::class)->enabled())->toBeFalse()
            ->and(app(EnterpriseContracts::class)->contractForWorkspace($workspace))->toBeNull()
            ->and(PlanPolicy::contractTier($workspace))->toBeNull()
            ->and(PlanPolicy::workspaceUnderContract($workspace))->toBeFalse()
            ->and($ai->governs($workspace))->toBeFalse()
            ->and($ai->chargeOperation($workspace, $this->member, EnterpriseAiQuota::OP_FORM_GENERATE, 'pricing-off-1'))->toBeNull()
            ->and($ai->charge($workspace, $this->member, EnterpriseAiQuota::OP_DOCUMENT, 9, 'pricing-off-2'))->toBeNull()
            ->and(PlanPolicy::reserveMessagingCreditWithReceipt($workspace, ['channel' => 'sms'])->status)->toBe(MessagingCreditReceipt::PRICING_DISABLED)
            ->and(app(StudioAccess::class)->contractGrants($workspace))->toBeFalse();

        $this->actingAs($this->member);
        $this->getJson(route('open.workspaces.enterprise.usage', $this->workspace))->assertOk()->assertExactJson(['enterprise' => null]);
        expect(entitlementsListed($this->workspace))->not->toHaveKey('enterprise');

        // Studio is where the allowlist puts it, and its AI is not metered.
        $this->getJson(route('studio.access', $this->workspace))->assertOk()->assertJson(['enabled' => false]);
        StudioFakes::grant($this->workspace);
        entitlementsDescriber(['org_name_he' => 'עיריית חיפה']);
        $this->postJson(route('studio.templates.quick.describe', $this->workspace), ['text' => 'עיריית חיפה', 'fields' => []])
            ->assertOk()
            ->assertJsonPath('fields.org_name_he', 'עיריית חיפה');

        expect(EnterpriseUsageLedgerEntry::query()->count())->toBe(0)
            ->and((int) EnterpriseUsageCounter::query()->where('enterprise_contract_id', $contract->id)->sum('used'))->toBe(0);
    });
});

describe('after the term', function () {
    beforeEach(function () {
        $this->contract = entitlementsContract();
        $this->actingAs($this->member);

        // A form put into the library during the term.
        $this->document = $this->post(route('studio.documents.store', $this->workspace), [
            'files' => [UploadedFile::fake()->createWithContent('בקשה.pdf', DocumentFixtures::pdf(1))],
        ], ['Accept' => 'application/json'])->assertOk()->json('accepted.0.document.id');
        expect($this->document)->toBeString();
    });

    it('keeps every promise through grace', function () {
        $this->travelTo($this->contract->ends_at->addDays(3));
        $workspace = $this->workspace->fresh();

        expect($this->contract->fresh()->phase())->toBe(EnterpriseContract::PHASE_GRACE)
            ->and(PlanPolicy::contractTier($workspace))->toBe('enterprise')
            ->and(PlanPolicy::tierForWorkspace($workspace))->toBe('enterprise')
            ->and(PlanPolicy::tierForActor($this->member, $workspace))->toBe('enterprise')
            ->and(PlanPolicy::aiGenerationsAllowance($this->member, $workspace))->toBeNull()
            ->and(PlanPolicy::workspaceFeatures($workspace))->toMatchArray(['document_studio' => true, 'activity_log' => true]);

        $this->getJson(route('studio.access', $this->workspace))->assertOk()->assertExactJson(['enabled' => true, 'can_write' => true]);
        $this->getJson(route('studio.documents.show', [$this->workspace, $this->document]))->assertOk();
        $this->postJson(route('studio.templates.quick', $this->workspace), ['name_he' => 'תבנית בחסד'])->assertCreated();

        $charge = app(EnterpriseAiQuota::class)->chargeOperation($workspace, $this->member, EnterpriseAiQuota::OP_FORM_GENERATE, 'grace-1');
        expect($charge)->not->toBeNull()
            ->and((int) $charge->units)->toBe(3)
            ->and((int) $charge->enterprise_contract_id)->toBe($this->contract->id)
            ->and(entitlementsListed($this->workspace)['enterprise']['phase'])->toBe(EnterpriseContract::PHASE_GRACE);

        $this->actingAs($this->owner);
        $this->getJson(route('open.workspaces.activity-log.index', $this->workspace))->assertOk();
    });

    it('hands the workspace back to its owners\' plan in the export window, with Studio open to read, download and export only', function () {
        $this->travelTo($this->contract->graceEndsAt()->addDay());
        $workspace = $this->workspace->fresh();
        $free = config('plans.tiers.free.limits');
        $ledger = EnterpriseUsageLedgerEntry::query()->count();

        expect($this->contract->fresh()->phase())->toBe(EnterpriseContract::PHASE_EXPORT_ONLY)
            ->and(app(EnterpriseContracts::class)->exportOnly($workspace))->toBeTrue()
            ->and(PlanPolicy::contractTier($workspace))->toBeNull()
            ->and(PlanPolicy::workspaceUnderContract($workspace))->toBeFalse()
            ->and(PlanPolicy::tierForWorkspace($workspace))->toBe('free')
            ->and(PlanPolicy::tierForActor($this->member, $workspace))->toBe('free')
            ->and(PlanPolicy::aiGenerationsAllowance($this->member, $workspace))->toBe($free['ai_generations_per_month'])
            ->and(PlanPolicy::fieldsPerFormAllowance($this->member, $workspace))->toBe($free['fields_per_form'])
            ->and(PlanPolicy::workspaceFeatures($workspace))->toMatchArray(['document_studio' => false, 'activity_log' => false]);

        // The pool is not drawn on any more: the member's own allowance is.
        $ai = app(EnterpriseAiQuota::class);
        expect($ai->governs($workspace))->toBeFalse()
            ->and($ai->chargeOperation($workspace, $this->member, EnterpriseAiQuota::OP_FORM_GENERATE, 'after-term-1'))->toBeNull();
        Queue::fakeFor(fn () => app(AiCompletionAcceptance::class)->accept($this->member, entitlementsCompletion($this->member), $workspace));
        expect(PlanPolicy::aiGenerationsUsed($this->member))->toBe(1);

        // Studio: reading...
        $this->getJson(route('studio.access', $this->workspace))->assertOk()
            ->assertExactJson(['enabled' => true, 'can_write' => false, 'read_only_reason' => 'contract_ended']);
        $this->getJson(route('studio.documents.index', $this->workspace))->assertOk();
        $this->getJson(route('studio.documents.show', [$this->workspace, $this->document]))->assertOk();
        // ...downloads and exports...
        $this->getJson(route('studio.documents.download', [$this->workspace, $this->document, 1]))->assertOk();
        $this->postJson(route('studio.exports.store', $this->workspace), ['document_ids' => [$this->document]])->assertStatus(202);
        $this->postJson(route('studio.exports.list', $this->workspace), ['document_ids' => [$this->document]])->assertCreated();
        // ...and nothing else.
        $refusal = ['message' => entitlementsAfterTermRefusal($this->contract)];
        entitlementsDescriber(['org_name_he' => 'עיריית חיפה']);
        $this->postJson(route('studio.templates.quick', $this->workspace), ['name_he' => 'x'])->assertForbidden()->assertJson($refusal);
        $this->postJson(route('studio.templates.quick.describe', $this->workspace), ['text' => 'עיריית חיפה', 'fields' => []])->assertForbidden()->assertJson($refusal);
        $this->postJson(route('studio.runs.store', $this->workspace), ['instruction' => 'החליפו את הלוגו'])->assertForbidden()->assertJson($refusal);
        $this->postJson(route('studio.chat.store', $this->workspace), ['message' => 'כמה טפסים יש?'])->assertForbidden()->assertJson($refusal);
        $this->post(route('studio.documents.store', $this->workspace), [
            'files' => [UploadedFile::fake()->createWithContent('חדש.pdf', DocumentFixtures::pdf(1))],
        ], ['Accept' => 'application/json'])->assertForbidden()->assertJson($refusal);

        expect(EnterpriseUsageLedgerEntry::query()->count())->toBe($ledger)
            ->and(entitlementsListed($this->workspace)['enterprise']['phase'])->toBe(EnterpriseContract::PHASE_EXPORT_ONLY);
    });

    it('takes Studio away once the export window closes', function () {
        $this->travelTo($this->contract->exportEndsAt()->addDay());
        $workspace = $this->workspace->fresh();

        expect($this->contract->fresh()->phase())->toBe(EnterpriseContract::PHASE_CLOSED)
            ->and(app(EnterpriseContracts::class)->contractForWorkspace($workspace))->toBeNull()
            ->and(app(StudioAccess::class)->contractGrants($workspace))->toBeFalse()
            ->and(PlanPolicy::tierForWorkspace($workspace))->toBe('free');

        $this->getJson(route('studio.access', $this->workspace))->assertOk()->assertExactJson(['enabled' => false, 'can_write' => false]);
        $this->getJson(route('studio.documents.index', $this->workspace))
            ->assertForbidden()
            ->assertJson(['message' => trans('studio.not_available')]);
        $this->getJson(route('studio.documents.download', [$this->workspace, $this->document, 1]))->assertForbidden();
        $this->postJson(route('studio.exports.store', $this->workspace), ['document_ids' => [$this->document]])->assertForbidden();
        $this->getJson(route('open.workspaces.enterprise.usage', $this->workspace))->assertOk()->assertExactJson(['enterprise' => null]);
        expect(entitlementsListed($this->workspace))->not->toHaveKey('enterprise');
    });
});

describe('before the term', function () {
    it('grants nothing on a contract that is only a draft', function () {
        $contract = app(EnterpriseContractLifecycle::class)->draft($this->customer, ['quote_number' => 'Q-DRAFT']);
        EnterpriseFixtures::link($this->customer, $this->workspace, $this->owner);

        entitlementsGrantsNothing($contract, EnterpriseContract::PHASE_DRAFT);
    });

    it('grants nothing before a signed contract starts, and everything from its first day', function () {
        $contract = entitlementsContract([], now()->addDays(7));

        entitlementsGrantsNothing($contract, EnterpriseContract::PHASE_SCHEDULED);

        $this->travelTo($contract->starts_at->addMinute());
        expect($contract->fresh()->phase())->toBe(EnterpriseContract::PHASE_ACTIVE)
            ->and(entitlementsTier($this->workspace))->toBe('enterprise')
            ->and(PlanPolicy::aiGenerationsAllowance($this->member, $this->workspace->fresh()))->toBeNull();
        $this->getJson(route('studio.access', $this->workspace))->assertOk()->assertExactJson(['enabled' => true, 'can_write' => true]);
    });
});

describe('a new workspace', function () {
    it('joins the organisation when its customer admin creates it, even on a Free account', function () {
        entitlementsContract();
        $admin = $this->createUser();
        EnterpriseFixtures::customerAdmin($this->customer, $admin);
        EnterpriseFixtures::addMember($this->workspace, $admin, 'admin');
        // Their own Free workspace too: the one workspace Free allows is taken.
        $this->createUserWorkspace($admin);
        expect(PlanPolicy::tierForUser($admin))->toBe('free')
            ->and(app(EnterpriseContracts::class)->autoLinkCustomersFor($admin))->toHaveCount(1);

        $this->actingAs($admin);
        foreach (['אגף הרווחה', 'אגף החינוך'] as $name) {
            $id = $this->postJson(route('open.workspaces.create'), ['name' => $name, 'emoji' => ''])->assertOk()->json('workspace_id');

            $link = EnterpriseCustomerWorkspace::query()->where('workspace_id', $id)->whereNull('unlinked_at')->sole();
            $created = Workspace::query()->findOrFail($id);
            expect((int) $link->enterprise_customer_id)->toBe($this->customer->id)
                ->and($link->source)->toBe(EnterpriseCustomerWorkspace::SOURCE_AUTO)
                ->and((int) $link->linked_by_id)->toBe($admin->id)
                ->and(PlanPolicy::contractTier($created))->toBe('enterprise')
                ->and(PlanPolicy::tierForWorkspace($created))->toBe('enterprise');

            $listed = entitlementsListed($created);
            expect($listed['plan_tier'])->toBe('enterprise')
                ->and($listed['enterprise']['customer_name'])->toBe($this->customer->name)
                ->and($listed['enterprise']['is_customer_admin'])->toBeTrue();
        }
    });

    it('stays its creator\'s own when anyone else creates it', function () {
        entitlementsContract();
        // A colleague on Pro, who may create as many workspaces as they like.
        $colleague = $this->createUserOnTier('pro');
        EnterpriseFixtures::addMember($this->workspace, $colleague);
        expect(PlanPolicy::tierForUser($colleague))->toBe('pro');
        $this->actingAs($colleague);

        $id = $this->postJson(route('open.workspaces.create'), ['name' => 'הצד שלי', 'emoji' => ''])->assertOk()->json('workspace_id');

        expect(EnterpriseCustomerWorkspace::query()->where('workspace_id', $id)->exists())->toBeFalse()
            ->and(PlanPolicy::contractTier(Workspace::query()->findOrFail($id)))->toBeNull()
            ->and(entitlementsListed(Workspace::query()->findOrFail($id)))->not->toHaveKey('enterprise');

        // A Free member who already has their own workspace is held to Free, as before.
        $this->actingAs($this->member);
        $this->postJson(route('open.workspaces.create'), ['name' => 'עוד אחד', 'emoji' => ''])
            ->assertStatus(403)
            ->assertJsonPath('code', 'workspaces');
    });

    it('stays its creator\'s own when the contract keeps new workspaces out', function () {
        entitlementsContract(['auto_link_new_workspaces' => false]);
        $admin = $this->createUser();
        EnterpriseFixtures::customerAdmin($this->customer, $admin);
        EnterpriseFixtures::addMember($this->workspace, $admin, 'admin');
        expect(app(EnterpriseContracts::class)->autoLinkCustomersFor($admin))->toBe([]);

        $this->actingAs($admin);
        $id = $this->postJson(route('open.workspaces.create'), ['name' => 'פרטי', 'emoji' => ''])->assertOk()->json('workspace_id');

        expect(EnterpriseCustomerWorkspace::query()->where('workspace_id', $id)->exists())->toBeFalse();
    });

    it('lets a Free member of an organisation\'s workspace still create the one workspace Free allows', function () {
        entitlementsContract();
        $colleague = $this->createUser();
        EnterpriseFixtures::addMember($this->workspace, $colleague);
        $this->actingAs($colleague);

        $this->postJson(route('open.workspaces.create'), ['name' => 'שלי', 'emoji' => ''])->assertOk();
        // A second one is past Free's limit, as for anyone on Free.
        $this->postJson(route('open.workspaces.create'), ['name' => 'עוד אחד', 'emoji' => ''])
            ->assertStatus(403)
            ->assertJsonPath('code', 'workspaces');
    });
});

it('describes the contract on the workspaces it covers, and only on them', function () {
    $contract = entitlementsContract();
    $admin = $this->createUser();
    EnterpriseFixtures::customerAdmin($this->customer, $admin);
    EnterpriseFixtures::addMember($this->workspace, $admin);

    $expected = fn (bool $isCustomerAdmin) => [
        'customer_name' => $this->customer->name,
        'phase' => EnterpriseContract::PHASE_ACTIVE,
        'ends_at' => $contract->fresh()->ends_at->toIso8601String(),
        'is_customer_admin' => $isCustomerAdmin,
        // The log driver reaches no phone.
        'channels' => ['sms' => false, 'whatsapp' => false],
    ];

    $this->actingAs($this->member);
    expect(entitlementsListed($this->workspace)['enterprise'])->toBe($expected(false))
        ->and(entitlementsListed($this->personal))->not->toHaveKey('enterprise');

    $this->actingAs($admin);
    expect(entitlementsListed($this->workspace)['enterprise'])->toBe($expected(true));
});

it('forgets every workspace\'s cached contract, in the shared cache too, on forgetAll', function () {
    $contract = entitlementsContract();
    expect(app(EnterpriseContracts::class)->contractForWorkspace($this->workspace)?->id)->toBe($contract->id);

    // Changed behind the service's back, as a console fix would.
    DB::table('enterprise_contracts')->where('id', $contract->id)->update(['status' => EnterpriseContract::STATUS_CANCELLED]);
    expect(app()->build(EnterpriseContracts::class)->contractForWorkspace($this->workspace)?->id)->toBe($contract->id);

    app(EnterpriseContracts::class)->forgetAll();

    expect(app()->build(EnterpriseContracts::class)->contractForWorkspace($this->workspace))->toBeNull();
});
