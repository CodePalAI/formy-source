<?php

use App\Http\Controllers\Forms\FormStatsController;
use App\Integrations\Handlers\WebhookIntegration;
use App\Rules\OneEmailPerLine;
use App\Rules\InputMaskRule;
use App\Rules\PropertyValidators\LogicPropertyValidator;
use App\Rules\PropertyValidators\SelectOptionsPropertyValidator;
use App\Rules\PropertyValidators\TypePropertyValidator;
use App\Rules\ValidUrl;
use App\Models\Forms\Form;
use App\Service\Auth\NativeOAuthNamespace;
use App\Service\Auth\OAuthAuthenticationProvenance;
use App\Service\Forms\FormSubmissionFormatter;
use App\Service\OAuth\OAuthBrowserBinding;
use App\Service\OAuth\OAuthContextService;
use App\Service\OAuth\OAuthFlowOrchestrator;
use App\Service\OAuth\OAuthInviteService;
use App\Service\OAuth\OAuthProviderService;
use App\Service\OAuth\OAuthUserDataService;
use App\Service\OAuth\OAuthUserService;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Validator;
use Illuminate\Validation\ValidationException;

function makeOAuthFlowOrchestratorForLocalizationFeatureTest(
    ?OAuthContextService $contextService = null,
    ?OAuthUserDataService $userDataService = null,
): OAuthFlowOrchestrator {
    return new OAuthFlowOrchestrator(
        $contextService ?? Mockery::mock(OAuthContextService::class),
        Mockery::mock(OAuthInviteService::class),
        $userDataService ?? Mockery::mock(OAuthUserDataService::class),
        Mockery::mock(OAuthUserService::class),
        Mockery::mock(OAuthProviderService::class),
        app(NativeOAuthNamespace::class),
        app(OAuthAuthenticationProvenance::class),
        app(OAuthBrowserBinding::class),
    );
}

beforeEach(function () {
    $this->app->setLocale('he');
    $this->app->setFallbackLocale('he');
});

it('returns Hebrew form copy_prefix', function () {
    expect(trans('messages.form.copy_prefix'))->toBe('עותק של ');
});

it('ValidUrl returns Hebrew message via validation.url', function () {
    $rule = new ValidUrl();
    $error = null;
    $rule->validate('webhook_url', 'not a url', function ($message) use (&$error) {
        $error = $message;
    });
    expect($error)->not->toBeNull();
    // Reuses Laravel's built-in Hebrew URL message and translated attribute label.
    expect($error)->toContain('כתובת Webhook');
    // No English leakage.
    expect($error)->not->toContain('format is invalid');
});

it('validation summaries and attribute names remain fully Hebrew', function () {
    $validator = Validator::make([], [
        'workspace_id' => ['required'],
        'date_from' => ['required'],
        'reported_url' => ['required'],
    ]);

    expect($validator->fails())->toBeTrue();

    $message = (new ValidationException($validator))->getMessage();

    expect($message)->toContain('סביבת עבודה');
    expect($message)->toContain('ועוד 2 שגיאות');
    expect($message)->not->toContain('workspace id');
    expect($message)->not->toContain('more errors');
});

it('OneEmailPerLine returns Hebrew message', function () {
    $rule = new OneEmailPerLine();
    $error = null;
    $rule->validate('emails', "valid@example.com\nnope", function ($message) use (&$error) {
        $error = $message;
    });
    expect($error)->toBe('יש להזין כתובת מייל אחת תקינה בכל שורה.');
});

it('InputMaskRule returns Hebrew messages when the feature is enabled', function () {
    $message = null;

    (new InputMaskRule('999'))->validate('value', 'abc', function ($error) use (&$message) {
        $message = $error;
    });

    expect($message)->toBe('הערך אינו תואם לפורמט הנדרש: 999');
});

it('export request returns Hebrew invalid_columns message', function () {
    $validator = Validator::make(
        ['columns' => ['bad-col' => true]],
        [
            'columns' => [
                'required',
                'array',
                function ($attribute, $value, $fail) {
                    $invalid = array_keys($value);
                    $fail(trans('validation.custom.export.invalid_columns', [
                        'columns' => implode(', ', $invalid),
                    ]));
                },
            ],
        ],
    );
    expect($validator->fails())->toBeTrue();
    $messages = $validator->errors()->get('columns');
    expect($messages[0])->toBe('העמודות מכילות ערכים לא תקינים: bad-col');
});

it('webhook header validation messages are Hebrew', function () {
    $rules = WebhookIntegration::getValidationRules(null);
    $validator = Validator::make([
        'webhook_url' => 'https://example.com',
        'webhook_headers' => array_fill(0, 11, 'value'),
    ], $rules);
    expect($validator->fails())->toBeTrue();
    $message = $validator->errors()->first('webhook_headers');
    expect($message)->toBe('מותר להגדיר עד 10 כותרות מותאמות אישית.');

    // Blocked header
    $validator = Validator::make([
        'webhook_url' => 'https://example.com',
        'webhook_headers' => ['Authorization' => 'secret'],
    ], $rules);
    expect($validator->fails())->toBeTrue();
    $message = $validator->errors()->first('webhook_headers');
    expect($message)->toContain('Authorization');
    expect($message)->toContain('מסיבות אבטחה');
});

