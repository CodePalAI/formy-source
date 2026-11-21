<?php

namespace Tests\Feature\Admin\Backoffice;

use App\Models\Forms\AI\AiFormCompletion;
use App\Models\Forms\Form;
use App\Models\User;
use App\Service\AI\AiProvenance;
use Illuminate\Support\Facades\Config;
use Illuminate\Support\Str;

/**
 * `ai_form_completions.form_id` only exists from 2026-08-29, is claimed by the
 * browser tab that happened to still be open at save time, and is dropped
 * entirely when a form is duplicated. An empty AI panel therefore never meant
 * "built by hand" — it meant "no link was recorded", which is a different
 * claim. These cover the machinery that tells those two apart.
 */
function provenanceAdmin(): User
{
    Config::set('opnform.admin_emails', ['provenance-admin@example.com']);
    Config::set('opnform.moderator_emails', ['provenance-admin@example.com']);

    return User::factory()->create(['email' => 'provenance-admin@example.com', 'name' => 'Provenance Admin']);
}

/** A block shaped the way `FormBlueprintSanitizer` emits one. */
function aiBlock(string $id, string $name = 'שדה'): array
{
    return ['id' => $id, 'name' => $name, 'type' => 'text', 'required' => false];
}

it('proves an unlinked completion belongs to a form when the form still carries its blocks', function () {
    $owner = User::factory()->create();
    $workspace = $this->createUserWorkspace($owner);

    $blockId = (string) Str::uuid();
    $form = $this->createForm($owner, $workspace, [
        'properties' => [aiBlock($blockId, 'טלפון')],
    ]);

    $completion = AiFormCompletion::create([
        'user_id' => $owner->id,
        'form_prompt' => 'צרו טופס יצירת קשר',
        'status' => AiFormCompletion::STATUS_COMPLETED,
        'type' => AiFormCompletion::TYPE_FORM,
        'result' => json_encode(['properties' => [aiBlock($blockId, 'טלפון')]]),
        'ip' => '127.0.0.1',
    ]);

    $graded = AiProvenance::gradeUnlinked($completion, AiProvenance::blockIdsOfForm($form));

    expect($graded['grade'])->toBe(AiProvenance::GRADE_MATCHED)
        ->and($graded['shared_block_ids'])->toBe(1);
});

it('will not upgrade a time-proximate completion that shares no block with the form', function () {
    $owner = User::factory()->create();
    $workspace = $this->createUserWorkspace($owner);
    $form = $this->createForm($owner, $workspace, [
        'properties' => [aiBlock((string) Str::uuid())],
    ]);

    $completion = AiFormCompletion::create([
        'user_id' => $owner->id,
        'form_prompt' => 'טופס אחר לגמרי',
        'status' => AiFormCompletion::STATUS_COMPLETED,
        'type' => AiFormCompletion::TYPE_FORM,
        'result' => json_encode(['properties' => [aiBlock((string) Str::uuid())]]),
        'ip' => '127.0.0.1',
    ]);

    $graded = AiProvenance::gradeUnlinked($completion, AiProvenance::blockIdsOfForm($form));

    expect($graded['grade'])->toBe(AiProvenance::GRADE_POSSIBLE)
        ->and($graded['shared_block_ids'])->toBe(0);
});

/**
 * A prompt is the author's own words. Sweeping in a stranger's completion to
 * raise the match rate would publish one customer's sentences on another
 * customer's support page.
 */
it('never treats an unrelated account\'s completion as a lead for this form', function () {
    $owner = User::factory()->create();
    $stranger = User::factory()->create();
    $workspace = $this->createUserWorkspace($owner);
    $form = $this->createForm($owner, $workspace);

    AiFormCompletion::create([
        'user_id' => $stranger->id,
        'form_prompt' => 'הנחיה של חשבון אחר',
        'status' => AiFormCompletion::STATUS_COMPLETED,
        'type' => AiFormCompletion::TYPE_FORM,
        'ip' => '127.0.0.1',
    ]);

    expect(AiProvenance::unlinkedNear($form))->toHaveCount(0);
});

