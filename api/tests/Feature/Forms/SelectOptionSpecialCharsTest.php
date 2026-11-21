<?php

describe('select options with special characters', function () {
    beforeEach(function () {
        $this->user = $this->actingAsUser();
        $this->workspace = $this->createUserWorkspace($this->user);
        $this->form = $this->createForm($this->user, $this->workspace);
    });

    it('stores a valid select option byte-for-byte', function (string $value) {
        $field = [
            'id' => 'special_select',
            'name' => 'Choose an Option',
            'type' => 'select',
            'required' => true,
            'select' => [
                'options' => [
                    ['id' => 'special', 'name' => $value],
                    ['id' => 'other', 'name' => 'Other'],
                ],
            ],
        ];

        $this->form->properties = array_merge($this->form->properties, [$field]);
        $this->form->save();

        $formData = $this->generateFormSubmissionData($this->form, [
            'special_select' => $value,
        ]);

        $this->postJson(route('forms.answer', $this->form->slug), $formData)->assertSuccessful();

        expect($this->form->submissions()->first()->data['special_select'])->toBe($value);
    })->with([
        'tab and Unicode' => ["Architect\t— Архитектор"],
        'backslash' => ['C:\\Users\\test'],
        'newline' => ["First line\nSecond line"],
        'comma' => ['First, second'],
        'double quotes' => ['The "Best" Option'],
        'CRLF' => ["Option\r\nwith CRLF"],
        'trailing backslash' => ['Path ending in \\'],
    ]);

    it('stores multi-select special characters byte-for-byte', function () {
        $values = ["Tab\tvalue", 'Path\\to\\file', 'Trailing\\'];
        $field = [
            'id' => 'special_multi_select',
            'name' => 'Choose Options',
            'type' => 'multi_select',
            'required' => true,
            'multi_select' => [
                'options' => array_map(
                    fn (string $value, int $index) => ['id' => "option_{$index}", 'name' => $value],
                    $values,
                    array_keys($values)
                ),
            ],
        ];

        $this->form->properties = array_merge($this->form->properties, [$field]);
        $this->form->save();

        $formData = $this->generateFormSubmissionData($this->form, [
            'special_multi_select' => $values,
        ]);

        $this->postJson(route('forms.answer', $this->form->slug), $formData)->assertSuccessful();

        expect($this->form->submissions()->first()->data['special_multi_select'])->toBe($values);
    });

    it('still rejects values that are not configured options', function () {
        $field = [
            'id' => 'strict_select',
            'name' => 'Choose an Option',
            'type' => 'select',
            'required' => true,
            'select' => [
                'options' => [
                    ['id' => 'valid', 'name' => "Valid\tOption"],
                ],
            ],
        ];

        $this->form->properties = array_merge($this->form->properties, [$field]);
        $this->form->save();

        $formData = $this->generateFormSubmissionData($this->form, [
            'strict_select' => 'Not A Valid Option',
        ]);

        $this->postJson(route('forms.answer', $this->form->slug), $formData)
            ->assertUnprocessable()
            ->assertJsonValidationErrors('strict_select');
    });
});
