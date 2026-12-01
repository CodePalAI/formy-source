<?php

use App\Services\Signature\SignerIdentityTokenSigner;
use App\Services\Signing\InvalidParticipantTokenException;
use App\Services\Signing\ParticipantTokenSigner;

/*
|--------------------------------------------------------------------------
| Signing configuration wiring
|--------------------------------------------------------------------------
|
| The signing-link secret is derived from APP_KEY so a fresh install works
| without extra env, exactly like the signer-identity secret. That
| convenience is only safe if the two derivations cannot collide, which is
| what these pin.
|
*/

it('derives a participant secret distinct from the identity secret', function () {
    // Same APP_KEY, different derivation. If these collided, an email
    // verification token for any form would verify as a signing link.
    expect(config('signing.participant_signing_secret'))
        ->toBeString()
        ->not->toBe('')
        ->not->toBe(config('signature.identity_signing_secret'));
});

it('refuses an identity token minted from the real identity secret', function () {
    $identityToken = SignerIdentityTokenSigner::fromConfig()->sign(1, 'manager@example.com');

    expect(fn () => ParticipantTokenSigner::fromConfig()->verify($identityToken))
        ->toThrow(InvalidParticipantTokenException::class);
});

it('builds a working signer from configuration', function () {
    $signer = ParticipantTokenSigner::fromConfig();
    $minted = $signer->mint(participantId: 3, submissionId: 9, revision: 0);

    expect($signer->verify($minted['token'])['pid'])->toBe(3);
});

it('defaults the link lifetime to two weeks', function () {
    // Long enough to survive a manager's holiday, short enough that a
    // forwarded link does not stay live indefinitely.
    expect(config('signing.participant_token_ttl_seconds'))->toBe(1209600);
});

it('caps reminders and revision cycles', function () {
    // Both caps exist to stop a loop that would otherwise run forever:
    // chasing someone indefinitely, and ping-ponging a document for changes.
    expect(config('signing.reminders.max_per_participant'))->toBeGreaterThan(0)
        ->and(config('signing.max_revision_cycles'))->toBeGreaterThan(0);
});

it('has no implicit evidence write secret but loads an explicit rotation keyring', function () {
    $original = \Illuminate\Support\Env::getRepository();
    $property = new ReflectionProperty(\Illuminate\Support\Env::class, 'repository');
    $env = \Dotenv\Repository\RepositoryBuilder::createWithNoAdapters()
        ->addAdapter(\Dotenv\Repository\Adapter\ArrayAdapter::class)
        ->make();
    $property->setValue(null, $env);

    try {
        $env->set('APP_KEY', 'application-key-does-not-enable-evidence-writes');
        $defaults = require config_path('signing.php');
        expect($defaults['evidence_secret'])->toBeNull()
            ->and($defaults['evidence_previous_secrets'])->toBe([]);

        $env->set('FORMY_SIGNING_EVIDENCE_SECRET', str_repeat('a', 32));
        $env->set('FORMY_SIGNING_EVIDENCE_PREVIOUS_SECRETS', str_repeat('b', 32) . ',' . str_repeat('c', 32));
        $explicit = require config_path('signing.php');
        expect($explicit['evidence_secret'])->toBe(str_repeat('a', 32))
            ->and($explicit['evidence_previous_secrets'])->toBe([str_repeat('b', 32), str_repeat('c', 32)]);
    } finally {
        $property->setValue(null, $original);
    }
});

it('provisions an independent production evidence key without overwriting operator rotations', function () {
    $secrets = file_get_contents(base_path('../infra/terraform/secrets.tf'));
    preg_match('/resource "random_password" "formy_signing_evidence_secret" \{(.*?)\n\}/s', $secrets, $random);
    preg_match('/resource "aws_secretsmanager_secret" "formy_signing_evidence_secret" \{(.*?)\n\}/s', $secrets, $container);
    preg_match('/resource "aws_secretsmanager_secret_version" "formy_signing_evidence_secret" \{(.*?)\n\}/s', $secrets, $version);

    expect($random)->toHaveKey(1)
        ->and($container)->toHaveKey(1)
        ->and($version)->toHaveKey(1);
    expect($random[1])->toContain('length  = 64')->toContain('special = false')
        ->and($container[1])->toContain('prevent_destroy = true')
        ->and($version[1])->toContain('current  = random_password.formy_signing_evidence_secret.result')
        ->toContain('previous = ""')
        ->toContain('version_stages = ["AWSCURRENT", "FORMY_EVIDENCE_BOOTSTRAP"]')
        ->toContain('ignore_changes = [secret_string, version_stages]')
        ->not->toContain('random_password.app_key')
        ->not->toContain('random_password.formy_pdf_signing_secret');
});

it('injects the same evidence keyring into API queue and scheduler but never the client', function () {
    $common = file_get_contents(base_path('../infra/terraform/service_common.tf'));
    $iam = file_get_contents(base_path('../infra/terraform/ecs.tf'));
    $client = file_get_contents(base_path('../infra/terraform/service_client.tf'));

    expect($common)
        ->toContain('{ name = "FORMY_SIGNING_EVIDENCE_SECRET", valueFrom = "${aws_secretsmanager_secret_version.formy_signing_evidence_secret.arn}:current::" }')
        ->toContain('{ name = "FORMY_SIGNING_EVIDENCE_PREVIOUS_SECRETS", valueFrom = "${aws_secretsmanager_secret_version.formy_signing_evidence_secret.arn}:previous::" }')
        ->toContain('local.required_api_secrets,')
        ->and($iam)->toContain('join(":", slice(split(":", secret.valueFrom), 0, 7))')
        ->and($client)->not->toContain('FORMY_SIGNING_EVIDENCE')
        ->not->toContain('formy_signing_evidence_secret');

    foreach (['service_api.tf', 'service_queue.tf', 'scheduler.tf'] as $file) {
        $task = file_get_contents(base_path('../infra/terraform/' . $file));
        expect($task)->toMatch('/secrets\s*=\s*local\.api_secrets/')
            ->toMatch('/depends_on\s*=\s*\[[^\]]*aws_iam_role_policy\.task_exec_secrets\b/');
    }
});