it('ignores identifiers that are not block uuids so option ids cannot fake a match', function () {
    $owner = User::factory()->create();
    $workspace = $this->createUserWorkspace($owner);
    $form = $this->createForm($owner, $workspace, [
        'properties' => [['id' => '7', 'name' => 'ישן', 'type' => 'text']],
    ]);

    $completion = AiFormCompletion::create([
        'user_id' => $owner->id,
        'form_prompt' => 'הנחיה',
        'status' => AiFormCompletion::STATUS_COMPLETED,
        'type' => AiFormCompletion::TYPE_FORM,
        'result' => json_encode(['properties' => [['id' => '7', 'name' => 'ישן', 'type' => 'text']]]),
        'ip' => '127.0.0.1',
    ]);

    expect(AiProvenance::blockIdsOfForm($form))->toBe([])
        ->and(AiProvenance::gradeUnlinked($completion, AiProvenance::blockIdsOfForm($form))['grade'])
        ->toBe(AiProvenance::GRADE_POSSIBLE);
});

it('reads a failed generation\'s context, which is the only trace it leaves', function () {
    $owner = User::factory()->create();
    $workspace = $this->createUserWorkspace($owner);

    $blockId = (string) Str::uuid();
    $form = $this->createForm($owner, $workspace, ['properties' => [aiBlock($blockId)]]);

    $completion = AiFormCompletion::create([
        'user_id' => $owner->id,
        'form_prompt' => 'הוסיפו שדה',
        'status' => AiFormCompletion::STATUS_FAILED,
        'type' => AiFormCompletion::TYPE_FIELDS,
        'context' => ['form' => ['properties' => [aiBlock($blockId)]]],
        'ip' => '127.0.0.1',
    ]);

    // Proof that the request was aimed here, which is all `context` can show.
    expect(AiProvenance::gradeUnlinked($completion, AiProvenance::blockIdsOfForm($form))['grade'])
        ->toBe(AiProvenance::GRADE_TARGETED);
});

it('grades the admin payload and says so in one word an operator can act on', function () {
    $admin = provenanceAdmin();
    $owner = User::factory()->create();
    $workspace = $this->createUserWorkspace($owner);

    $blockId = (string) Str::uuid();
    $form = $this->createForm($owner, $workspace, ['properties' => [aiBlock($blockId)]]);

    AiFormCompletion::create([
        'user_id' => $owner->id,
        'form_prompt' => 'צרו טופס הזמנת רכש',
        'status' => AiFormCompletion::STATUS_COMPLETED,
        'type' => AiFormCompletion::TYPE_FORM,
        'result' => json_encode(['properties' => [aiBlock($blockId)]]),
        'ip' => '127.0.0.1',
    ]);

    $ai = $this->actingAs($admin)
        ->getJson('/admin/forms/' . $form->slug)
        ->assertSuccessful()
        ->json('admin.ai');

    expect($ai['verdict'])->toBe('confirmed')
        ->and($ai['counts'])->toBe(['linked' => 0, 'matched' => 1, 'targeted' => 0, 'possible' => 0])
        ->and($ai['items'][0]['grade'])->toBe(AiProvenance::GRADE_MATCHED)
        ->and($ai['items'][0]['shared_block_ids'])->toBe(1)
        // A matched row is history, so the count above it must include it.
        ->and($ai['total'])->toBe(1)
        ->and($ai['candidates'])->toBe([]);
});

