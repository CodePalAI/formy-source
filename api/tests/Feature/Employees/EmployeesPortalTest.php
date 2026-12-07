<?php

use App\Models\Employees\EmployeeCase;
use App\Models\Employees\EmployeeCaseItem;
use App\Models\Employees\EmployeeEvent;
use App\Models\Employees\EmployeePortalLink;
use App\Service\Employees\EmployeeStorage;
use Illuminate\Support\Facades\Storage;
use Tests\Feature\Employees\EmployeesFixtures as F;

/*
 * The hire's portal. The token is the only credential, so it reaches exactly
 * its own file (or the one item of a fix link); everything else is the same
 * bare 404. Each kind of item is handed in with what it needs.
 */

beforeEach(function () {
    config(['employees.portal.misses_per_minute' => 1000]);
    Storage::fake(app(EmployeeStorage::class)->diskName());

    [$this->owner, $this->workspace] = F::workspace($this, false);
    $this->case = F::sent(F::case($this->workspace, $this->owner, ['full_name' => 'שירה בן דוד', 'id_number' => '123456782']));
    $this->token = F::token($this->case);
});

function employeesPortal(string $token, string $route = 'show', array $params = []): string
{
    return route('employee-portal.' . $route, ['token' => $token] + $params);
}

function employeesSubmitUrl(string $token, EmployeeCaseItem $item): string
{
    return employeesPortal($token, 'items.submit', ['item' => $item->id]);
}

it('shows the hire their own file and nothing that identifies them beyond it', function () {
    $response = $this->getJson(employeesPortal($this->token))
        ->assertOk()
        ->assertJsonPath('hire.first_name', 'שירה')
        ->assertJsonPath('hire.id_last4', '6782')
        ->assertJsonPath('scope', 'case')
        ->assertJsonPath('scoped_item_id', null)
        ->assertJsonPath('progress.total', 9)
        ->assertJsonPath('items.0.station.key', 'contract')
        ->assertJsonPath('completed', false);

    expect(json_encode($response->json()))->not->toContain('123456782')
        ->not->toContain('+972525551234');
});

it('marks the file opened once', function () {
    $this->getJson(employeesPortal($this->token))->assertOk();
    $opened = $this->case->refresh()->first_opened_at;
    expect($opened)->not->toBeNull()
        ->and($this->case->status)->toBe(EmployeeCase::STATUS_IN_PROGRESS);

    $this->travel(5)->minutes();
    $this->getJson(employeesPortal($this->token))->assertOk();

    expect($this->case->refresh()->first_opened_at->equalTo($opened))->toBeTrue()
        ->and(EmployeeEvent::query()->where('case_id', $this->case->id)->where('action', 'portal.opened')->count())->toBe(1)
        ->and(EmployeePortalLink::query()->where('case_id', $this->case->id)->sole()->use_count)->toBe(2);
});

it('keeps a token to its own file', function () {
    $other = F::sent(F::case($this->workspace, $this->owner, ['id_number' => F::validId(2200000)]));
    $foreignItem = F::item($other, 'confidentiality');
    $body = ['answers' => ['agree' => true], 'signature' => F::signature()];

    $this->postJson(employeesSubmitUrl($this->token, $foreignItem), $body)->assertNotFound()->assertExactJson(['message' => 'not_found']);
    $this->postJson(employeesPortal($this->token, 'items.draft', ['item' => $foreignItem->id]), ['draft' => ['a' => 1]])->assertNotFound();
    expect($foreignItem->refresh()->state)->toBe('missing');
});

