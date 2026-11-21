<?php

/**
 * Guards the two independent switches that decide whether raw SQL parameter
 * values reach Sentry.
 *
 * On a forms product those bindings are respondent answers, e-mail addresses,
 * phone numbers and national ID numbers, so shipping them contradicts
 * `send_default_pii => false`. Both keys are read from *different* config
 * arrays by different handlers, and the tracing one silently defaults to
 * `true` when omitted:
 *
 *   Sentry\Laravel\EventHandler:         $config['breadcrumbs']['sql_bindings'] ?? false
 *   Sentry\Laravel\Tracing\EventHandler: $config['sql_bindings']               ?? true
 *
 * so leaving either unset (or set to true) reopens the leak.
 */
describe('sentry PII configuration', function () {
    $config = require __DIR__ . '/../../config/sentry.php';

    it('does not promise to withhold PII while sending it', function () use ($config) {
        expect($config['send_default_pii'])->toBeFalse();
    });

    it('keeps SQL bindings out of breadcrumbs by default', function () use ($config) {
        expect($config['breadcrumbs']['sql_bindings'])->toBeFalse();
    });

    it('keeps SQL bindings out of tracing spans by default', function () use ($config) {
        // Must be present *and* false: the tracing handler defaults to true.
        expect($config['tracing'])->toHaveKey('sql_bindings');
        expect($config['tracing']['sql_bindings'])->toBeFalse();
    });

    it('still captures the statements themselves, which is what aids debugging', function () use ($config) {
        expect($config['breadcrumbs']['sql_queries'])->toBeTrue();
        expect($config['tracing']['sql_queries'])->toBeTrue();
    });

    it('never attaches request bodies, which hold the answers of every public submission', function () use ($config) {
        // Must be present: the SDK defaults to 'medium' (10 KB) for errors
        // and sampled transactions alike, whatever send_default_pii says.
        expect($config)->toHaveKey('max_request_body_size');
        expect($config['max_request_body_size'])->toBe('never');
    });
});