it('reports an unprovable origin as unproven rather than rounding it to yes or no', function () {
    $admin = provenanceAdmin();
    $owner = User::factory()->create();
    $workspace = $this->createUserWorkspace($owner);
    $form = $this->createForm($owner, $workspace, [
        'properties' => [aiBlock((string) Str::uuid())],
    ]);

    AiFormCompletion::create([
        'user_id' => $owner->id,
        'form_prompt' => 'הנחיה ללא שדה משותף',
        'status' => AiFormCompletion::STATUS_COMPLETED,
        'type' => AiFormCompletion::TYPE_FORM,
        'result' => json_encode(['properties' => [aiBlock((string) Str::uuid())]]),
        'ip' => '127.0.0.1',
    ]);

    $ai = $this->actingAs($admin)
        ->getJson('/admin/forms/' . $form->slug)
        ->assertSuccessful()
        ->json('admin.ai');

    expect($ai['verdict'])->toBe('unproven')
        ->and($ai['items'])->toBe([])
        ->and($ai['candidates'])->toHaveCount(1)
        ->and($ai['candidates'][0]['grade'])->toBe(AiProvenance::GRADE_POSSIBLE)
        // A lead is never a record, so it must not be written to the link.
        ->and(AiFormCompletion::whereNotNull('form_id')->count())->toBe(0);
});

it('says nothing rather than guessing when there is no AI activity at all', function () {
    $admin = provenanceAdmin();
    $owner = User::factory()->create();
    $workspace = $this->createUserWorkspace($owner);
    $form = $this->createForm($owner, $workspace);

    $ai = $this->actingAs($admin)
        ->getJson('/admin/forms/' . $form->slug)
        ->assertSuccessful()
        ->json('admin.ai');

    expect($ai['verdict'])->toBe('none')
        ->and($ai['counts'])->toBe(['linked' => 0, 'matched' => 0, 'targeted' => 0, 'possible' => 0]);
});

/**
 * `replicate()` copies columns, so a copy of a copy would otherwise inherit its
 * source's parent and point one generation too far up the chain.
 */
it('records which form a backoffice clone was taken from', function () {
    $admin = provenanceAdmin();
    $owner = User::factory()->create();
    $adminWorkspace = $this->createUserWorkspace($admin);
    $form = $this->createForm($owner, $this->createUserWorkspace($owner));

    $this->actingAs($admin)
        ->postJson('/admin/forms/' . $form->slug . '/clone', [
            'workspace_id' => $adminWorkspace->id,
            'expected_revision' => $form->definition_revision,
        ])
        ->assertSuccessful();

    $copy = Form::where('copied_from_form_id', $form->id)->first();

    expect($copy)->not->toBeNull()
        ->and($copy->copiedFrom->id)->toBe($form->id);

    $lineage = $this->actingAs($admin)
        ->getJson('/admin/forms/' . $form->slug)
        ->assertSuccessful()
        ->json('admin.lineage');

    expect($lineage['copies_total'])->toBe(1)
        ->and($lineage['copies'][0]['slug'])->toBe($copy->slug);
});

it('records the source when a customer duplicates their own form', function () {
    $owner = User::factory()->create();
    $workspace = $this->createUserWorkspace($owner);
    $form = $this->createForm($owner, $workspace);

    $this->actingAs($owner)
        ->postJson('/open/forms/' . $form->id . '/duplicate', [
            'expected_revision' => $form->definition_revision,
        ])
        ->assertSuccessful();

    $copy = Form::where('copied_from_form_id', $form->id)->first();

    expect($copy)->not->toBeNull()
        ->and($copy->id)->not->toBe($form->id);
});

/**
 * The link column shipped on 2026-08-29 with nothing to fill it, so every form
 * built with AI before that date reports no history. The backfill rebuilds the
 * link from block ids, and only from block ids.
 */
it('backfills the link for completions whose blocks are still in the form', function () {
    $owner = User::factory()->create();
    $workspace = $this->createUserWorkspace($owner);

    $blockId = (string) Str::uuid();
    $form = $this->createForm($owner, $workspace, ['properties' => [aiBlock($blockId)]]);

    $proven = AiFormCompletion::create([
        'user_id' => $owner->id,
        'form_prompt' => 'צרו טופס',
        'status' => AiFormCompletion::STATUS_COMPLETED,
        'type' => AiFormCompletion::TYPE_FORM,
        'result' => json_encode(['properties' => [aiBlock($blockId)]]),
        'ip' => '127.0.0.1',
    ]);

    $unprovable = AiFormCompletion::create([
        'user_id' => $owner->id,
        'form_prompt' => 'הנחיה ללא תוצר משותף',
        'status' => AiFormCompletion::STATUS_COMPLETED,
        'type' => AiFormCompletion::TYPE_FORM,
        'result' => json_encode(['properties' => [aiBlock((string) Str::uuid())]]),
        'ip' => '127.0.0.1',
    ]);

    require_once database_path('migrations/2026_09_14_000000_backfill_ai_completion_form_links.php');
    (require database_path('migrations/2026_09_14_000000_backfill_ai_completion_form_links.php'))->up();

    expect($proven->fresh()->form_id)->toBe($form->id)
        // A guess written into the column would be indistinguishable from a
        // link that was genuinely recorded at the time.
        ->and($unprovable->fresh()->form_id)->toBeNull();
});