it('TypePropertyValidator returns Hebrew field-type errors naming the editor label', function () {
    $validator = new TypePropertyValidator();
    $errors = $validator->validate([
        'type' => 'text',
        'multi_lines' => 'not-a-bool',
    ], 0, []);
    expect($errors)->toHaveKey('multi_lines');
    // The message reaches the author-facing save-error modal, so it names the
    // control as the editor labels it, not the property key.
    expect($errors['multi_lines'])->toBe('השדה טקסט מרובה שורות חייב להיות בוליאני.');
});

it('falls back to the raw property key when no editor label is mapped', function () {
    expect(\App\Rules\PropertyValidators\PropertyFieldLabel::for('not_a_real_property'))
        ->toBe('not_a_real_property');
});

it('LogicPropertyValidator returns Hebrew condition error', function () {
    $validator = new LogicPropertyValidator();
    $errors = $validator->validate([
        'name' => 'שדה לדוגמה',
        'type' => 'text',
        'logic' => [
            'conditions' => [
                'operatorIdentifier' => 'and',
                'children' => [
                    [
                        'identifier' => 'cond-1',
                        'value' => [
                            'property_meta' => ['type' => 'text'],
                            // operator missing
                        ],
                    ],
                ],
            ],
            'actions' => ['hide-block'],
        ],
    ], 0, []);
    expect($errors)->toHaveKey('logic');
    expect($errors['logic'])->toContain('תנאי הלוגיקה של השדה שדה לדוגמה אינם שלמים.');
    expect($errors['logic'])->toContain('חסר אופרטור');
});

it('custom property validators never emit English fallbacks', function () {
    $selectValidator = new SelectOptionsPropertyValidator();
    $selectErrors = $selectValidator->validate([
        'type' => 'select',
        'option_display_mode' => 'image_only',
        'select' => [
            'options' => [
                ['name' => '', 'id' => '', 'image' => 'not-a-url'],
            ],
        ],
    ], 0, []);

    expect($selectErrors['select.options.0.name'])->toBe('לכל אפשרות חייב להיות שם.');
    expect($selectErrors['select.options.0.id'])->toBe('לכל אפשרות חייב להיות מזהה.');
    expect($selectErrors['select.options.0.image'])->toBe('תמונת האפשרות חייבת להיות כתובת URL תקינה.');

    $logicErrors = (new LogicPropertyValidator())->validate([
        'type' => 'text',
        'logic' => [
            'conditions' => [
                'operatorIdentifier' => 'and',
                'children' => [[
                    'identifier' => 'condition-without-operator',
                    'value' => ['property_meta' => ['type' => 'text']],
                ]],
            ],
            'actions' => ['hide-block'],
        ],
    ], 0, []);

    expect($logicErrors['logic'])->toContain('שדה ללא שם');
    expect($logicErrors['logic'])->not->toContain('Unknown');
});

it('form stats localize Direct and Unknown sentinels', function () {
    $controller = new FormStatsController();
    $reflection = new ReflectionClass($controller);
    $method = $reflection->getMethod('localizeUnknownMetaStats');
    $method->setAccessible(true);

    $localized = $method->invoke($controller, [
        'source' => [
            '__direct__' => 5,
            '__unknown__' => 2,
            'Direct' => 3,
            'Unknown' => 1,
            'Google' => 7,
        ],
        'country' => [
            '__unknown__' => 4,
            'United States' => 9,
        ],
    ]);

    // __direct__ and legacy 'Direct' merge into the Hebrew label.
    expect($localized['source'])->toHaveKey('גישה ישירה');
    expect($localized['source']['גישה ישירה'])->toBe(8);
    expect($localized['source'])->toHaveKey('לא ידוע');
    expect($localized['source']['לא ידוע'])->toBe(3);
    // Brand names pass through untouched.
    expect($localized['source'])->toHaveKey('Google');
    expect($localized['source']['Google'])->toBe(7);
    expect($localized['country'])->toHaveKey('לא ידוע');
    expect($localized['country']['לא ידוע'])->toBe(4);
    expect($localized['country'])->toHaveKey('United States');
});

