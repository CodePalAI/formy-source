<?php

use App\Models\Email\EmailMessage;

/**
 * The category map decides whether an email can be suppressed, whether it is
 * tracked, and whether it carries an unsubscribe header. A class missing from
 * it silently falls back to transactional — which for marketing mail means
 * unsubscribes stop being honoured, quietly, with no error anywhere.
 *
 * So the map is asserted to be exhaustive rather than merely correct. Adding a
 * Mailable without classifying it fails here.
 */
function concreteMailClasses(): array
{
    $found = [];

    foreach (['Mail', 'Notifications'] as $dir) {
        $base = app_path($dir);

        if (! is_dir($base)) {
            continue;
        }

        $files = new RecursiveIteratorIterator(new RecursiveDirectoryIterator($base));

        foreach ($files as $file) {
            if ($file->isDir() || $file->getExtension() !== 'php') {
                continue;
            }

            $relative = substr($file->getPathname(), strlen(app_path() . DIRECTORY_SEPARATOR), -4);
            $class = 'App\\' . str_replace(DIRECTORY_SEPARATOR, '\\', $relative);

            if (! class_exists($class)) {
                continue;
            }

            $reflection = new ReflectionClass($class);

            if ($reflection->isAbstract() || $reflection->isInterface() || $reflection->isTrait()) {
                continue;
            }

            $isMail = $reflection->isSubclassOf(Illuminate\Mail\Mailable::class)
                || $reflection->isSubclassOf(Illuminate\Notifications\Notification::class);

            if ($isMail) {
                $found[] = $class;
            }
        }
    }

    sort($found);

    return $found;
}

it('classifies every mailable and notification in the app', function () {
    $unmapped = array_diff(concreteMailClasses(), array_keys(config('email.categories')));

    expect($unmapped)->toBe(
        [],
        'Add these to the `categories` map in config/email.php: ' . implode(', ', $unmapped),
    );
});

it('has no entries pointing at classes that no longer exist', function () {
    $stale = array_diff(array_keys(config('email.categories')), concreteMailClasses());

    expect($stale)->toBe(
        [],
        'Remove these from config/email.php: ' . implode(', ', $stale),
    );
});

it('only uses categories the ledger understands', function () {
    $invalid = array_diff(array_unique(array_values(config('email.categories'))), EmailMessage::CATEGORIES);

    expect($invalid)->toBe([], 'Unknown categories: ' . implode(', ', $invalid));
    expect(config('email.default_category'))->toBeIn(EmailMessage::CATEGORIES);
});
