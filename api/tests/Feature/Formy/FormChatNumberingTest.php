<?php

use App\Models\Forms\FormSubmission;
use App\Service\AI\FormChat\FormChatNumbering;
use App\Service\AI\Prompts\Form\GeneratedFormCapabilities;
use Illuminate\Support\Facades\DB;

it('prechecks saved numbering requests and returns conflict details', function () {
    $user = $this->actingAsProUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, [
        'properties' => [[
            'id' => 'receipt',
            'type' => 'text',
            'name' => 'מספר קבלה',
            'generates_auto_increment_id' => true,
            'auto_increment_prefix' => '2027-',
            'auto_increment_min_digits' => 4,
        ]],
    ]);
    $form->submissions()->create([
        'data' => ['receipt' => '2027-0002'],
        'status' => FormSubmission::STATUS_COMPLETED,
    ]);
    DB::table('forms')->where('id', $form->id)->update(['auto_increment_sequence' => 1]);

    $result = FormChatNumbering::propose([[
        'action' => 'set_numbering',
        'next' => 2,
        'fields' => [['ref' => 'b1', 'prefix' => '2027-', 'min_digits' => 4]],
    ]], [
        GeneratedFormCapabilities::PARAM_KEY => ['generated_ids' => true],
    ], $form->properties, ['b1' => 'receipt'], $form->fresh());

    expect($result['outcomes'])->toBe([])
        ->and($result['proposals'][0]['preview'])->toMatchArray([
            'next' => 2,
            'conflict' => ['field_id' => 'receipt', 'value' => '2027-0002'],
            'next_free' => 3,
            'next_free_values' => [['id' => 'receipt', 'value' => '2027-0003']],
        ]);
});
