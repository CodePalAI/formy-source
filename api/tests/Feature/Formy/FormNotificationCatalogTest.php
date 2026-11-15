<?php

use App\Integrations\Handlers\EmailIntegration;
use App\Models\Forms\Form;
use App\Service\AI\FormChat\FormChatNotificationReader;
use App\Service\AI\FormChat\FormNotificationCatalog;
use App\Service\AI\HebrewUserCopyGuard;
use App\Service\AI\Prompts\Form\FormChatEditPrompt;
use App\Service\AI\Prompts\Form\FormNotificationBuilder;
use App\Service\AI\Prompts\Form\FormNotificationSchemas;
use App\Service\AI\Prompts\Form\GeneratedFormCapabilities;

/*
 * The notification catalog against everything outside it that has to agree.
 *
 * The catalog decides what the assistant may do to the emails a form sends.
 * Unlike a block edit, what it decides is written straight to the database and
 * survives the owner's undo — so every one of these is a guard on a failure the
 * owner would discover from the other end of an email, not in the editor.
 */

it('only writes payload keys the email integration itself stores', function () {
    // A key the catalog invents is written into the integration payload,
    // ignored by the handler, and silently absent from the email — with the
    // transcript reporting it as applied. The sidebar's own rules are the list
    // of what the payload may hold.
    $rules = array_keys(EmailIntegration::getValidationRules(new Form()));

    $mapped = [
        'recipients' => 'send_to',
        'email_field' => 'send_to',
        'reply_to_field' => 'reply_to',
    ];

    foreach (FormNotificationCatalog::spec() as $action => $descriptors) {
        if (in_array($action, [FormNotificationCatalog::ACTION_PAUSE, FormNotificationCatalog::ACTION_RESUME], true)) {
            continue;
        }

        foreach (array_keys($descriptors) as $key) {
            expect(in_array($mapped[$key] ?? $key, $rules, true))->toBeTrue(
                "{$action}.{$key} is not a key the email integration stores",
            );
        }
    }
});

it('gates on plan features the entitlement map actually carries', function () {
    // `GeneratedFormCapabilities::allows()` fails open on a key it was never
    // given, so a feature named here but absent from its map is a paid feature
    // handed to every free workspace — and handed out silently.
    $resolved = GeneratedFormCapabilities::featureKeys();

    foreach (FormNotificationCatalog::featureKeys() as $feature) {
        expect(in_array($feature, $resolved, true))->toBeTrue(
            "feature '{$feature}' is gated on but never resolved into generation_params",
        );
    }
});

it('gates the notification features on something every plan actually defines', function () {
    // A feature no plan declares reads false everywhere the gate is evaluated
    // honestly and true everywhere it fails open, which is the worst of both:
    // the capability is withheld from the accounts that paid for it and handed
    // to the ones that did not.
    foreach (array_keys(config('plans.tiers')) as $tier) {
        foreach (FormNotificationCatalog::featureKeys() as $feature) {
            expect(array_key_exists($feature, config("plans.tiers.{$tier}.features") ?? []))->toBeTrue(
                "feature '{$feature}' is not defined on the {$tier} plan, so its gate cannot be evaluated",
            );
        }
    }
});

it('offers pause and resume exactly the audiences the reader can classify', function () {
    // Pause resolves a target to a role and asks the applier for that row. A
    // target the reader never produces is a target that can only ever report
    // "there is no such notification".
    $classifiable = [FormNotificationCatalog::ROLE_OWNER, FormNotificationCatalog::ROLE_RESPONDENT];

    expect(FormChatNotificationReader::roleFor('someone@example.com'))->toBe(FormNotificationCatalog::ROLE_OWNER)
        ->and(FormChatNotificationReader::roleFor(FormNotificationBuilder::mention('abc', 'אימייל')))
        ->toBe(FormNotificationCatalog::ROLE_RESPONDENT);

    foreach ([FormNotificationCatalog::ACTION_PAUSE, FormNotificationCatalog::ACTION_RESUME] as $action) {
        $values = FormNotificationCatalog::descriptor($action, 'target')['values'];

        expect(array_diff($values, [...$classifiable, FormNotificationCatalog::ROLE_ALL]))->toBe(
            [],
            "{$action} offers a target no notification can ever resolve to",
        );
    }
});

it('classifies a mention exactly the way delivery does', function () {
    // Role is the only thing standing between "reword my notification" and
    // "create a second one". If these two tests of the same string ever
    // disagree, the assistant edits a row the mailer treats as something else.
    $mention = FormNotificationBuilder::mention('field-1', 'אימייל');

    expect(EmailIntegration::containsMention($mention))->toBeTrue()
        ->and(FormChatNotificationReader::roleFor($mention))->toBe(FormNotificationCatalog::ROLE_RESPONDENT)
        ->and(EmailIntegration::containsMention('a@b.com'))->toBeFalse();
});

it('routes every piece of notification copy through the Hebrew guard', function () {
    // An English subject line is a Hebrew form sending an English email, and
    // unlike a stray English button label it reaches somebody outside the
    // workspace. The guard only inspects keys it knows by name.
    $copyKinds = ['text', 'rich'];

    foreach (FormNotificationCatalog::spec() as $action => $descriptors) {
        foreach ($descriptors as $key => $descriptor) {
            if (! in_array($descriptor['kind'], $copyKinds, true)) {
                continue;
            }

            expect(HebrewUserCopyGuard::isUserCopyKey($key))->toBeTrue(
                "{$action}.{$key} is user-facing copy the Hebrew guard never inspects",
            );
        }
    }
});

it('describes every action it offers in the schema', function () {
    foreach (FormNotificationSchemas::operations() as $operation) {
        expect($operation['description'])->not->toBe('', 'every operation needs a description')
            ->and($operation['additionalProperties'])->toBeFalse()
            ->and($operation['required'])->toEqualCanonicalizing(array_keys($operation['properties']));
    }
});

it('withholds the whole capability from a form that has not been saved', function () {
    // There is no form row to hang an integration off, so offering the actions
    // would produce a turn that can only ever refuse them — and a refusal the
    // owner reads as a defect rather than as "save it first".
    expect(FormChatEditPrompt::allowedNotificationActions([]))->toBe([])
        ->and(FormChatEditPrompt::allowedNotificationActions(['form_saved' => true]))
        ->toEqualCanonicalizing(FormNotificationCatalog::actions())
        ->and(FormNotificationSchemas::schema([]))->toBeNull();
});