it('keeps a fix link to its one item', function () {
    $police = F::item($this->case, 'police');
    $relatives = F::item($this->case, 'relatives');
    $fix = F::token($this->case, $police);

    $show = $this->getJson(employeesPortal($fix))->assertOk()
        ->assertJsonPath('scope', 'item')
        ->assertJsonPath('scoped_item_id', $police->id);
    expect($show->json('items'))->toHaveCount(1);

    $this->postJson(employeesSubmitUrl($fix, $relatives), ['answers' => ['has_relatives' => 'לא', 'declare' => true], 'signature' => F::signature()])
        ->assertForbidden();
    $this->postJson(employeesPortal($fix, 'items.draft', ['item' => $relatives->id]), ['draft' => []])->assertForbidden();
    $this->getJson(employeesPortal($fix, 'contract'))->assertForbidden();
    expect($relatives->refresh()->state)->toBe('missing');

    // The fix link sits beside the case link; it does not replace it.
    $this->getJson(employeesPortal($this->token))->assertOk();
});

it('stops working once the link expires or is revoked', function () {
    $this->getJson(employeesPortal($this->token))->assertOk();

    $this->travel(31)->days();
    $this->getJson(employeesPortal($this->token))->assertNotFound();
    $this->travelBack();

    $fresh = F::token($this->case);
    expect(EmployeePortalLink::query()->where('case_id', $this->case->id)->whereNull('revoked_at')->count())->toBe(1);
    $this->getJson(employeesPortal($this->token))->assertNotFound();

    EmployeePortalLink::query()->where('case_id', $this->case->id)->update(['revoked_at' => now()]);
    $this->getJson(employeesPortal($fresh))->assertNotFound()->assertExactJson(['message' => 'not_found']);
});

it('budgets the misses per address', function () {
    config(['employees.portal.misses_per_minute' => 3]);
    foreach (range(1, 3) as $i) {
        $this->getJson(employeesPortal(str_repeat((string) $i, 48)))->assertNotFound();
    }

    $this->getJson(employeesPortal(str_repeat('9', 48)))->assertStatus(429);
});

it('saves a draft, within its size', function () {
    $item = F::item($this->case, 'relatives');
    $url = employeesPortal($this->token, 'items.draft', ['item' => $item->id]);

    $this->postJson($url, ['draft' => ['has_relatives' => 'כן']])->assertOk()->assertJsonStructure(['saved_at']);
    expect($item->refresh()->draft)->toBe(['has_relatives' => 'כן']);

    $this->postJson($url, ['draft' => ['blob' => str_repeat('א', 40000)]])->assertStatus(422)->assertJsonValidationErrors('draft');
    $this->postJson($url, [])->assertStatus(422)->assertJsonValidationErrors('draft');

    $item->forceFill(['state' => 'approved'])->save();
    $this->postJson($url, ['draft' => ['x' => 1]])->assertStatus(422);
});

it('hands in a form with its answers and drawn signature', function () {
    $item = F::item($this->case, 'confidentiality');
    $url = employeesSubmitUrl($this->token, $item);

    $this->postJson($url, ['answers' => [], 'signature' => F::signature()])->assertStatus(422)->assertJsonValidationErrors('answers.agree');
    $this->postJson($url, ['answers' => ['agree' => true]])->assertStatus(422)->assertJsonValidationErrors('signature');
    $this->postJson($url, ['answers' => ['agree' => true], 'signature' => 'data:image/png;base64,bm90IGEgcG5n'])->assertStatus(422)->assertJsonValidationErrors('signature');
    $this->postJson($url, ['answers' => ['agree' => true], 'signature' => F::signature(5, 5)])->assertStatus(422)->assertJsonValidationErrors('signature');

    $this->postJson($url, ['answers' => ['agree' => true, 'stray' => 'x'], 'signature' => F::signature()])
        ->assertOk()
        ->assertJsonPath('item.state', 'review')
        ->assertJsonPath('item.data', ['agree' => true])
        ->assertJsonPath('progress.total', 9)
        ->assertJsonPath('completed', false);

    $item->refresh();
    $storage = app(EmployeeStorage::class);
    expect($item->signature_path)->toBe($storage->casePrefix($this->case) . '/signatures/' . $item->id . '.png')
        ->and($item->signed_at)->not->toBeNull()
        ->and($item->submitted_at)->not->toBeNull()
        ->and($item->draft)->toBeNull();
    Storage::disk($storage->diskName())->assertExists($item->signature_path);
    expect(substr(Storage::disk($storage->diskName())->get($item->signature_path), 0, 8))->toBe("\x89PNG\r\n\x1a\n");

    $event = EmployeeEvent::query()->where('case_id', $this->case->id)->where('action', 'item.submitted')->sole();
    expect($event->actor_type)->toBe('hire')
        ->and($event->meta)->toMatchArray(['signed' => true]);
});