it('leaves an already-linked completion alone so a re-run cannot move it', function () {
    $owner = User::factory()->create();
    $workspace = $this->createUserWorkspace($owner);

    $blockId = (string) Str::uuid();
    $decoy = $this->createForm($owner, $workspace, ['properties' => [aiBlock($blockId)]]);
    $decoy->forceFill(['created_at' => now()->subDays(5)])->save();
    $claimed = $this->createForm($owner, $workspace, ['properties' => [aiBlock($blockId)]]);

    $completion = AiFormCompletion::create([
        'form_id' => $claimed->id,
        'user_id' => $owner->id,
        'form_prompt' => 'צרו טופס',
        'status' => AiFormCompletion::STATUS_COMPLETED,
        'type' => AiFormCompletion::TYPE_FORM,
        'result' => json_encode(['properties' => [aiBlock($blockId)]]),
        'ip' => '127.0.0.1',
    ]);

    (require database_path('migrations/2026_09_14_000000_backfill_ai_completion_form_links.php'))->up();

    expect($completion->fresh()->form_id)->toBe($claimed->id);
});

/**
 * The case this whole panel exists for: a form built by hand long ago and
 * extended with AI much later. The form carries the generated blocks just as
 * plainly as if they were made at creation, so proof must not expire.
 */
it('still proves authorship when the AI ran long after the form was created', function () {
    $owner = User::factory()->create();
    $workspace = $this->createUserWorkspace($owner);

    $blockId = (string) Str::uuid();
    $form = $this->createForm($owner, $workspace, ['properties' => [aiBlock($blockId)]]);
    $form->forceFill(['created_at' => now()->subMonths(8), 'updated_at' => now()->subMonths(8)])->save();

    $completion = AiFormCompletion::create([
        'user_id' => $owner->id,
        'form_prompt' => 'הוסיפו שדה קובץ לצירוף בריף.',
        'status' => AiFormCompletion::STATUS_COMPLETED,
        'type' => AiFormCompletion::TYPE_FIELDS,
        'result' => json_encode(['properties' => [aiBlock($blockId)]]),
        'ip' => '127.0.0.1',
    ]);
    $completion->forceFill(['created_at' => now(), 'updated_at' => now()])->save();

    $ai = $this->actingAs(provenanceAdmin())
        ->getJson('/admin/forms/' . $form->slug)
        ->assertSuccessful()
        ->json('admin.ai');

    expect($ai['verdict'])->toBe('confirmed')
        ->and($ai['counts']['matched'])->toBe(1)
        ->and(collect($ai['items'])->pluck('id'))->toContain($completion->id);
});

/**
 * The other half of the same rule: dropping the time bound must not turn every
 * unrelated request by the same person into a lead for this form.
 */
it('does not turn a distant unrelated request into a lead', function () {
    $owner = User::factory()->create();
    $workspace = $this->createUserWorkspace($owner);

    $form = $this->createForm($owner, $workspace, ['properties' => [aiBlock((string) Str::uuid())]]);
    $form->forceFill(['created_at' => now()->subMonths(8), 'updated_at' => now()->subMonths(8)])->save();

    $unrelated = AiFormCompletion::create([
        'user_id' => $owner->id,
        'form_prompt' => 'טופס רישום לכנס.',
        'status' => AiFormCompletion::STATUS_COMPLETED,
        'type' => AiFormCompletion::TYPE_FORM,
        'result' => json_encode(['properties' => [aiBlock((string) Str::uuid())]]),
        'ip' => '127.0.0.1',
    ]);
    $unrelated->forceFill(['created_at' => now(), 'updated_at' => now()])->save();

    $ai = $this->actingAs(provenanceAdmin())
        ->getJson('/admin/forms/' . $form->slug)
        ->assertSuccessful()
        ->json('admin.ai');

    expect($ai['verdict'])->toBe('none')
        ->and($ai['counts']['possible'])->toBe(0)
        ->and($ai['candidates'])->toBeEmpty();
});

