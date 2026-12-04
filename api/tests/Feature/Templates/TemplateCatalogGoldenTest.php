<?php

use App\Service\Templates\TemplateContentFiles;

/*
 * One local template and one owned template with a cover, read by the API's
 * reader here and by the client's in client/test/unit/template-catalog-golden.test.ts.
 * Both must turn them into the rows in rows.json, so the API serves what the
 * client's tests assert about the repository's templates.
 */
it('turns the golden content files into the golden rows', function () {
    $golden = base_path('../client/test/fixtures/template-catalog-golden');
    $files = new TemplateContentFiles($golden);
    $columns = TemplateContentFiles::LOCAL_RECORD_COLUMNS;
    $owned = array_map(function (string $slug) use ($files, $columns) {
        $record = $files->ownedRecord($slug);

        return array_combine($columns, array_map(fn (string $column) => $record[$column] ?? null, $columns));
    }, $files->ownedSlugs());
    $rows = [...$files->localCatalog(), ...$owned];
    usort($rows, fn (array $a, array $b) => strcmp($a['slug'], $b['slug']));

    expect($rows)->toBe(json_decode((string) file_get_contents("{$golden}/rows.json"), true, flags: JSON_THROW_ON_ERROR));
});