it('checks the conditional answers of a form', function () {
    $item = F::item($this->case, 'relatives');
    $url = employeesSubmitUrl($this->token, $item);
    $signature = F::signature();

    $this->postJson($url, ['answers' => ['has_relatives' => 'כן', 'declare' => true], 'signature' => $signature])
        ->assertStatus(422)->assertJsonValidationErrors('answers.relatives');
    $this->postJson($url, ['answers' => ['has_relatives' => 'אולי', 'declare' => true], 'signature' => $signature])
        ->assertStatus(422)->assertJsonValidationErrors('answers.has_relatives');
    $this->postJson($url, ['answers' => [
        'has_relatives' => 'כן',
        'relatives' => [['name' => 'אבי בן דוד', 'relation' => 'אח/ות', 'unit' => '']],
        'declare' => true,
    ], 'signature' => $signature])->assertStatus(422)->assertJsonValidationErrors('answers.relatives.0.unit');

    $this->postJson($url, ['answers' => ['has_relatives' => 'לא', 'relatives' => [['name' => 'x']], 'declare' => true], 'signature' => $signature])
        ->assertOk()
        ->assertJsonPath('item.data', ['has_relatives' => 'לא', 'declare' => true]);
});

it('hands in an upload only once its files are there, each part covered', function () {
    $bank = F::item($this->case, 'bank');
    $this->postJson(employeesSubmitUrl($this->token, $bank), [])->assertStatus(422)->assertJsonValidationErrors('files');
    F::filedPage($bank);
    $this->postJson(employeesSubmitUrl($this->token, $bank), [])->assertOk()->assertJsonPath('item.state', 'review');

    $idCard = F::item($this->case, 'id_card');
    F::filedPage($idCard, 'front');
    $this->postJson(employeesSubmitUrl($this->token, $idCard), [])->assertStatus(422)->assertJsonValidationErrors('files');
    $this->postJson(employeesSubmitUrl($this->token, $idCard), ['combined' => true])
        ->assertOk()
        ->assertJsonPath('item.data', ['combined' => true]);

    $police = F::item($this->case, 'police');
    F::filedPage($police, 'certificate');
    $this->postJson(employeesSubmitUrl($this->token, $police), [])->assertStatus(422)->assertJsonValidationErrors('signature');
    $this->postJson(employeesSubmitUrl($this->token, $police), ['signature' => F::signature()])->assertOk();
});

it('does not count a page filed elsewhere or ignored', function () {
    $bank = F::item($this->case, 'bank');
    F::filedPage($bank, null, ['ignored' => true]);
    F::filedPage($bank, null, ['item_id' => F::item($this->case, 'form_101')->id]);

    $this->postJson(employeesSubmitUrl($this->token, $bank), [])->assertStatus(422)->assertJsonValidationErrors('files');
});