/**
 * `context` is the form as it stood when the request was sent, so its ids
 * belong to whoever built those fields. A request that was shown the form and
 * produced nothing must not be able to claim it.
 */
it('does not let a request claim authorship of fields it was only shown', function () {
    $owner = User::factory()->create();
    $workspace = $this->createUserWorkspace($owner);

    $blockId = (string) Str::uuid();
    $form = $this->createForm($owner, $workspace, ['properties' => [aiBlock($blockId)]]);

    // A chat turn that looked at the form and changed nothing.
    AiFormCompletion::create([
        'user_id' => $owner->id,
        'form_prompt' => 'מה דעתך על הטופס?',
        'status' => AiFormCompletion::STATUS_COMPLETED,
        'type' => AiFormCompletion::TYPE_FIELDS,
        'context' => ['form' => ['properties' => [aiBlock($blockId)]]],
        'result' => json_encode(['properties' => []]),
        'ip' => '127.0.0.1',
    ]);

    $ai = $this->actingAs(provenanceAdmin())
        ->getJson('/admin/forms/' . $form->slug)
        ->assertSuccessful()
        ->json('admin.ai');

    expect($ai['counts']['matched'])->toBe(0)
        ->and($ai['counts']['targeted'])->toBe(1)
        // It ran against this form, but it did not build it.
        ->and($ai['verdict'])->toBe('assisted');
});

/**
 * A recorded link says a request was made, not that it produced anything. A
 * failed generation leaves a perfectly valid link behind.
 */
it('does not report a form as AI-built on the strength of a failed generation', function () {
    $owner = User::factory()->create();
    $workspace = $this->createUserWorkspace($owner);

    $form = $this->createForm($owner, $workspace, ['properties' => [aiBlock((string) Str::uuid())]]);

    AiFormCompletion::create([
        'form_id' => $form->id,
        'user_id' => $owner->id,
        'form_prompt' => 'בנו לי טופס',
        'status' => AiFormCompletion::STATUS_FAILED,
        'type' => AiFormCompletion::TYPE_FORM,
        'result' => json_encode(['error' => 'timeout']),
        'error' => 'Generation timed out',
        'ip' => '127.0.0.1',
    ]);

    $ai = $this->actingAs(provenanceAdmin())
        ->getJson('/admin/forms/' . $form->slug)
        ->assertSuccessful()
        ->json('admin.ai');

    expect($ai['counts']['linked'])->toBe(1)
        ->and($ai['verdict'])->toBe('assisted');
});

/**
 * A completion that produced blocks, none of which this form has, belongs to a
 * different form. Listing it as a lead here would put a colleague's unrelated
 * prompt on this record.
 */
it('keeps a colleague\'s unrelated prompt off this form\'s record', function () {
    $owner = User::factory()->create();
    $colleague = User::factory()->create();
    $workspace = $this->createUserWorkspace($owner);
    $workspace->users()->syncWithoutDetaching([$colleague->id => ['role' => 'admin']]);

    $form = $this->createForm($owner, $workspace, ['properties' => [aiBlock((string) Str::uuid())]]);

    // Same workspace, same moment, but demonstrably about another form.
    AiFormCompletion::create([
        'user_id' => $colleague->id,
        'form_prompt' => 'סודות מסחריים של לקוח אחר',
        'status' => AiFormCompletion::STATUS_COMPLETED,
        'type' => AiFormCompletion::TYPE_FORM,
        'result' => json_encode(['properties' => [aiBlock((string) Str::uuid())]]),
        'ip' => '127.0.0.1',
    ]);

    $ai = $this->actingAs(provenanceAdmin())
        ->getJson('/admin/forms/' . $form->slug)
        ->assertSuccessful()
        ->json('admin.ai');

    expect($ai['candidates'])->toBeEmpty()
        ->and($ai['verdict'])->toBe('none');
});