it('OAuth abort messages are Hebrew', function () {
    // Direct trans() coverage — exercises the keys used by abort() in OAuth services.
    expect(trans('messages.oauth.authentication_changed'))->toBe('ניסיון ההתחברות הזה אינו תקף עוד. יש להתחיל מחדש.');
    expect(trans('messages.oauth.registration_not_allowed'))->toBe('הרשמת משתמשים חדשים אינה מאופשרת.');
    expect(trans('messages.oauth.context_expired'))->toBe('תוקף ההתחברות פג. נסו שוב.');
    expect(trans('messages.oauth.invite_token_invalid'))->toBe('אסימון ההזמנה אינו תקין.');
    expect(trans('messages.oauth.invite_token_expired'))->toBe('תוקף ההזמנה פג.');
    expect(trans('messages.oauth.invite_email_mismatch', ['email' => 'a@b.co.il']))
        ->toBe('יש להתחבר עם כתובת המייל שאליה נשלחה ההזמנה: a@b.co.il');
    expect(trans('messages.oauth.invalid_provider', ['provider' => 'foo']))
        ->toBe('ספק ההתחברות אינו תקין: foo');
    expect(trans('messages.oauth.integration_requires_auth'))->toBe('האינטגרציה דורשת התחברות.');
    expect(trans('messages.oauth.no_widget_auth'))->toBe('ספק ההתחברות הזה אינו תומך בהתחברות דרך וידגט.');
    expect(trans('messages.oauth.missing_required_field', ['field' => 'name']))
        ->toBe('חסר שדה חובה: name');
    expect(trans('messages.oauth.unsupported_intent'))->toBe('ספק ההתחברות הזה אינו תומך בבקשה הזו.');
});

it('OAuth callback JSON errors are Hebrew', function () {
    $invalidProviderResponse = makeOAuthFlowOrchestratorForLocalizationFeatureTest()
        ->processCallback('invalid-provider', []);

    expect($invalidProviderResponse->getStatusCode())->toBe(400);
    expect($invalidProviderResponse->getData(true)['error'])->toBe('ספק ההתחברות אינו תקין: invalid-provider');

    $contextService = Mockery::mock(OAuthContextService::class);
    $contextService->shouldReceive('getContext')->once()->with('expired-state')->andReturn(null);

    $userDataService = Mockery::mock(OAuthUserDataService::class);
    $userDataService->shouldNotReceive('extractFromRedirect');

    $expiredContextResponse = makeOAuthFlowOrchestratorForLocalizationFeatureTest($contextService, $userDataService)
        ->processCallback('google', ['state' => 'expired-state', 'code' => 'auth-code']);

    expect($expiredContextResponse->getStatusCode())->toBe(419);
    expect($expiredContextResponse->getData(true)['error'])->toBe('תוקף ההתחברות פג. נסו שוב.');
});

it('OAuth callback without an authorization code is a localized 400', function () {
    $userDataService = Mockery::mock(OAuthUserDataService::class);
    $userDataService->shouldNotReceive('extractFromRedirect');

    $response = makeOAuthFlowOrchestratorForLocalizationFeatureTest(null, $userDataService)
        ->processCallback('google', []);

    expect($response->getStatusCode())->toBe(400);
    expect($response->getData(true)['error'])->toBe('לא הצלחנו להשלים את ההתחברות מול הספק. נסו שוב.');
});

it('OAuth widget callback JSON errors are Hebrew', function () {
    $response = makeOAuthFlowOrchestratorForLocalizationFeatureTest()
        ->processWidgetCallback('invalid-provider', Request::create('/oauth/widget', 'POST'));

    expect($response->getStatusCode())->toBe(400);
    expect($response->getData(true)['error'])->toBe('ספק ההתחברות אינו תקין: invalid-provider');
});

it('form submission export messages are Hebrew', function () {
    expect(trans('messages.form_submission.export_empty'))->toBe('אין תגובות לייצוא.');
    expect(trans('messages.form_submission.export_generating'))->toBe('מכינים את קובץ הייצוא...');
    expect(trans('messages.form_submission.export_failed'))->toBe('לא הצלחנו להכין את קובץ הייצוא. נסו שוב בעוד רגע.');
    expect(trans('messages.form_submission.status_in_progress'))->toBe('בתהליך');
    expect(trans('messages.form_submission.status_completed'))->toBe('הושלם');
});

it('formats human dates with Hebrew locale and string-valued time settings', function () {
    $dateValue = '2026-07-22T13:05:00+00:00';
    $baseField = [
        'id' => 'date-field',
        'name' => 'תאריך',
        'type' => 'date',
        'date_format' => 'dd/MM/yyyy',
        'with_time' => true,
    ];

    $format = function (string $timeFormat) use ($baseField, $dateValue): string {
        $form = new Form();
        $form->properties = [[...$baseField, 'time_format' => $timeFormat]];

        return (new FormSubmissionFormatter($form, ['date-field' => $dateValue]))
            ->getFieldsWithValue()[0]['value'];
    };

    expect($format('24'))->toBe('22/07/2026 13:05')
        ->and($format('12'))->toContain('אחרי הצהריים')
        ->and($format('12'))->not->toContain('AM')
        ->and($format('12'))->not->toContain('PM');
});

it('labels removed export fields in Hebrew', function () {
    $form = new Form();
    $form->properties = [];
    $form->removed_properties = [[
        'id' => 'old-field',
        'name' => 'שדה ישן',
        'type' => 'text',
    ]];

    $formatted = (new FormSubmissionFormatter($form, ['old-field' => 'ערך']))
        ->showRemovedFields()
        ->getCleanKeyValue();

    expect(array_key_first($formatted))->toBe('שדה ישן (נמחק) (old-field)');
});
