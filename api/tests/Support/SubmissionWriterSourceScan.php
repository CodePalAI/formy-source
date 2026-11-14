<?php

namespace Tests\Support;

use RecursiveDirectoryIterator;
use RecursiveIteratorIterator;

final class SubmissionWriterSourceScan
{
    /** @return list<string> */
    public static function candidates(string $root): array
    {
        $paths = [];
        foreach (['api/app', 'api/database/seeders', 'scripts'] as $directory) {
            foreach (new RecursiveIteratorIterator(new RecursiveDirectoryIterator($root.'/'.$directory)) as $file) {
                if ($file->isFile() && $file->getExtension() === 'php'
                    && self::looksLikeWriter(file_get_contents($file->getPathname()))) {
                    $paths[] = substr($file->getPathname(), strlen($root) + 1);
                }
            }
        }
        sort($paths);

        return $paths;
    }

    public static function looksLikeWriter(string $source): bool
    {
        $code = implode('', array_map(
            fn ($token) => is_array($token)
                ? (in_array($token[0], [T_COMMENT, T_DOC_COMMENT], true) ? ' ' : $token[1])
                : $token,
            token_get_all($source),
        ));
        $response = preg_match('/\b(?:FormSubmission|FormSubmissionParticipant|SubmissionReadQuery|form_submissions|form_submission_participants)\b|->\s*(?:submissions|participants)\s*\(/i', $code);
        $write = preg_match('/(?:->|::)\s*(?:save(?:Quietly|OrFail)?|update(?:Quietly|OrFail|OrCreate|OrInsert)?|insert(?:GetId|Using|OrIgnore|OrIgnoreUsing)?|upsert|delete(?:Quietly|OrFail)?|forceDelete(?:Quietly)?|increment(?:Each)?|decrement(?:Each)?|truncate|create(?:Many|Quietly|OrFirst)?|firstOrCreate|restore|touch(?:Quietly)?|fill|forceFill|setAttribute|setRawAttributes|replicate)\s*\(/i', $code)
            || preg_match('/->(?:data|meta|status|routing_status|revision|submission_revision|evidence_chain_heads|is_signed)\s*=(?!=)/', $code)
            || preg_match('/\b(?:INSERT\s+INTO|UPDATE|DELETE\s+FROM|TRUNCATE)\s+["\']?(?:form_submissions|form_submission_participants)\b/i', $code);

        return (bool) ($response && $write);
    }
}
