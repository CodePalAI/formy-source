<?php

use App\Service\Forms\FormLogicConditionChecker;
use Illuminate\Config\Repository;

describe('FormLogicConditionChecker', function () {
    describe('checkbox conditions', function () {
        it('handles is_checked operator correctly', function () {
            $condition = [
                'value' => [
                    'property_meta' => [
                        'id' => 'checkbox_field',
                        'type' => 'checkbox'
                    ],
                    'operator' => 'is_checked',
                    'value' => true
                ]
            ];

            $formData = ['checkbox_field' => true];
            expect(FormLogicConditionChecker::conditionsMet($condition, $formData))->toBeTrue();

            $formData = ['checkbox_field' => false];
            expect(FormLogicConditionChecker::conditionsMet($condition, $formData))->toBeFalse();
        });

        it('handles is_not_checked operator correctly', function () {
            $condition = [
                'value' => [
                    'property_meta' => [
                        'id' => 'checkbox_field',
                        'type' => 'checkbox'
                    ],
                    'operator' => 'is_not_checked',
                    'value' => true
                ]
            ];

            $formData = ['checkbox_field' => false];
            expect(FormLogicConditionChecker::conditionsMet($condition, $formData))->toBeTrue();

            $formData = ['checkbox_field' => true];
            expect(FormLogicConditionChecker::conditionsMet($condition, $formData))->toBeFalse();
        });

        it('handles legacy equals operator correctly', function () {
            $condition = [
                'value' => [
                    'property_meta' => [
                        'id' => 'checkbox_field',
                        'type' => 'checkbox'
                    ],
                    'operator' => 'equals',
                    'value' => true
                ]
            ];

            $formData = ['checkbox_field' => true];
            expect(FormLogicConditionChecker::conditionsMet($condition, $formData))->toBeTrue();

            $formData = ['checkbox_field' => false];
            expect(FormLogicConditionChecker::conditionsMet($condition, $formData))->toBeFalse();
        });

        it('handles legacy does_not_equal operator correctly', function () {
            $condition = [
                'value' => [
                    'property_meta' => [
                        'id' => 'checkbox_field',
                        'type' => 'checkbox'
                    ],
                    'operator' => 'does_not_equal',
                    'value' => true
                ]
            ];

            $formData = ['checkbox_field' => false];
            expect(FormLogicConditionChecker::conditionsMet($condition, $formData))->toBeTrue();

            $formData = ['checkbox_field' => true];
            expect(FormLogicConditionChecker::conditionsMet($condition, $formData))->toBeFalse();
        });

        it('handles null values correctly', function () {
            $condition = [
                'value' => [
                    'property_meta' => [
                        'id' => 'checkbox_field',
                        'type' => 'checkbox'
                    ],
                    'operator' => 'is_checked',
                    'value' => true
                ]
            ];

            // Null should be treated as unchecked (false)
            $formData = ['checkbox_field' => null];
            expect(FormLogicConditionChecker::conditionsMet($condition, $formData))->toBeFalse();

            $condition['value']['operator'] = 'is_not_checked';
            expect(FormLogicConditionChecker::conditionsMet($condition, $formData))->toBeTrue();
        });

        it('handles missing values correctly', function () {
            $condition = [
                'value' => [
                    'property_meta' => [
                        'id' => 'checkbox_field',
                        'type' => 'checkbox'
                    ],
                    'operator' => 'is_checked',
                    'value' => true
                ]
            ];

            // Missing value should be treated as unchecked (false)
            $formData = [];
            expect(FormLogicConditionChecker::conditionsMet($condition, $formData))->toBeFalse();

            $condition['value']['operator'] = 'is_not_checked';
            expect(FormLogicConditionChecker::conditionsMet($condition, $formData))->toBeTrue();
        });
    });

    describe('number conditions', function () {
        it('handles comparison operators correctly', function () {
            $condition = [
                'value' => [
                    'property_meta' => [
                        'id' => 'number_field',
                        'type' => 'number'
                    ],
                    'operator' => 'equals',
                    'value' => 42
                ]
            ];

            $formData = ['number_field' => 42];
            expect(FormLogicConditionChecker::conditionsMet($condition, $formData))->toBeTrue();

            $formData = ['number_field' => 41];
            expect(FormLogicConditionChecker::conditionsMet($condition, $formData))->toBeFalse();

            $condition['value']['operator'] = 'greater_than';
            $condition['value']['value'] = 40;
            $formData = ['number_field' => 41];
            expect(FormLogicConditionChecker::conditionsMet($condition, $formData))->toBeTrue();

            $condition['value']['operator'] = 'less_than';
            $condition['value']['value'] = 42;
            expect(FormLogicConditionChecker::conditionsMet($condition, $formData))->toBeTrue();
        });

        it('handles zero values correctly', function () {
            $condition = [
                'value' => [
                    'property_meta' => [
                        'id' => 'number_field',
                        'type' => 'number'
                    ],
                    'operator' => 'equals',
                    'value' => 0
                ]
            ];

            // Test zero equality
            $formData = ['number_field' => 0];
            expect(FormLogicConditionChecker::conditionsMet($condition, $formData))->toBeTrue();

            $formData = ['number_field' => 1];
            expect(FormLogicConditionChecker::conditionsMet($condition, $formData))->toBeFalse();

            // Test less than with zero
            $condition['value']['operator'] = 'less_than';
            $condition['value']['value'] = 0;
            $formData = ['number_field' => -1];
            expect(FormLogicConditionChecker::conditionsMet($condition, $formData))->toBeTrue();

            $formData = ['number_field' => 0];
            expect(FormLogicConditionChecker::conditionsMet($condition, $formData))->toBeFalse();

            // Test greater than with zero
            $condition['value']['operator'] = 'greater_than';
            $condition['value']['value'] = 0;
            $formData = ['number_field' => 1];
            expect(FormLogicConditionChecker::conditionsMet($condition, $formData))->toBeTrue();

            $formData = ['number_field' => 0];
            expect(FormLogicConditionChecker::conditionsMet($condition, $formData))->toBeFalse();
        });

        it('handles negative numbers correctly', function () {
            $condition = [
                'value' => [
                    'property_meta' => [
                        'id' => 'number_field',
                        'type' => 'number'
                    ],
                    'operator' => 'equals',
                    'value' => -5
                ]
            ];

            // Test negative number equality
            $formData = ['number_field' => -5];
            expect(FormLogicConditionChecker::conditionsMet($condition, $formData))->toBeTrue();

            // Test less than with negative numbers
            $condition['value']['operator'] = 'less_than';
            $condition['value']['value'] = -5;
            $formData = ['number_field' => -10];
            expect(FormLogicConditionChecker::conditionsMet($condition, $formData))->toBeTrue();

            $formData = ['number_field' => -5];
            expect(FormLogicConditionChecker::conditionsMet($condition, $formData))->toBeFalse();

            $formData = ['number_field' => 0];
            expect(FormLogicConditionChecker::conditionsMet($condition, $formData))->toBeFalse();

            // Test greater than with negative numbers
            $condition['value']['operator'] = 'greater_than';
            $condition['value']['value'] = -10;
            $formData = ['number_field' => -5];
            expect(FormLogicConditionChecker::conditionsMet($condition, $formData))->toBeTrue();

            $formData = ['number_field' => -10];
            expect(FormLogicConditionChecker::conditionsMet($condition, $formData))->toBeFalse();
        });

        it('handles empty checks correctly', function () {
            $condition = [
                'value' => [
                    'property_meta' => [
                        'id' => 'number_field',
                        'type' => 'number'
                    ],
                    'operator' => 'is_empty',
                    'value' => true
                ]
            ];

            $formData = ['number_field' => null];
            expect(FormLogicConditionChecker::conditionsMet($condition, $formData))->toBeTrue();

            $formData = ['number_field' => 42];
            expect(FormLogicConditionChecker::conditionsMet($condition, $formData))->toBeFalse();

            $condition['value']['operator'] = 'is_not_empty';
            expect(FormLogicConditionChecker::conditionsMet($condition, $formData))->toBeTrue();
        });
    });

    describe('text conditions', function () {
        it('handles string comparison operators correctly', function () {
            $condition = [
                'value' => [
                    'property_meta' => [
                        'id' => 'text_field',
                        'type' => 'text'
                    ],
                    'operator' => 'equals',
                    'value' => 'test'
                ]
            ];

            $formData = ['text_field' => 'test'];
            expect(FormLogicConditionChecker::conditionsMet($condition, $formData))->toBeTrue();

            $formData = ['text_field' => 'other'];
            expect(FormLogicConditionChecker::conditionsMet($condition, $formData))->toBeFalse();

            $condition['value']['operator'] = 'contains';
            $condition['value']['value'] = 'es';
            $formData = ['text_field' => 'test'];
            expect(FormLogicConditionChecker::conditionsMet($condition, $formData))->toBeTrue();

            $condition['value']['operator'] = 'starts_with';
            $condition['value']['value'] = 'te';
            expect(FormLogicConditionChecker::conditionsMet($condition, $formData))->toBeTrue();

            $condition['value']['operator'] = 'ends_with';
            $condition['value']['value'] = 'st';
            expect(FormLogicConditionChecker::conditionsMet($condition, $formData))->toBeTrue();

            // Test does_not_contain
            $condition['value']['operator'] = 'does_not_contain';
            $condition['value']['value'] = 'xyz';
            expect(FormLogicConditionChecker::conditionsMet($condition, $formData))->toBeTrue();
        });

        it('handles content length operators correctly', function () {
            $condition = [
                'value' => [
                    'property_meta' => [
                        'id' => 'text_field',
                        'type' => 'text'
                    ],
                    'operator' => 'content_length_equals',
                    'value' => 4
                ]
            ];

            $formData = ['text_field' => 'test'];
            expect(FormLogicConditionChecker::conditionsMet($condition, $formData))->toBeTrue();

            $condition['value']['operator'] = 'content_length_greater_than';
            $condition['value']['value'] = 3;
            expect(FormLogicConditionChecker::conditionsMet($condition, $formData))->toBeTrue();

            $condition['value']['operator'] = 'content_length_less_than';
            $condition['value']['value'] = 5;
            expect(FormLogicConditionChecker::conditionsMet($condition, $formData))->toBeTrue();
        });

        it('counts characters, not bytes, for content length conditions on Hebrew', function () {
            $makeCondition = function (string $operator, $value) {
                return [
                    'value' => [
                        'property_meta' => ['id' => 'text_field', 'type' => 'text'],
                        'operator' => $operator,
                        'value' => $value,
                    ],
                ];
            };

            // "שלום" is four characters but eight bytes. The browser evaluates the
            // same condition with `String.prototype.length`, which counts
            // characters, so a byte-oriented count makes client and server
            // disagree — the same divergence already fixed for matches_regex.
            $hebrew = ['text_field' => 'שלום'];

            expect(FormLogicConditionChecker::conditionsMet($makeCondition('content_length_equals', 4), $hebrew))->toBeTrue();
            expect(FormLogicConditionChecker::conditionsMet($makeCondition('content_length_equals', 8), $hebrew))->toBeFalse();
            expect(FormLogicConditionChecker::conditionsMet($makeCondition('content_length_does_not_equal', 4), $hebrew))->toBeFalse();
            expect(FormLogicConditionChecker::conditionsMet($makeCondition('content_length_greater_than', 4), $hebrew))->toBeFalse();
            expect(FormLogicConditionChecker::conditionsMet($makeCondition('content_length_greater_than', 3), $hebrew))->toBeTrue();
            expect(FormLogicConditionChecker::conditionsMet($makeCondition('content_length_less_than', 5), $hebrew))->toBeTrue();
            expect(FormLogicConditionChecker::conditionsMet($makeCondition('content_length_greater_than_or_equal_to', 4), $hebrew))->toBeTrue();
            expect(FormLogicConditionChecker::conditionsMet($makeCondition('content_length_less_than_or_equal_to', 4), $hebrew))->toBeTrue();
        });

        it('handles regex operators correctly', function () {
            $condition = [
                    'value' => [
                        'property_meta' => [
                            'id' => 'text_field',
                            'type' => 'text'
                        ],
                        'operator' => 'matches_regex',
                        'value' => '^test[0-9]+$'
                    ]
                ];

            $formData = ['text_field' => 'test123'];
            expect(FormLogicConditionChecker::conditionsMet($condition, $formData))->toBeTrue();

            $formData = ['text_field' => 'invalid'];
            expect(FormLogicConditionChecker::conditionsMet($condition, $formData))->toBeFalse();

            // Test invalid regex pattern
            $condition['value']['value'] = '['; // Invalid regex
            expect(FormLogicConditionChecker::conditionsMet($condition, $formData))->toBeFalse();
        });

        it('counts characters, not bytes, when a regex condition runs against Hebrew', function () {
            $makeCondition = function (string $operator, string $pattern) {
                return [
                    'value' => [
                        'property_meta' => ['id' => 'text_field', 'type' => 'text'],
                        'operator' => $operator,
                        'value' => $pattern,
                    ],
                ];
            };

            // "שלום" is four characters but eight bytes. The browser evaluates the
            // same condition with JS `RegExp`, which counts characters, so a
            // byte-oriented match here makes the client and the server disagree.
            $condition = $makeCondition('matches_regex', '^.{4}$');
            expect(FormLogicConditionChecker::conditionsMet($condition, ['text_field' => 'שלום']))->toBeTrue();
            expect(FormLogicConditionChecker::conditionsMet($condition, ['text_field' => 'שלומות']))->toBeFalse();

            $negated = $makeCondition('does_not_match_regex', '^.{4}$');
            expect(FormLogicConditionChecker::conditionsMet($negated, ['text_field' => 'שלום']))->toBeFalse();

            // Anchored quantifiers over a Hebrew range must also count characters.
            $range = $makeCondition('matches_regex', '^[א-ת]{2,4}$');
            expect(FormLogicConditionChecker::conditionsMet($range, ['text_field' => 'שלום']))->toBeTrue();
            expect(FormLogicConditionChecker::conditionsMet($range, ['text_field' => 'שלומות']))->toBeFalse();
        });

        it('keeps existing ASCII regex behaviour unchanged', function () {
            $makeCondition = function (string $operator, string $pattern) {
                return [
                    'value' => [
                        'property_meta' => ['id' => 'text_field', 'type' => 'text'],
                        'operator' => $operator,
                        'value' => $pattern,
                    ],
                ];
            };

            $cases = [
                ['^test[0-9]+$', 'test123', true],
                ['^test[0-9]+$', 'invalid', false],
                ['^.{7}$', 'test123', true],
                ['^.{6}$', 'test123', false],
                ['^\d{9}$', '123456789', true],
                ['^[a-z]+@[a-z]+\.com$', 'user@example.com', true],
            ];

            foreach ($cases as [$pattern, $subject, $expected]) {
                $met = FormLogicConditionChecker::conditionsMet($makeCondition('matches_regex', $pattern), ['text_field' => $subject]);
                expect($met)->toBe($expected, "pattern {$pattern} against {$subject}");
            }
        });
    });

    describe('date conditions', function () {
        afterEach(function () {
            Carbon\Carbon::setTestNow();
        });
        it('handles date comparison operators correctly', function () {
            $condition = [
                'value' => [
                    'property_meta' => [
                        'id' => 'date_field',
                        'type' => 'date'
                    ],
                    'operator' => 'equals',
                    'value' => '2024-01-01'
                ]
            ];

            $formData = ['date_field' => '2024-01-01'];
            expect(FormLogicConditionChecker::conditionsMet($condition, $formData))->toBeTrue();

            $condition['value']['operator'] = 'before';
            $condition['value']['value'] = '2024-01-02';
            expect(FormLogicConditionChecker::conditionsMet($condition, $formData))->toBeTrue();

            $condition['value']['operator'] = 'after';
            $condition['value']['value'] = '2023-12-31';
            expect(FormLogicConditionChecker::conditionsMet($condition, $formData))->toBeTrue();
        });

        it('handles relative date operators correctly', function () {
            $condition = [
                'value' => [
                    'property_meta' => [
                        'id' => 'date_field',
                        'type' => 'date'
                    ],
                    'operator' => 'past_week',
                    'value' => '{}'
                ]
            ];

            $formData = ['date_field' => now()->subDays(3)->toDateString()];
            expect(FormLogicConditionChecker::conditionsMet($condition, $formData))->toBeTrue();

            $formData = ['date_field' => now()->subDays(10)->toDateString()];
            expect(FormLogicConditionChecker::conditionsMet($condition, $formData))->toBeFalse();

            $condition['value']['operator'] = 'next_week';
            $formData = ['date_field' => now()->addDays(3)->toDateString()];
            expect(FormLogicConditionChecker::conditionsMet($condition, $formData))->toBeTrue();
        });

        // open_filters.json offers these for a date field, and the editor lists
        // every comparator it maps. Without a case in dateConditionMet they fell
        // through to false, so "date is not empty" never fired and "does not
        // match" was false for every answer. Mirrored in
        // client/test/unit/FormLogicConditionChecker.test.ts.
        it('evaluates is_not_empty and the regex operators the editor offers for dates', function () {
            $condition = fn (string $operator, $value = true) => [
                'value' => [
                    'property_meta' => ['id' => 'date_field', 'type' => 'date'],
                    'operator' => $operator,
                    'value' => $value,
                ],
            ];

            expect(FormLogicConditionChecker::conditionsMet($condition('is_not_empty'), ['date_field' => '2026-10-09']))->toBeTrue();
            expect(FormLogicConditionChecker::conditionsMet($condition('is_not_empty'), ['date_field' => null]))->toBeFalse();
            expect(FormLogicConditionChecker::conditionsMet($condition('is_not_empty'), ['date_field' => ['2026-10-01', '2026-10-05']]))->toBeTrue();
            expect(FormLogicConditionChecker::conditionsMet($condition('is_not_empty'), ['date_field' => []]))->toBeFalse();

            expect(FormLogicConditionChecker::conditionsMet($condition('matches_regex', '^2026-10'), ['date_field' => '2026-10-09']))->toBeTrue();
            expect(FormLogicConditionChecker::conditionsMet($condition('matches_regex', '^2025-'), ['date_field' => '2026-10-09']))->toBeFalse();
            expect(FormLogicConditionChecker::conditionsMet($condition('does_not_match_regex', '^2025-'), ['date_field' => '2026-10-09']))->toBeTrue();
            expect(FormLogicConditionChecker::conditionsMet($condition('does_not_match_regex', '^2026-10'), ['date_field' => '2026-10-09']))->toBeFalse();
        });

        // DateInput sends local midnight with the respondent's offset. Read on
        // the server's UTC clock that is the day before, so each relative
        // operator was a day out for an Israeli respondent, and the browser
        // hid blocks this side then required. The browser's half of the table
        // is in client/test/unit/FormLogicConditionChecker.test.ts; keep the
        // two in step.
        it('reads a relative date on the respondent\'s clock', function (string $now, string $operator, $days, string $answer, bool $expected) {
            Carbon\Carbon::setTestNow(Carbon\Carbon::parse($now));

            $met = FormLogicConditionChecker::conditionsMet([
                'value' => [
                    'property_meta' => ['id' => 'date_field', 'type' => 'date'],
                    'operator' => $operator,
                    'value' => $days ?? '{}',
                ],
            ], ['date_field' => $answer]);

            expect($met)->toBe($expected);
        })->with([
            // 10:00 in Jerusalem on 9 October.
            'a week ago is in the past week' => ['2026-10-09T07:00:00Z', 'past_week', null, '2026-10-02T00:00:00+03:00', true],
            'tomorrow is not in the past week' => ['2026-10-09T07:00:00Z', 'past_week', null, '2026-10-10T00:00:00+03:00', false],
            'today is in the next week' => ['2026-10-09T07:00:00Z', 'next_week', null, '2026-10-09T00:00:00+03:00', true],
            'a week ahead is in the next week' => ['2026-10-09T07:00:00Z', 'next_week', null, '2026-10-16T00:00:00+03:00', true],
            'eight days ahead is not in the next week' => ['2026-10-09T07:00:00Z', 'next_week', null, '2026-10-17T00:00:00+03:00', false],
            'seven days ago is within the past 7 days' => ['2026-10-09T07:00:00Z', 'within_past_x_days', '7', '2026-10-02T00:00:00+03:00', true],
            'tomorrow is not within the past 7 days' => ['2026-10-09T07:00:00Z', 'within_past_x_days', '7', '2026-10-10T00:00:00+03:00', false],
            'today is within the next 7 days' => ['2026-10-09T07:00:00Z', 'within_next_x_days', '7', '2026-10-09T00:00:00+03:00', true],
            'the evening of the last day is within the next 7 days' => ['2026-10-09T07:00:00Z', 'within_next_x_days', '7', '2026-10-16T18:30:00+03:00', true],
            'eight days ahead is not within the next 7 days' => ['2026-10-09T07:00:00Z', 'within_next_x_days', '7', '2026-10-17T00:00:00+03:00', false],
            'seven days ago is at least 7 days ago' => ['2026-10-09T07:00:00Z', 'at_least_x_days_ago', '7', '2026-10-02T00:00:00+03:00', true],
            'six days ago is not at least 7 days ago' => ['2026-10-09T07:00:00Z', 'at_least_x_days_ago', '7', '2026-10-03T00:00:00+03:00', false],
            'seven days ahead is at least 7 days from now' => ['2026-10-09T07:00:00Z', 'at_least_x_days_from_now', '7', '2026-10-16T00:00:00+03:00', true],
            'six days ahead is not at least 7 days from now' => ['2026-10-09T07:00:00Z', 'at_least_x_days_from_now', '7', '2026-10-15T00:00:00+03:00', false],
            'zero days is today' => ['2026-10-09T07:00:00Z', 'within_past_x_days', '0', '2026-10-09T00:00:00+03:00', true],
            // 00:30 on 9 October in Jerusalem, still 8 October in UTC.
            'today starts at the respondent\'s midnight' => ['2026-10-08T21:30:00Z', 'within_next_x_days', '0', '2026-10-09T00:00:00+03:00', true],
            'an answer without an offset is a bare calendar day' => ['2026-10-09T07:00:00Z', 'within_past_x_days', '7', '2026-10-02', true],
        ]);

        it('matches no relative operator on a date range, rather than throwing', function (string $operator, $days) {
            $met = FormLogicConditionChecker::conditionsMet([
                'value' => [
                    'property_meta' => ['id' => 'date_field', 'type' => 'date'],
                    'operator' => $operator,
                    'value' => $days,
                ],
            ], ['date_field' => [now()->toDateString() . 'T00:00:00+03:00', now()->addDay()->toDateString() . 'T00:00:00+03:00']]);

            expect($met)->toBeFalse();
        })->with([
            ['past_week', '{}'],
            ['next_month', '{}'],
            ['within_next_x_days', '7'],
            ['at_least_x_days_ago', '7'],
        ]);
    });

    // Both are text-family fields in open_filters.json, so the editor offers
    // them the full text comparator set, but the type switch only routed text,
    // url, email and phone_number: every condition on them evaluated to false.
    // Mirrored in client/test/unit/FormLogicConditionChecker.test.ts.
    describe('rich_text and barcode conditions', function () {
        it('evaluates text operators on a field of type', function (string $type, string $answer) {
            $condition = fn (string $operator, $value = true) => [
                'value' => [
                    'property_meta' => ['id' => 'field', 'type' => $type],
                    'operator' => $operator,
                    'value' => $value,
                ],
            ];

            expect(FormLogicConditionChecker::conditionsMet($condition('is_not_empty'), ['field' => $answer]))->toBeTrue();
            expect(FormLogicConditionChecker::conditionsMet($condition('is_empty'), ['field' => $answer]))->toBeFalse();
            expect(FormLogicConditionChecker::conditionsMet($condition('is_empty'), ['field' => null]))->toBeTrue();
            expect(FormLogicConditionChecker::conditionsMet($condition('equals', $answer), ['field' => $answer]))->toBeTrue();
            expect(FormLogicConditionChecker::conditionsMet($condition('does_not_equal', $answer), ['field' => $answer]))->toBeFalse();
            expect(FormLogicConditionChecker::conditionsMet($condition('contains', '729'), ['field' => $answer]))->toBeTrue();
            expect(FormLogicConditionChecker::conditionsMet($condition('does_not_contain', '729'), ['field' => $answer]))->toBeFalse();
        })->with([
            'rich_text' => ['rich_text', '<p>מק"ט 7290001</p>'],
            'barcode' => ['barcode', '7290001234567'],
        ]);
    });

    describe('multi_select conditions', function () {
        it('handles contains operators correctly', function () {
            $condition = [
                'value' => [
                    'property_meta' => [
                        'id' => 'multi_select_field',
                        'type' => 'multi_select'
                    ],
                    'operator' => 'contains',
                    'value' => 'option1'
                ]
            ];

            $formData = ['multi_select_field' => ['option1', 'option2']];
            expect(FormLogicConditionChecker::conditionsMet($condition, $formData))->toBeTrue();

            $formData = ['multi_select_field' => ['option2', 'option3']];
            expect(FormLogicConditionChecker::conditionsMet($condition, $formData))->toBeFalse();

            // Test with array of values
            $condition['value']['value'] = ['option1', 'option2'];
            $formData = ['multi_select_field' => ['option1', 'option2', 'option3']];
            expect(FormLogicConditionChecker::conditionsMet($condition, $formData))->toBeTrue();
        });
    });

    describe('matrix conditions', function () {
        it('handles matrix comparison operators correctly', function () {
            $condition = [
                'value' => [
                    'property_meta' => [
                        'id' => 'matrix_field',
                        'type' => 'matrix'
                    ],
                    'operator' => 'equals',
                    'value' => ['row1' => 'col1', 'row2' => 'col2']
                ]
            ];

            $formData = ['matrix_field' => ['row1' => 'col1', 'row2' => 'col2']];
            expect(FormLogicConditionChecker::conditionsMet($condition, $formData))->toBeTrue();

            $formData = ['matrix_field' => ['row1' => 'col2', 'row2' => 'col2']];
            expect(FormLogicConditionChecker::conditionsMet($condition, $formData))->toBeFalse();

            $condition['value']['operator'] = 'contains';
            expect(FormLogicConditionChecker::conditionsMet($condition, $formData))->toBeTrue();
        });

        it('handles missing rows in field value for equals operator', function () {
            // Reproduces issue #1026: when a matrix condition checks for a specific row
            // but the user submission doesn't have that row yet, it should return false
            // instead of throwing "Undefined array key" error
            $condition = [
                'value' => [
                    'property_meta' => [
                        'id' => 'matrix_field',
                        'type' => 'matrix'
                    ],
                    'operator' => 'equals',
                    'value' => ['15+ Jahre' => 'Option A', 'row2' => 'col2']
                ]
            ];

            // User has only filled in one row, condition expects two rows
            $formData = ['matrix_field' => ['row2' => 'col2']];
            expect(FormLogicConditionChecker::conditionsMet($condition, $formData))->toBeFalse();

            // User has no data for matrix field
            $formData = ['matrix_field' => []];
            expect(FormLogicConditionChecker::conditionsMet($condition, $formData))->toBeFalse();

            // User has null value for matrix field
            $formData = ['matrix_field' => null];
            expect(FormLogicConditionChecker::conditionsMet($condition, $formData))->toBeFalse();
        });

        it('handles missing rows in field value for does_not_equal operator', function () {
            $condition = [
                'value' => [
                    'property_meta' => [
                        'id' => 'matrix_field',
                        'type' => 'matrix'
                    ],
                    'operator' => 'does_not_equal',
                    'value' => ['15+ Jahre' => 'Option A', 'row2' => 'col2']
                ]
            ];

            // User has only filled in one row - they "do not equal" the condition
            $formData = ['matrix_field' => ['row2' => 'col2']];
            expect(FormLogicConditionChecker::conditionsMet($condition, $formData))->toBeTrue();

            // User has no data for matrix field
            $formData = ['matrix_field' => []];
            expect(FormLogicConditionChecker::conditionsMet($condition, $formData))->toBeTrue();
        });

        it('handles missing rows in field value for contains operator', function () {
            $condition = [
                'value' => [
                    'property_meta' => [
                        'id' => 'matrix_field',
                        'type' => 'matrix'
                    ],
                    'operator' => 'contains',
                    'value' => ['15+ Jahre' => 'Option A', 'row2' => 'col2']
                ]
            ];

            // User has one matching row - contains should return true
            $formData = ['matrix_field' => ['row2' => 'col2']];
            expect(FormLogicConditionChecker::conditionsMet($condition, $formData))->toBeTrue();

            // User has no matching rows
            $formData = ['matrix_field' => ['row2' => 'col1']];
            expect(FormLogicConditionChecker::conditionsMet($condition, $formData))->toBeFalse();

            // User has empty matrix
            $formData = ['matrix_field' => []];
            expect(FormLogicConditionChecker::conditionsMet($condition, $formData))->toBeFalse();
        });
    });

    describe('mention value resolution', function () {
        function mentionHtml(string $fieldId, string $fieldName, string $fallback = ''): string
        {
            return '<span mention mention-field-id="' . $fieldId . '" mention-field-name="' . $fieldName . '" mention-fallback="' . $fallback . '">@' . $fieldName . '</span>';
        }

        it('resolves single bare mention to raw scalar value for text equals', function () {
            $condition = [
                'value' => [
                    'property_meta' => [
                        'id' => 'text_field',
                        'type' => 'text',
                    ],
                    'operator' => 'equals',
                    'value' => mentionHtml('other_field', 'Other Field'),
                ],
            ];

            $formData = ['text_field' => 'hello', 'other_field' => 'hello'];
            expect(FormLogicConditionChecker::conditionsMet($condition, $formData))->toBeTrue();

            $formData = ['text_field' => 'hello', 'other_field' => 'world'];
            expect(FormLogicConditionChecker::conditionsMet($condition, $formData))->toBeFalse();
        });

        it('resolves single bare mention to raw numeric value for number comparison', function () {
            $condition = [
                'value' => [
                    'property_meta' => [
                        'id' => 'number_field',
                        'type' => 'number',
                    ],
                    'operator' => 'greater_than',
                    'value' => mentionHtml('threshold_field', 'Threshold'),
                ],
            ];

            $formData = ['number_field' => 50, 'threshold_field' => 40];
            expect(FormLogicConditionChecker::conditionsMet($condition, $formData))->toBeTrue();

            $formData = ['number_field' => 30, 'threshold_field' => 40];
            expect(FormLogicConditionChecker::conditionsMet($condition, $formData))->toBeFalse();
        });

        it('keeps numeric mention strings valid for number comparisons', function () {
            $condition = [
                'value' => [
                    'property_meta' => [
                        'id' => 'number_field',
                        'type' => 'number',
                    ],
                    'operator' => 'greater_than',
                    'value' => mentionHtml('threshold_field', 'Threshold'),
                ],
            ];

            $formData = ['number_field' => '50', 'threshold_field' => '40'];
            expect(FormLogicConditionChecker::conditionsMet($condition, $formData))->toBeTrue();
        });

        it('rejects non-numeric mention values for number comparisons', function () {
            $condition = [
                'value' => [
                    'property_meta' => [
                        'id' => 'number_field',
                        'type' => 'number',
                    ],
                    'operator' => 'greater_than',
                    'value' => mentionHtml('text_field', 'Text Field'),
                ],
            ];

            $formData = ['number_field' => 50, 'text_field' => 'abc'];
            expect(FormLogicConditionChecker::conditionsMet($condition, $formData))->toBeFalse();
        });

        it('resolves single bare mention with fallback when field is missing', function () {
            $condition = [
                'value' => [
                    'property_meta' => [
                        'id' => 'text_field',
                        'type' => 'text',
                    ],
                    'operator' => 'equals',
                    'value' => mentionHtml('missing_field', 'Missing', 'default_val'),
                ],
            ];

            $formData = ['text_field' => 'default_val'];
            expect(FormLogicConditionChecker::conditionsMet($condition, $formData))->toBeTrue();
        });

        it('preserves zero fallback for numeric mention condition values', function () {
            $condition = [
                'value' => [
                    'property_meta' => [
                        'id' => 'number_field',
                        'type' => 'number',
                    ],
                    'operator' => 'equals',
                    'value' => mentionHtml('missing_field', 'Missing', '0'),
                ],
            ];

            $formData = ['number_field' => 0];
            expect(FormLogicConditionChecker::conditionsMet($condition, $formData))->toBeTrue();
        });

        it('resolves single bare mention to null when field missing and no fallback', function () {
            $condition = [
                'value' => [
                    'property_meta' => [
                        'id' => 'text_field',
                        'type' => 'text',
                    ],
                    'operator' => 'equals',
                    'value' => mentionHtml('missing_field', 'Missing'),
                ],
            ];

            $formData = ['text_field' => 'anything'];
            expect(FormLogicConditionChecker::conditionsMet($condition, $formData))->toBeFalse();
        });

        it('resolves mixed content with text and mention to plain string', function () {
            $condition = [
                'value' => [
                    'property_meta' => [
                        'id' => 'text_field',
                        'type' => 'text',
                    ],
                    'operator' => 'equals',
                    'value' => 'Hello ' . mentionHtml('name_field', 'Name'),
                ],
            ];

            $formData = ['text_field' => 'Hello Alice', 'name_field' => 'Alice'];
            expect(FormLogicConditionChecker::conditionsMet($condition, $formData))->toBeTrue();

            $formData = ['text_field' => 'Hello Bob', 'name_field' => 'Alice'];
            expect(FormLogicConditionChecker::conditionsMet($condition, $formData))->toBeFalse();
        });

        it('resolves multiple mentions to combined plain string', function () {
            $condition = [
                'value' => [
                    'property_meta' => [
                        'id' => 'text_field',
                        'type' => 'text',
                    ],
                    'operator' => 'equals',
                    'value' => mentionHtml('first', 'First') . ' ' . mentionHtml('last', 'Last'),
                ],
            ];

            $formData = [
                'text_field' => 'John Doe',
                'first' => 'John',
                'last' => 'Doe',
            ];
            expect(FormLogicConditionChecker::conditionsMet($condition, $formData))->toBeTrue();
        });

        it('does not crash text contains when mention resolves to array', function () {
            $condition = [
                'value' => [
                    'property_meta' => [
                        'id' => 'text_field',
                        'type' => 'text',
                    ],
                    'operator' => 'contains',
                    'value' => mentionHtml('multi_field', 'Multi'),
                ],
            ];

            $formData = ['text_field' => 'option1 option2', 'multi_field' => ['option1', 'option2']];
            expect(FormLogicConditionChecker::conditionsMet($condition, $formData))->toBeFalse();
        });

        it('does not crash starts_with when mention resolves to array', function () {
            $condition = [
                'value' => [
                    'property_meta' => [
                        'id' => 'text_field',
                        'type' => 'text',
                    ],
                    'operator' => 'starts_with',
                    'value' => mentionHtml('multi_field', 'Multi'),
                ],
            ];

            $formData = ['text_field' => 'hello', 'multi_field' => ['opt1', 'opt2']];
            expect(FormLogicConditionChecker::conditionsMet($condition, $formData))->toBeFalse();
        });

        it('does not crash ends_with when mention resolves to array', function () {
            $condition = [
                'value' => [
                    'property_meta' => [
                        'id' => 'text_field',
                        'type' => 'text',
                    ],
                    'operator' => 'ends_with',
                    'value' => mentionHtml('multi_field', 'Multi'),
                ],
            ];

            $formData = ['text_field' => 'hello', 'multi_field' => ['opt1', 'opt2']];
            expect(FormLogicConditionChecker::conditionsMet($condition, $formData))->toBeFalse();
        });

        it('does not crash matches_regex when mention resolves to array', function () {
            $condition = [
                'value' => [
                    'property_meta' => [
                        'id' => 'text_field',
                        'type' => 'text',
                    ],
                    'operator' => 'matches_regex',
                    'value' => mentionHtml('multi_field', 'Multi'),
                ],
            ];

            $formData = ['text_field' => 'hello', 'multi_field' => ['opt1', 'opt2']];
            expect(FormLogicConditionChecker::conditionsMet($condition, $formData))->toBeFalse();
        });

        it('does not crash does_not_match_regex when mention resolves to array', function () {
            $condition = [
                'value' => [
                    'property_meta' => [
                        'id' => 'text_field',
                        'type' => 'text',
                    ],
                    'operator' => 'does_not_match_regex',
                    'value' => mentionHtml('multi_field', 'Multi'),
                ],
            ];

            $formData = ['text_field' => 'hello', 'multi_field' => ['opt1', 'opt2']];
            expect(FormLogicConditionChecker::conditionsMet($condition, $formData))->toBeTrue();
        });

        it('does not crash when mention resolves to associative array (matrix)', function () {
            $condition = [
                'value' => [
                    'property_meta' => [
                        'id' => 'text_field',
                        'type' => 'text',
                    ],
                    'operator' => 'equals',
                    'value' => mentionHtml('matrix_field', 'Matrix'),
                ],
            ];

            $formData = ['text_field' => 'hello', 'matrix_field' => ['row1' => 'col1']];
            expect(FormLogicConditionChecker::conditionsMet($condition, $formData))->toBeFalse();
        });

        it('handles mention in number equals with matching numeric values', function () {
            $condition = [
                'value' => [
                    'property_meta' => [
                        'id' => 'number_field',
                        'type' => 'number',
                    ],
                    'operator' => 'equals',
                    'value' => mentionHtml('other_number', 'Other Number'),
                ],
            ];

            $formData = ['number_field' => 42, 'other_number' => 42];
            expect(FormLogicConditionChecker::conditionsMet($condition, $formData))->toBeTrue();

            $formData = ['number_field' => 42, 'other_number' => 43];
            expect(FormLogicConditionChecker::conditionsMet($condition, $formData))->toBeFalse();
        });

        it('passes through non-mention values unchanged', function () {
            $condition = [
                'value' => [
                    'property_meta' => [
                        'id' => 'text_field',
                        'type' => 'text',
                    ],
                    'operator' => 'equals',
                    'value' => 'plain text value',
                ],
            ];

            $formData = ['text_field' => 'plain text value'];
            expect(FormLogicConditionChecker::conditionsMet($condition, $formData))->toBeTrue();
        });
    });

    /**
     * Custom validation is enforced server side only, so this is the path that
     * actually decides "כאשר שעת סיום לפני שעת התחלה". The condition editor
     * stores the referenced field as the same mention span a text condition
     * uses, so nothing here needed a production change — these pin that.
     */
    describe('date field references', function () {
        function dateFieldReferenceHtml(string $fieldId, string $fieldName): string
        {
            return '<span mention="true" mention-field-id="' . $fieldId . '" mention-field-name="' . $fieldName . '"'
                . ' mention-fallback="" contenteditable="false" class="mention-item">' . $fieldName . '</span>';
        }

        function dateFieldReferenceCondition(string $operator, string $targetId): array
        {
            return [
                'value' => [
                    'property_meta' => [
                        'id' => 'end',
                        'type' => 'date',
                    ],
                    'operator' => $operator,
                    'value' => dateFieldReferenceHtml($targetId, 'Reference'),
                ],
            ];
        }

        it('compares two ISO datetimes with before', function () {
            $condition = dateFieldReferenceCondition('before', 'start');

            expect(FormLogicConditionChecker::conditionsMet($condition, [
                'end' => '2026-08-01T09:00:00+03:00',
                'start' => '2026-08-01T17:00:00+03:00',
            ]))->toBeTrue();

            expect(FormLogicConditionChecker::conditionsMet($condition, [
                'end' => '2026-08-01T18:00:00+03:00',
                'start' => '2026-08-01T17:00:00+03:00',
            ]))->toBeFalse();
        });

        it('compares two ISO datetimes with after', function () {
            $condition = dateFieldReferenceCondition('after', 'start');

            expect(FormLogicConditionChecker::conditionsMet($condition, [
                'end' => '2026-08-02T09:00:00+03:00',
                'start' => '2026-08-01T17:00:00+03:00',
            ]))->toBeTrue();

            expect(FormLogicConditionChecker::conditionsMet($condition, [
                'end' => '2026-08-01T09:00:00+03:00',
                'start' => '2026-08-01T17:00:00+03:00',
            ]))->toBeFalse();
        });

        it('treats an equal instant as not before but on_or_before', function () {
            $sameInstant = [
                'end' => '2026-08-01T17:00:00+03:00',
                'start' => '2026-08-01T17:00:00+03:00',
            ];

            expect(FormLogicConditionChecker::conditionsMet(
                dateFieldReferenceCondition('before', 'start'),
                $sameInstant
            ))->toBeFalse();

            expect(FormLogicConditionChecker::conditionsMet(
                dateFieldReferenceCondition('on_or_before', 'start'),
                $sameInstant
            ))->toBeTrue();

            expect(FormLogicConditionChecker::conditionsMet(
                dateFieldReferenceCondition('on_or_after', 'start'),
                $sameInstant
            ))->toBeTrue();
        });

        // Two hours-only fields, which store `HH:mm` rather than an ISO string.
        it('compares two hours-only answers', function () {
            expect(FormLogicConditionChecker::conditionsMet(
                dateFieldReferenceCondition('before', 'start'),
                ['end' => '09:30', 'start' => '17:00']
            ))->toBeTrue();

            expect(FormLogicConditionChecker::conditionsMet(
                dateFieldReferenceCondition('after', 'start'),
                ['end' => '17:00', 'start' => '09:30']
            ))->toBeTrue();

            expect(FormLogicConditionChecker::conditionsMet(
                dateFieldReferenceCondition('after', 'start'),
                ['end' => '09:30', 'start' => '17:00']
            ))->toBeFalse();
        });

        it('is simply not met when the referenced field has no answer', function () {
            expect(FormLogicConditionChecker::conditionsMet(
                dateFieldReferenceCondition('before', 'start'),
                ['end' => '09:30']
            ))->toBeFalse();

            expect(FormLogicConditionChecker::conditionsMet(
                dateFieldReferenceCondition('after', 'start'),
                ['end' => '09:30']
            ))->toBeFalse();

            expect(FormLogicConditionChecker::conditionsMet(
                dateFieldReferenceCondition('before', 'deleted_field'),
                ['end' => '09:30', 'start' => '17:00']
            ))->toBeFalse();
        });

        it('is not met when the field being validated has no answer', function () {
            expect(FormLogicConditionChecker::conditionsMet(
                dateFieldReferenceCondition('before', 'start'),
                ['start' => '17:00']
            ))->toBeFalse();
        });

        // `(float) '2026-08-01T…'` is 2026 and `(float) '09:30'` is 9, so a
        // lenient numeric comparison would call these equal. `checkEquals`
        // guards with `is_numeric()` on both operands; the JS checker now does
        // the same so live logic and server validation agree.
        it('does not report two different dates in the same year as equal', function () {
            expect(FormLogicConditionChecker::conditionsMet(
                dateFieldReferenceCondition('equals', 'start'),
                ['end' => '2026-08-01T09:00:00+03:00', 'start' => '2026-11-27T17:00:00+03:00']
            ))->toBeFalse();

            expect(FormLogicConditionChecker::conditionsMet(
                dateFieldReferenceCondition('equals', 'start'),
                ['end' => '2026-08-01T09:00:00+03:00', 'start' => '2026-08-01T09:00:00+03:00']
            ))->toBeTrue();
        });

        it('does not report two different times in the same hour as equal', function () {
            expect(FormLogicConditionChecker::conditionsMet(
                dateFieldReferenceCondition('equals', 'start'),
                ['end' => '09:30', 'start' => '09:45']
            ))->toBeFalse();

            expect(FormLogicConditionChecker::conditionsMet(
                dateFieldReferenceCondition('equals', 'start'),
                ['end' => '09:30', 'start' => '09:30']
            ))->toBeTrue();
        });

        // The mirror of `does not report two empty fields as equal` in
        // client/test/unit/FormLogicConditionChecker.test.ts. `checkEquals`
        // opens with `isset()`, which is false for null, so an unresolved
        // reference never reports equal. The JS checker used to compare
        // `null === null` and answer true, failing an untouched form against
        // its own rule; these two tests pin the agreed answer on both sides.
        it('does not report two empty fields as equal', function () {
            expect(FormLogicConditionChecker::conditionsMet(
                dateFieldReferenceCondition('equals', 'start'),
                ['end' => null, 'start' => null]
            ))->toBeFalse();

            expect(FormLogicConditionChecker::conditionsMet(
                dateFieldReferenceCondition('equals', 'start'),
                []
            ))->toBeFalse();
        });

        it('still compares falsy-but-set values, exactly as isset() does', function () {
            $literal = function ($value, string $id, string $type) {
                return [
                    'value' => [
                        'property_meta' => ['id' => $id, 'type' => $type],
                        'operator' => 'equals',
                        'value' => $value,
                    ],
                ];
            };

            expect(FormLogicConditionChecker::conditionsMet($literal(0, 'count', 'number'), ['count' => 0]))->toBeTrue();
            expect(FormLogicConditionChecker::conditionsMet($literal('', 'note', 'text'), ['note' => '']))->toBeTrue();
            expect(FormLogicConditionChecker::conditionsMet($literal(null, 'note', 'text'), ['note' => null]))->toBeFalse();
        });
    });

    describe('computed field mention resolution', function () {
        beforeEach(function () {
            app()->instance('config', new Repository([
                'formy' => ['computed_fields' => true],
            ]));
        });

        function computedFieldMentionHtml(string $fieldId, string $fieldName, string $fallback = ''): string
        {
            return '<span mention mention-field-id="' . $fieldId . '" mention-field-name="' . $fieldName . '" mention-fallback="' . $fallback . '">@' . $fieldName . '</span>';
        }

        it('resolves mention referencing computed field via conditionsMetWithForm', function () {
            $form = new \App\Models\Forms\Form();
            $form->properties = [
                [
                    'id' => 'computed_total',
                    'name' => 'Total',
                    'formula' => '10',
                    'type' => 'computed',
                ],
            ];

            $condition = [
                'value' => [
                    'property_meta' => [
                        'id' => 'number_field',
                        'type' => 'number',
                    ],
                    'operator' => 'equals',
                    'value' => computedFieldMentionHtml('computed_total', 'Total'),
                ],
            ];

            $formData = ['number_field' => 10];
            expect(FormLogicConditionChecker::conditionsMetWithForm($condition, $formData, $form))->toBeTrue();

            $formData = ['number_field' => 5];
            expect(FormLogicConditionChecker::conditionsMetWithForm($condition, $formData, $form))->toBeFalse();
        });

        it('falls back when computed field is not resolved via conditionsMet', function () {
            $condition = [
                'value' => [
                    'property_meta' => [
                        'id' => 'number_field',
                        'type' => 'number',
                    ],
                    'operator' => 'equals',
                    'value' => computedFieldMentionHtml('computed_missing', 'Missing field', '99'),
                ],
            ];

            $formData = ['number_field' => '99'];
            expect(FormLogicConditionChecker::conditionsMet($condition, $formData))->toBeTrue();
        });
    });

    describe('group conditions', function () {
        it('handles nested AND/OR conditions correctly', function () {
            $condition = [
                'operatorIdentifier' => 'and',
                'children' => [
                    [
                        'operatorIdentifier' => 'or',
                        'children' => [
                            [
                                'value' => [
                                    'property_meta' => [
                                        'id' => 'checkbox_field',
                                        'type' => 'checkbox'
                                    ],
                                    'operator' => 'is_checked',
                                    'value' => true
                                ]
                            ],
                            [
                                'value' => [
                                    'property_meta' => [
                                        'id' => 'number_field',
                                        'type' => 'number'
                                    ],
                                    'operator' => 'greater_than',
                                    'value' => 40
                                ]
                            ]
                        ]
                    ],
                    [
                        'value' => [
                            'property_meta' => [
                                'id' => 'text_field',
                                'type' => 'text'
                            ],
                            'operator' => 'contains',
                            'value' => 'test'
                        ]
                    ]
                ]
            ];

            // Test case where OR condition is true (checkbox) and text contains 'test'
            $formData = [
                'checkbox_field' => true,
                'number_field' => 30,
                'text_field' => 'test123'
            ];
            expect(FormLogicConditionChecker::conditionsMet($condition, $formData))->toBeTrue();

            // Test case where OR condition is true (number) and text contains 'test'
            $formData = [
                'checkbox_field' => false,
                'number_field' => 41,
                'text_field' => 'test123'
            ];
            expect(FormLogicConditionChecker::conditionsMet($condition, $formData))->toBeTrue();

            // Test case where OR condition is false and text contains 'test'
            $formData = [
                'checkbox_field' => false,
                'number_field' => 30,
                'text_field' => 'test123'
            ];
            expect(FormLogicConditionChecker::conditionsMet($condition, $formData))->toBeFalse();

            // Test case where OR condition is true but text doesn't contain 'test'
            $formData = [
                'checkbox_field' => true,
                'number_field' => 30,
                'text_field' => 'other'
            ];
            expect(FormLogicConditionChecker::conditionsMet($condition, $formData))->toBeFalse();
        });

        it('handles invalid conditions gracefully', function () {
            // Test with null conditions
            expect(FormLogicConditionChecker::conditionsMet(null, []))->toBeFalse();

            // Test with empty conditions
            expect(FormLogicConditionChecker::conditionsMet([], []))->toBeFalse();

            // Test with invalid operator
            $condition = [
                'operatorIdentifier' => 'invalid',
                'children' => []
            ];
            expect(fn () => FormLogicConditionChecker::conditionsMet($condition, []))->toThrow(\Exception::class);
        });

        it('preserves computed field support inside nested groups', function () {
            app()->instance('config', new Repository([
                'formy' => ['computed_fields' => true],
            ]));

            $form = new \App\Models\Forms\Form();
            $form->properties = [
                ['id' => 'price', 'type' => 'number'],
                ['id' => 'quantity', 'type' => 'number'],
                [
                    'id' => 'computed_total',
                    'name' => 'Total',
                    'formula' => '{price} * {quantity}',
                    'type' => 'computed',
                ],
            ];

            $condition = [
                'operatorIdentifier' => 'and',
                'children' => [
                    [
                        'operatorIdentifier' => 'or',
                        'children' => [
                            [
                                'value' => [
                                    'property_meta' => [
                                        'id' => 'computed_total',
                                        'type' => 'computed',
                                    ],
                                    'operator' => 'greater_than',
                                    'value' => 100,
                                ],
                            ],
                        ],
                    ],
                    [
                        'value' => [
                            'property_meta' => [
                                'id' => 'price',
                                'type' => 'number',
                            ],
                            'operator' => 'greater_than',
                            'value' => 0,
                        ],
                    ],
                ],
            ];

            expect(FormLogicConditionChecker::conditionsMetWithForm($condition, [
                'price' => 50,
                'quantity' => 3,
            ], $form))->toBeTrue();

            expect(FormLogicConditionChecker::conditionsMetWithForm($condition, [
                'price' => 10,
                'quantity' => 5,
            ], $form))->toBeFalse();
        });
    });
    describe('half-configured conditions', function () {
        it('reports a condition without a value as incomplete', function () {
            $conditions = [
                'operatorIdentifier' => 'and',
                'children' => [
                    [
                        'identifier' => 'end_time',
                        'value' => [
                            'property_meta' => [
                                'id' => 'end_time',
                                'type' => 'date',
                            ],
                            'operator' => 'before',
                        ],
                    ],
                ],
            ];

            expect(FormLogicConditionChecker::hasCompleteConditions($conditions))->toBeFalse();
        });

        it('does not raise a PHP warning when a date condition has no value', function () {
            $conditions = [
                'operatorIdentifier' => 'and',
                'children' => [
                    [
                        'identifier' => 'end_time',
                        'value' => [
                            'property_meta' => [
                                'id' => 'end_time',
                                'type' => 'date',
                            ],
                            'operator' => 'before',
                        ],
                    ],
                ],
            ];

            expect(FormLogicConditionChecker::conditionsMet($conditions, ['end_time' => '07:36']))->toBeFalse();
        });

        it('ignores a half-configured sibling inside an AND group', function () {
            $conditions = [
                'operatorIdentifier' => 'and',
                'children' => [
                    [
                        'identifier' => 'start_time',
                        'value' => [
                            'property_meta' => ['id' => 'start_time', 'type' => 'date'],
                            'operator' => 'before',
                            'value' => '2026-01-02',
                        ],
                    ],
                    [
                        'identifier' => 'end_time',
                        'value' => [
                            'property_meta' => ['id' => 'end_time', 'type' => 'date'],
                            'operator' => 'before',
                        ],
                    ],
                ],
            ];

            expect(FormLogicConditionChecker::conditionsMet($conditions, ['start_time' => '2026-01-01']))->toBeTrue();
            expect(FormLogicConditionChecker::conditionsMet($conditions, ['start_time' => '2026-02-01']))->toBeFalse();
        });

        it('ignores a half-configured sibling inside an OR group', function () {
            $conditions = [
                'operatorIdentifier' => 'or',
                'children' => [
                    [
                        'identifier' => 'name',
                        'value' => [
                            'property_meta' => ['id' => 'name', 'type' => 'text'],
                            'operator' => 'equals',
                            'value' => 'ok',
                        ],
                    ],
                    [
                        'identifier' => 'other',
                        'value' => [
                            'property_meta' => ['id' => 'other', 'type' => 'text'],
                            'operator' => 'equals',
                            'value' => null,
                        ],
                    ],
                ],
            ];

            expect(FormLogicConditionChecker::conditionsMet($conditions, ['name' => 'ok']))->toBeTrue();
            expect(FormLogicConditionChecker::conditionsMet($conditions, ['name' => 'nope', 'other' => null]))->toBeFalse();
        });

        it('treats a fully incomplete tree as not met so logic actions do not fire', function () {
            $conditions = [
                'operatorIdentifier' => 'and',
                'children' => [
                    [
                        'identifier' => 'end_time',
                        'value' => [
                            'property_meta' => ['id' => 'end_time', 'type' => 'date'],
                            'operator' => 'before',
                        ],
                    ],
                ],
            ];

            expect(FormLogicConditionChecker::conditionsMet($conditions, ['end_time' => '07:36']))->toBeFalse();
        });

        it('still enforces operators that legitimately carry no value', function () {
            $conditions = [
                'operatorIdentifier' => 'and',
                'children' => [
                    [
                        'identifier' => 'note',
                        'value' => [
                            'property_meta' => ['id' => 'note', 'type' => 'text'],
                            'operator' => 'is_empty',
                        ],
                    ],
                ],
            ];

            expect(FormLogicConditionChecker::hasCompleteConditions($conditions))->toBeTrue();
            expect(FormLogicConditionChecker::conditionsMet($conditions, ['note' => '']))->toBeTrue();
            expect(FormLogicConditionChecker::conditionsMet($conditions, ['note' => 'x']))->toBeFalse();
        });

        it('treats a condition with no operator as incomplete', function () {
            $conditions = [
                'operatorIdentifier' => 'and',
                'children' => [
                    [
                        'identifier' => 'note',
                        'value' => [
                            'property_meta' => ['id' => 'note', 'type' => 'text'],
                        ],
                    ],
                ],
            ];

            expect(FormLogicConditionChecker::hasCompleteConditions($conditions))->toBeFalse();
        });

        it('keeps unmapped legacy operators enforceable', function () {
            $conditions = [
                'operatorIdentifier' => 'and',
                'children' => [
                    [
                        'identifier' => 'agree',
                        'value' => [
                            'property_meta' => ['id' => 'agree', 'type' => 'checkbox'],
                            'operator' => 'equals',
                        ],
                    ],
                ],
            ];

            expect(FormLogicConditionChecker::hasCompleteConditions($conditions))->toBeTrue();
            expect(FormLogicConditionChecker::conditionsMet($conditions, ['agree' => true]))->toBeTrue();
        });
    });
});
