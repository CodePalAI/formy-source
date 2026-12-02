<?php

use App\Service\AI\Prompts\Form\FormPaginationPolicy;
use App\Service\AI\Prompts\Form\GenerateFormPrompt;
use App\Service\AI\Prompts\Form\PresentationRules;

uses(Tests\TestCase::class);

function paginationQuestion(string $ref, array $extra = []): array
{
    return ['id' => "id_{$ref}", 'type' => 'text', 'name' => "שאלה {$ref}"] + $extra;
}

function paginationBreak(string $ref = 'b'): array
{
    return ['id' => "break_{$ref}", 'type' => 'nf-page-break', 'name' => 'מעבר עמוד'];
}

function paginationHeading(string $ref, string $title = 'חלק'): array
{
    return ['id' => "heading_{$ref}", 'type' => 'nf-text', 'name' => $title, 'content' => "<h2>{$title}</h2>"];
}

/** `count` questions named q{start}..q{start+count-1}. */
function paginationQuestions(int $count, int $start = 1): array
{
    return array_map(fn (int $i) => paginationQuestion("q{$i}"), range($start, $start + $count - 1));
}

function paginationTypes(array $blocks): array
{
    return array_map(fn (array $block) => $block['type'] === 'nf-page-break' ? '|' : 'q', $blocks);
}

describe('intent', function () {
    it('reads an explicit request for steps or pages', function (string $prompt) {
        expect(FormPaginationPolicy::intent($prompt))->toBe(FormPaginationPolicy::INTENT_MULTI);
    })->with([
        'טופס הרשמה רב-שלבי לקורס',
        'טופס רב שלבי',
        'שאלון רב־עמודי',
        'טופס שלב אחר שלב',
        'טופס שלב אחרי שלב להגשת מועמדות',
        'טופס בסגנון אשף',
        'תחלק את הטופס לשלבים',
        'טופס מחולק לעמודים לפי נושא',
        'טופס הרשמה ב-3 שלבים',
        'טופס בשלושה שלבים',
        'הטופס ב-2 עמודים',
        'טופס הרשמה בשלבים',
        'עם מעבר עמוד אחרי הפרטים האישיים',
        'כל חלק בעמוד נפרד',
        'A multi-step onboarding form',
        'multi page application',
        'a step by step wizard',
        'Split it into 3 pages',
        'Divide the form into separate steps',
        'Put each section on its own page',
        'one section per page',
        'add page breaks between sections',
    ]);

    it('reads an explicit request for a single page', function (string $prompt) {
        expect(FormPaginationPolicy::intent($prompt))->toBe(FormPaginationPolicy::INTENT_SINGLE);
    })->with([
        'טופס חד-שלבי',
        'הכל בעמוד אחד',
        'טופס הרשמה בלי שלבים',
        'ללא חלוקה לעמודים',
        'לא רוצה טופס רב-שלבי',
        'בלי אשף, טופס רגיל',
        'A single page contact form',
        'all questions on one page',
        'no page breaks please',
        "I don't want a multi-step form",
        'without steps',
    ]);

    it('hears nothing about pages in an ordinary request', function (?string $prompt) {
        expect(FormPaginationPolicy::intent($prompt))->toBeNull();
    })->with([
        null,
        '',
        'טופס יצירת קשר',
        'טופס הרשמה לסדנה עם שם, טלפון, אימייל ובחירת מועד',
        'שאלון שביעות רצון של 25 שאלות על השירות, המוצר והמשלוח',
        'טופס הזמנת ספר: שם הספר, מספר עמודים, כריכה',
        'כמה עמודים יש בעבודה?',
        'העלאת קובץ PDF של עד 10 עמודים',
        'דיווח על התקדמות הפרויקט בשלבים של התכנון והביצוע',
        'פינוי אשפה - בקשה לשירות',
        'Job application with a CV upload of up to 3 pages',
        'Feedback form for the onboarding steps we just finished',
    ]);

    it('does not read "one question per page" as a request for one page', function () {
        expect(FormPaginationPolicy::intent('one section per page'))->toBe(FormPaginationPolicy::INTENT_MULTI)
            ->and(FormPaginationPolicy::intent('עמוד אחד לכל נושא'))->not->toBe(FormPaginationPolicy::INTENT_SINGLE);
    });
});