it('asks for something new when a returned document is handed in again', function () {
    $bank = F::item($this->case, 'bank');
    $old = F::filedPage($bank);
    $this->travel(5)->minutes();
    $bank->forceFill(['state' => 'rejected', 'rejection_reason' => 'חסר מספר חשבון', 'rejection_count' => 1, 'reviewed_at' => now()])->save();

    // What HR sent back is neither shown as attached nor enough to hand in again.
    $items = collect($this->getJson(employeesPortal($this->token))->assertOk()->json('items'));
    expect($items->firstWhere('id', $bank->id)['files'])->toBe([]);
    $this->postJson(employeesSubmitUrl($this->token, $bank), [])->assertStatus(422)->assertJsonValidationErrors('files');

    $this->travel(1)->minutes();
    $new = F::filedPage($bank);
    $this->postJson(employeesSubmitUrl($this->token, $bank), [])->assertOk()->assertJsonPath('item.state', 'review');

    // The returned page steps aside; the new one is the document.
    expect($old->refresh()->ignored)->toBeTrue()
        ->and($new->refresh()->ignored)->toBeFalse();
});

it('accepts a file that is still being processed', function () {
    $bank = F::item($this->case, 'bank');
    F::filedPage($bank)->file->forceFill(['status' => \App\Models\Employees\EmployeeFile::STATUS_PROCESSING])->save();
    \App\Models\Employees\EmployeeFilePage::query()->delete();

    $this->postJson(employeesSubmitUrl($this->token, $bank), [])->assertOk();
});

it('hands in the pension choice', function () {
    $pension = F::item($this->case, 'pension');
    $url = employeesSubmitUrl($this->token, $pension);

    $this->postJson($url, [])->assertStatus(422)->assertJsonValidationErrors('mode');
    $this->postJson($url, ['mode' => 'choose'])->assertStatus(422)->assertJsonValidationErrors('fund_name');
    $this->postJson($url, ['mode' => 'existing'])->assertStatus(422)->assertJsonValidationErrors('files');

    $this->postJson($url, ['mode' => 'choose', 'fund_name' => '  מגדל   מקפת '])
        ->assertOk()
        ->assertJsonPath('item.data', ['mode' => 'choose', 'fund_name' => 'מגדל מקפת'])
        ->assertJsonPath('item.state', 'review');
});

it('confirms the contract and shows it with the hire\'s values', function () {
    $this->case->contractType->forceFill([
        'text_excerpt' => 'שם העובד/ת: ______ שכר לשעה: ______',
        'fields' => [
            ['key' => 'full_name', 'label' => 'שם העובד/ת', 'page' => 1, 'x' => 0.1, 'y' => 0.2, 'w' => 0.3, 'h' => 0.04],
            ['key' => 'hourly_rate', 'label' => 'שכר לשעה', 'page' => 1, 'x' => 0.1, 'y' => 0.3, 'w' => 0.2, 'h' => 0.04],
        ],
    ])->save();

    $this->getJson(employeesPortal($this->token, 'contract'))
        ->assertOk()
        ->assertJsonPath('name', 'גננת')
        ->assertJsonPath('fields.0.value', 'שירה בן דוד')
        ->assertJsonPath('fields.1.value', '₪40')
        ->assertJsonPath('text', 'שם העובד/ת: שירה בן דוד שכר לשעה: ₪40')
        ->assertJsonPath('signature_mode', 'confirm');

    $contract = F::item($this->case, 'contract');
    $this->postJson(employeesSubmitUrl($this->token, $contract), [])->assertStatus(422)->assertJsonValidationErrors('confirmed');
    $this->postJson(employeesSubmitUrl($this->token, $contract), ['confirmed' => true])
        ->assertOk()
        ->assertJsonPath('item.state', 'submitted');
    expect($contract->refresh()->confirmed_at)->not->toBeNull();
});