/**
 * The backfill must not pick a winner when a completion's blocks live in a form
 * and its duplicates: there is no fact in the data saying which one was open.
 */
it('writes no link when the produced blocks appear in more than one form', function () {
    $owner = User::factory()->create();
    $workspace = $this->createUserWorkspace($owner);

    $blockId = (string) Str::uuid();
    $original = $this->createForm($owner, $workspace, ['properties' => [aiBlock($blockId)]]);
    $original->forceFill(['created_at' => now()->subDays(3)])->save();
    $copy = $this->createForm($owner, $workspace, ['properties' => [aiBlock($blockId)]]);
    $copy->forceFill(['created_at' => now()->subDay()])->save();

    $completion = AiFormCompletion::create([
        'user_id' => $owner->id,
        'form_prompt' => 'צרו טופס',
        'status' => AiFormCompletion::STATUS_COMPLETED,
        'type' => AiFormCompletion::TYPE_FORM,
        'result' => json_encode(['properties' => [aiBlock($blockId)]]),
        'ip' => '127.0.0.1',
    ]);

    (require database_path('migrations/2026_09_14_000000_backfill_ai_completion_form_links.php'))->up();

    expect($completion->fresh()->form_id)->toBeNull();

    // Both forms still tell the truth about it at read time.
    $admin = provenanceAdmin();
    foreach ([$original, $copy] as $form) {
        $ai = $this->actingAs($admin)
            ->getJson('/admin/forms/' . $form->slug)
            ->assertSuccessful()
            ->json('admin.ai');

        expect($ai['counts']['matched'])->toBe(1)
            ->and($ai['verdict'])->toBe('confirmed');
    }
});

/**
 * The shared-id search is capped, and a cap applied to the wrong set would
 * quietly restore the age limit this build removed.
 */
it('finds an old proving request behind a wall of newer unrelated ones', function () {
    $owner = User::factory()->create();
    $workspace = $this->createUserWorkspace($owner);

    $blockId = (string) Str::uuid();
    $form = $this->createForm($owner, $workspace, ['properties' => [aiBlock($blockId)]]);
    $form->forceFill(['created_at' => now()->subYear(), 'updated_at' => now()->subYear()])->save();

    $proof = AiFormCompletion::create([
        'user_id' => $owner->id,
        'form_prompt' => 'ההנחיה המקורית',
        'status' => AiFormCompletion::STATUS_COMPLETED,
        'type' => AiFormCompletion::TYPE_FORM,
        'result' => json_encode(['properties' => [aiBlock($blockId)]]),
        'ip' => '127.0.0.1',
    ]);
    $proof->forceFill(['created_at' => now()->subYear(), 'updated_at' => now()->subYear()])->save();

    $rows = [];
    for ($i = 0; $i < 260; $i++) {
        $rows[] = [
            'user_id' => $owner->id,
            'form_prompt' => 'בקשה אחרת מספר ' . $i,
            'status' => AiFormCompletion::STATUS_COMPLETED,
            'type' => AiFormCompletion::TYPE_FORM,
            'result' => json_encode(['properties' => [aiBlock((string) Str::uuid())]]),
            'ip' => '127.0.0.1',
            'created_at' => now()->subDays(2),
            'updated_at' => now()->subDays(2),
        ];
    }
    AiFormCompletion::insert($rows);

    $ai = $this->actingAs(provenanceAdmin())
        ->getJson('/admin/forms/' . $form->slug)
        ->assertSuccessful()
        ->json('admin.ai');

    expect($ai['verdict'])->toBe('confirmed')
        ->and(collect($ai['items'])->pluck('id'))->toContain($proof->id);
});
