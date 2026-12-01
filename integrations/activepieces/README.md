# Formy piece for Activepieces

An [Activepieces](https://www.activepieces.com) piece for [Formy](https://formy.co.il), the
Hebrew-first online form builder for Israeli businesses, with electronic signatures inside the form
and documents sent out for signature.

- **New Submission** (trigger) starts a flow when a Formy form receives a new submission.
- **List Workspaces**, **List Forms**, **Get Form Fields** and **Create Signing Request** (actions)
  read your forms and send a document for signature with answers already filled in. **Custom API
  Call** reaches any other route of Formy's API with the same connection.

**Status:** published on npm as `@formy-il/piece-formy`. It isn't in Activepieces' own pieces
directory yet, so a platform admin installs it as shown below.

## Installing

A platform admin installs it in Activepieces from **Platform Admin › Catalogue › Pieces › Install
Piece**, choosing npm and entering `@formy-il/piece-formy` and its version.

The same dialog also accepts the packed archive built from this directory (`npm run pack`, then
upload `artifacts/formy-il-piece-formy-<version>.tgz`) where Activepieces allows private pieces,
which its Community Edition does not.

## Connection

1. In Formy, open **Settings › API** and create a token
   ([step by step](https://formy.co.il/developers/api#tokens)). A token acts as the person who
   created it, in that person's workspaces only.
2. Give it these abilities (a new token has all of them unless you untick some):

   | Ability | Needed by |
   | --- | --- |
   | `workspaces-read` | The workspace and form lists |
   | `forms-read` | Forms, form fields, and reading a form's current version before a signing request |
   | `manage-integrations` | New Submission |
   | `forms-write` | Create Signing Request |

3. In Activepieces, add a **Formy** connection, paste the token into **API Token**, and keep
   **Base URL** at `https://formy.co.il/api`.

Activepieces checks the connection against `GET /external/validate`, which accepts any valid token.
A token that is missing an ability is accepted there and fails later, in the step that needs it.

## New Submission

Choose a **Workspace** and a **Form**.

- **Publishing the flow** subscribes it in Formy, and turning the flow off unsubscribes it.
- The subscription is an **Activepieces** connection on the form's **Integrations** tab in Formy,
  where it can be paused or deleted, and where its delivery history is kept. Its menu links back to
  the flow. Publishing the flow again switches a paused subscription back on.
- Formy sends each new submission **once**, with a 10-second timeout, and does not retry. A
  correction to a submission that already exists (an edit link, or an owner's fix) is **not** sent.
  A respondent sending a form that updates the record it matches is a new submission, and is sent.
- Formy sends only to a **public HTTPS** address. A self-hosted Activepieces needs
  `AP_FRONTEND_URL` set to its public HTTPS address, or publishing fails with "Formy only sends
  submissions to a public HTTPS address".
- **Testing the trigger** in the builder loads the form's latest submission from Formy, in the shape
  a delivery has, or generated answers if the form has none yet.

The output is Formy's delivery, plus `answers`:

```json
{
  "form_id": 12,
  "form_title": "Service agreement",
  "form_slug": "service-agreement",
  "submission_id": 345,
  "data": {
    "3f6c2a1e-8b4d-4c2f-9a71-1d2e3f4a5b6c": { "value": "Dana Cohen", "name": "Full name", "type": "text" },
    "8a1d4e2b-5c3f-4a6e-b7d8-9e0f1a2b3c4d": { "value": "dana@example.com", "name": "Email", "type": "email" }
  },
  "answers": {
    "Full name": "Dana Cohen",
    "Email": "dana@example.com"
  }
}
```

- `data` keys each answer by field ID, with the field's name and type. Formy also adds
  `edit_link`, `attribution` and `pdf_url` (and `pdf_base64`) when the form has them; see
  [the webhook payload](https://formy.co.il/developers/webhooks#payload).
- `answers` is added by this piece: the same answers keyed by field name, in the form's order. If
  two fields share a name, the second is keyed `"<name> (<field ID>)"`. Field names change when
  someone renames a field, so a mapping that must survive renames should use the field's
  `data › <field ID> › value`.

## Actions

| Action | What it does |
| --- | --- |
| List Workspaces | The workspaces the token's owner belongs to |
| List Forms | The forms in one workspace, each with its ID, title, slug, visibility and public URL |
| Get Form Fields | A form's fields: ID, name, type, and whether it is required or hidden. Layout blocks are left out |
| Create Signing Request | Sends a form to one person for signature, with answers already filled in |
| Custom API Call | Any other request to `https://formy.co.il/api`, authenticated with the connection |

**Create Signing Request**

- **Form** must have a signing round whose step takes its recipient from an email field. Formy
  writes **Signer Email** into that field and emails the signer a link.
- **Prefilled Answers** shows one input per field of the form. The signer sees what you fill in
  and cannot change it; the fields you leave empty are for the signer. Uploads, signatures,
  payments, passwords, calculations, grids, repeatable groups and scanner fields are not offered.
- Before sending, the piece reads the form's current version. If someone saves the form in
  between, Formy refuses with "The form changed in Formy while the document was being sent, so
  nothing was sent", and nothing is sent; run the step again.
- A document sent this way counts against the workspace's signed-document allowance exactly as
  one sent from Formy does, and Formy limits how many signing invitations a workspace sends in an
  hour.
- The output is the new submission: its `id`, `status`, `form_slug`, `email` and the `data` it
  holds.

## Example flow

[`examples/new-submission-to-signing-request.json`](examples/new-submission-to-signing-request.json)
is a flow template that sends a contract for signature whenever someone fills in a lead form.
Import it (**Automations › Import**), then choose the Formy connection, the lead form in **New
Submission**, and the contract form in **Create Signing Request**. **Signer Email** reads the lead
form's `answers › Email`; insert the trigger's other answers into **Prefilled Answers** with the
data selector.

![A flow with the Formy piece](docs/flow-builder.png)

## Errors

Formy's API answers in Hebrew, so the piece explains every refusal in English from its status and
code instead of passing Formy's message through. Each message ends with the HTTP status and what
to do.

| Message | What to do |
| --- | --- |
| Formy did not accept the API token | Check the token, or create a new one in Formy under Settings › API |
| The API token is not allowed to do this | Give the token the abilities above. A read-only workspace member cannot change forms |
| Formy could not find this form, or the token cannot see it | Check the form, and that the token's owner is a member of its workspace |
| Formy only sends submissions to a public HTTPS address | Set `AP_FRONTEND_URL` to a public HTTPS address |
| This form has no signing round, so there is nobody to send the document to | Add a signing step whose recipient comes from an email field |
| A step of the form's signing round has no address to send to | Give every signing step a recipient |
| A prefilled answer names a field that is not on this form, or holds a value the document cannot show | Remove the answer or change its value |
| The form changed in Formy while the document was being sent, so nothing was sent | Run the step again |
| This Formy workspace has used up its signed-document allowance | Upgrade the plan or wait for the allowance to renew |
| The workspace reached its hourly limit of signing invitations | Try again at the next hour |
| Too many requests to Formy | Formy accepts 60 automation requests a minute per user |
| Formy is not responding as expected | Try again in a few minutes, or contact support@formy.co.il |

## Compatibility

Tested on Activepieces 0.92.3. The piece declares `minimumSupportedRelease` 0.82.0.

## Building from source

Activepieces publishes every piece as one self-contained CommonJS bundle. Its framework stopped
being published to npm after `@activepieces/pieces-framework` 0.32.0, so this package builds
against 0.32.0 from npm and bundles it the way Activepieces' own CLI does (esbuild, `keepNames`):

```bash
npm ci
npm run typecheck
npm test          # unit tests (vitest + nock)
npm run build     # dist/: src/index.js, package.json, README.md, LICENSE, THIRD-PARTY-NOTICES.md
npm run pack      # artifacts/formy-il-piece-formy-<version>.tgz
```

The bundle inlines MIT and Apache-2.0 code from Activepieces and its dependencies;
`dist/THIRD-PARTY-NOTICES.md` lists every package inlined, with its licence. Inside the Formy
repository, the tests also check the routes and refusal codes the piece relies on against the API's
source; in a copy of this package on its own, those checks are skipped.

## Publishing

Publish under the npm organization `formy-il`, from a clean checkout, after the tests pass:

```bash
npm ci && npm test && npm run pack
npm publish ./dist --access public
```

Bump `version` in `package.json` and `CHANGELOG.md` for every release: Activepieces pins each flow
step to a piece version.

## License

[MIT](LICENSE). Copyright (c) 2026 CodePal.