it('takes a rejected item back and refuses an approved one', function () {
    $item = F::item($this->case, 'confidentiality');
    $item->forceFill(['state' => 'rejected', 'rejection_reason' => 'החתימה חסרה', 'rejection_count' => 1, 'reviewed_at' => now()])->save();
    \App\Service\Employees\CaseStatus::refresh($this->case);
    expect($this->case->refresh()->status)->toBe(EmployeeCase::STATUS_RETURNED);

    $this->getJson(employeesPortal($this->token))
        ->assertOk()
        ->assertJsonPath('items.3.station.key', 'confidentiality')
        ->assertJsonPath('items.3.rejection_reason', 'החתימה חסרה');

    $this->postJson(employeesSubmitUrl($this->token, $item), ['answers' => ['agree' => true], 'signature' => F::signature()])
        ->assertOk()
        ->assertJsonPath('item.state', 'review')
        ->assertJsonPath('item.rejection_reason', null);
    expect($item->refresh()->rejection_count)->toBe(1)
        ->and($this->case->refresh()->status)->toBe(EmployeeCase::STATUS_WAITING);

    $item->forceFill(['state' => 'approved'])->save();
    $this->postJson(employeesSubmitUrl($this->token, $item), ['answers' => ['agree' => true], 'signature' => F::signature()])
        ->assertStatus(422)->assertJsonValidationErrors('item');
});

it('completes the file when the last item is handed in without review', function () {
    EmployeeCaseItem::query()->where('case_id', $this->case->id)->update(['state' => 'approved']);
    $contract = F::item($this->case, 'contract');
    $contract->forceFill(['state' => 'missing'])->save();

    $this->postJson(employeesSubmitUrl($this->token, $contract), ['confirmed' => true])
        ->assertOk()
        ->assertJsonPath('completed', true)
        ->assertJsonPath('progress', ['done' => 9, 'total' => 9]);
    expect($this->case->refresh()->status)->toBe(EmployeeCase::STATUS_COMPLETED);
});

it('lists the hire\'s bundles until their filing is confirmed', function () {
    $bundle = function (string $status, array $confirmed, string $source = \App\Models\Employees\EmployeeFile::SOURCE_HIRE) {
        $file = \App\Models\Employees\EmployeeFile::query()->create([
            'id' => (string) \Illuminate\Support\Str::uuid(),
            'workspace_id' => $this->case->workspace_id,
            'case_id' => $this->case->id,
            'source' => $source,
            'status' => $status,
            'original_name' => 'everything.pdf',
            'mime' => 'application/pdf',
            'size' => 1000,
            'page_count' => count($confirmed),
            'path' => 'employees/test/' . \Illuminate\Support\Str::random(8) . '.pdf',
            'sha256' => hash('sha256', \Illuminate\Support\Str::random(16)),
        ]);
        foreach ($confirmed as $i => $isConfirmed) {
            \App\Models\Employees\EmployeeFilePage::query()->create([
                'file_id' => $file->id,
                'case_id' => $this->case->id,
                'item_id' => F::item($this->case, 'bank')->id,
                'page_number' => $i + 1,
                'confirmed_at' => $isConfirmed ? now() : null,
            ]);
        }

        return $file;
    };

    $processing = $bundle('processing', []);
    $proposed = $bundle('filed', [true, false]);
    $done = $bundle('filed', [true, true]);
    $bundle('filed', [false], \App\Models\Employees\EmployeeFile::SOURCE_HR);

    $bundles = $this->getJson(employeesPortal($this->token))->assertOk()->json('bundles');
    expect(collect($bundles)->pluck('id')->sort()->values()->all())->toBe(collect([$processing->id, $proposed->id])->sort()->values()->all())
        ->and(collect($bundles)->firstWhere('id', $proposed->id))->toBe(['id' => $proposed->id, 'status' => 'filed', 'page_count' => 2, 'confirmed' => false])
        ->and(collect($bundles)->pluck('id'))->not->toContain($done->id);

    \App\Models\Employees\EmployeeFilePage::query()->where('file_id', $proposed->id)->update(['confirmed_at' => now()]);
    expect($this->getJson(employeesPortal($this->token))->assertOk()->json('bundles'))->toBe([
        ['id' => $processing->id, 'status' => 'processing', 'page_count' => 0, 'confirmed' => false],
    ]);

    // A fix link is about one item, never a whole bundle.
    $this->getJson(employeesPortal(F::token($this->case, F::item($this->case, 'bank'))))->assertOk()->assertJsonPath('bundles', []);
});