describe('apply', function () {
    it('keeps an ordinary form on one page even when the model split it', function () {
        $blocks = [
            paginationHeading('intro', 'פרטים'),
            ...paginationQuestions(4),
            paginationBreak('1'),
            paginationHeading('more', 'עוד'),
            ...paginationQuestions(4, 5),
            paginationBreak('2'),
            ...paginationQuestions(3, 9),
        ];

        $result = FormPaginationPolicy::apply($blocks, 'טופס הרשמה לסדנה');

        expect(FormPaginationPolicy::hasPageBreak($result))->toBeFalse()
            ->and(FormPaginationPolicy::questionCount($result))->toBe(11)
            ->and($result[0]['type'])->toBe('nf-text');
    });

    it('leaves a single-page form alone', function () {
        $blocks = paginationQuestions(5);

        expect(FormPaginationPolicy::apply($blocks, 'טופס יצירת קשר'))->toBe($blocks);
    });

    it('lets a long form keep the sections the model split it into', function () {
        $blocks = [
            ...paginationQuestions(8),
            paginationBreak('1'),
            ...paginationQuestions(8, 9),
            paginationBreak('2'),
            ...paginationQuestions(6, 17),
        ];

        $result = FormPaginationPolicy::apply($blocks, 'טופס קליטת עובד');

        expect(paginationTypes($result))->toBe([
            ...array_fill(0, 8, 'q'), '|', ...array_fill(0, 8, 'q'), '|', ...array_fill(0, 6, 'q'),
        ]);
    });

    it('merges pages of a long form that hold too little', function () {
        $blocks = [
            ...paginationQuestions(2),
            paginationBreak('1'),
            ...paginationQuestions(10, 3),
            paginationBreak('2'),
            ...paginationQuestions(9, 13),
            paginationBreak('3'),
            paginationQuestion('last'),
        ];

        $result = FormPaginationPolicy::apply($blocks, '');

        expect(paginationTypes($result))->toBe([
            ...array_fill(0, 12, 'q'), '|', ...array_fill(0, 10, 'q'),
        ])->and(FormPaginationPolicy::questionCount($result))->toBe(22);
    });

    it('does not count hidden tracking fields or layout blocks as questions', function () {
        $blocks = [
            ...paginationQuestions(15),
            ...array_map(fn (int $i) => paginationQuestion("h{$i}", ['hidden' => true]), range(1, 10)),
            paginationBreak('1'),
            ...paginationQuestions(4, 16),
        ];

        expect(FormPaginationPolicy::questionCount($blocks))->toBe(19)
            ->and(FormPaginationPolicy::hasPageBreak(FormPaginationPolicy::apply($blocks, '')))->toBeFalse();
    });

    it('drops leading, trailing, doubled and hidden page breaks from a requested split', function () {
        $blocks = [
            paginationBreak('lead'),
            ...paginationQuestions(2),
            paginationBreak('1'),
            paginationBreak('double'),
            ...paginationQuestions(2, 3),
            ['type' => 'nf-page-break', 'id' => 'hidden_break', 'name' => 'x', 'hidden' => true],
            ...paginationQuestions(2, 5),
            paginationBreak('tail'),
        ];

        $result = FormPaginationPolicy::apply($blocks, 'טופס רב-שלבי');

        expect(paginationTypes($result))->toBe(['q', 'q', '|', 'q', 'q', 'q', 'q'])
            ->and(array_column($result, 'id'))->not->toContain('hidden_break', 'break_lead', 'break_tail');
    });

    it('splits a requested multi-step form at its headings when the model did not', function () {
        $blocks = [
            paginationHeading('a', 'פרטים אישיים'),
            ...paginationQuestions(3),
            paginationHeading('b', 'השכלה'),
            ...paginationQuestions(2, 4),
            paginationHeading('c', 'ניסיון'),
            ...paginationQuestions(2, 6),
        ];

        $result = FormPaginationPolicy::apply($blocks, 'טופס מועמדות שלב אחר שלב');
        $breaks = array_values(array_filter($result, fn ($b) => $b['type'] === 'nf-page-break'));

        expect(count($breaks))->toBe(2)
            ->and($breaks[0])->toHaveKeys(['id', 'name', 'next_btn_text', 'previous_btn_text'])
            ->and($result[array_search($breaks[0], $result, true) + 1]['id'])->toBe('heading_b');
    });

    it('keeps a requested multi-step form on one page when there is nothing to split', function () {
        $blocks = paginationQuestions(3);

        expect(FormPaginationPolicy::apply($blocks, 'multi-step form'))->toBe($blocks);
    });

    it('removes every page break when the author asked for one page', function () {
        $blocks = [...paginationQuestions(12), paginationBreak('1'), ...paginationQuestions(12, 13)];

        expect(FormPaginationPolicy::hasPageBreak(FormPaginationPolicy::apply($blocks, 'הכל בעמוד אחד')))->toBeFalse();
    });

    it('never paginates a focused form, which is already one question per step', function () {
        $blocks = [...paginationQuestions(12), paginationBreak('1'), ...paginationQuestions(12, 13)];

        expect(FormPaginationPolicy::hasPageBreak(
            FormPaginationPolicy::apply($blocks, 'טופס רב-שלבי', PresentationRules::MODE_FOCUSED)
        ))->toBeFalse();
    });
});

