<?php

namespace App\Service\Forms;

use App\Models\Forms\Form;
use App\Models\User;
use App\Models\Workspace;

/**
 * Formy — creating a form from a document that has already been read.
 *
 * The last step of an archive import. {@see FormDocumentConverter} decides what
 * the form contains; this decides what kind of form it is, and that decision is
 * the whole difference between an import an organisation can run and one it
 * cannot.
 *
 * Imported forms are drafts. Six hundred documents arriving as live public
 * forms would publish an entire archive unreviewed, and — because a workspace's
 * plan caps how many forms may be *active* — would fail partway through on any
 * plan short of the largest. Drafts are exempt from that cap, so the import
 * completes, and nothing reaches the public until somebody has looked at it.
 */
class ImportedFormCreator
{
    public function __construct(private readonly FormDocumentConverter $converter)
    {
    }

    /**
     * @param  array  $document  A `ReadFormDocumentPrompt` result.
     * @param  string  $fileName  The uploaded file's name, used when the document
     *                            did not name itself.
     */
    public function create(Workspace $workspace, User $user, array $document, string $fileName = ''): Form
    {
        $converted = $this->converter->convert($document, $fileName);

        $form = app(FormDefinitionOperations::class)->create($user, $workspace, [
            'title' => $converted['title'],
            'description' => $converted['description'] !== '' ? $converted['description'] : null,
            'properties' => $converted['properties'],
            'visibility' => 'draft',
        ])['form'];

        app(DefaultOwnerNotification::class)->attach($form, $user);

        return $form;
    }
}