describe('generation', function () {
    function paginationPrompt(string $request, array $params = []): GenerateFormPrompt
    {
        $prompt = (new ReflectionClass(GenerateFormPrompt::class))->newInstanceWithoutConstructor();
        $prompt->formPrompt = $request;
        $prompt->params = $params;

        return $prompt;
    }

    function paginationBlueprint(int $questions, int $breakEvery): array
    {
        $properties = [['type' => 'nf-text', 'core' => ['name' => 'פתיח', 'ref' => 'intro'], 'content' => '<h1>טופס</h1>']];
        for ($i = 1; $i <= $questions; $i++) {
            $properties[] = ['type' => 'text', 'core' => ['name' => "שאלה {$i}", 'ref' => "q{$i}"]];
            if ($i % $breakEvery === 0 && $i < $questions) {
                $properties[] = ['type' => 'nf-page-break', 'core' => ['name' => 'המשך', 'ref' => "break_{$i}"]];
            }
        }

        return [
            'title' => 'טופס הרשמה',
            'submitted_text' => 'תודה! קיבלנו את הפרטים.',
            'submit_button_text' => 'הרשמה',
            'properties' => $properties,
        ];
    }

    it('turns a paginated draft of an ordinary form into one page', function () {
        $prompt = paginationPrompt('טופס הרשמה לחוג');
        $form = $prompt->processOutput(paginationBlueprint(9, 3));

        expect(array_column($form['properties'], 'type'))->not->toContain('nf-page-break')
            ->and(count($form['properties']))->toBe(10)
            ->and($prompt->sanitizer()->refMap())->not->toHaveKeys(['break_3', 'break_6'])
            ->and(array_column($prompt->sanitizer()->blocksForLogic(), 'ref'))->not->toContain('break_3');
    });

    it('keeps the pages of a draft the author asked to split', function () {
        $form = paginationPrompt('טופס הרשמה רב-שלבי לחוג')->processOutput(paginationBlueprint(9, 3));

        expect(count(array_keys(array_column($form['properties'], 'type'), 'nf-page-break')))->toBe(2);
    });

    it('tells the generator a single page is the default', function () {
        $compiled = (new class ('טופס יצירת קשר') extends GenerateFormPrompt {
            public function compiled(): string
            {
                return $this->buildPrompt();
            }
        })->compiled();

        expect($compiled)
            ->toContain('a single scrolling page is the default')
            ->toContain((string) FormPaginationPolicy::LONG_FORM_MIN_QUESTIONS)
            ->not->toContain('you can paginate it')
            ->not->toContain('{paginationGuidance}');
    });

    it('tells the generator to split when the author asked for steps', function () {
        $compiled = (new class ('טופס הרשמה שלב אחר שלב') extends GenerateFormPrompt {
            public function compiled(): string
            {
                return $this->buildPrompt();
            }
        })->compiled();

        expect($compiled)->toContain('explicitly asked for a form in steps/pages');
    });

    it('tells a focused-mode generator never to add page breaks', function () {
        $compiled = (new class ('טופס רב-שלבי', ['presentation_style' => 'focused']) extends GenerateFormPrompt {
            public function compiled(): string
            {
                return $this->buildPrompt();
            }
        })->compiled();

        expect($compiled)->toContain('focused mode already shows one question per step');
    });
});
