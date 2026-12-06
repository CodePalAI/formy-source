# Fireberry platform facts (verified)

What Fireberry actually does, checked against the live product in the
founder's organization, not only its documentation. Where this file and the
docs disagree, this file wins until re-checked. Each fact says how it was
verified. SDK `@fireberry/sdk` 0.3.1, CLI `@fireberry/cli` 0.4.9.

## Components and surfaces

- After install, **only the side-menu icon appears**. A record component is
  added per object by an admin from "עריכת עמוד" (page editing); a
  global-menu page from "עוד ← עריכת תפריט". *(Platform check, 2026-10-18.)*
- The **side-menu iframe mounts on every Fireberry page load** and receives
  a `side-menu-state` event `{ isOpen }` on open and close. In Chrome on
  2026-10-18 it was 0×0 while closed; in Firefox on 2026-10-25 the app's
  size check judged it open at page load and fetched the card minutes
  before anyone opened Formy (the closed panel leaves the accessibility
  tree, so it is hidden, not unloaded). The shell now opens only on the
  host's event or once the frame intersects the viewport
  (`src/surfaces/side/visibility.ts`). *(Platform checks.)*
- The side panel opens from **its icon in Fireberry's top bar** (the left
  group in Hebrew, next to search and notifications). Fireberry floats a
  **round 36 px button over the panel's bottom-left corner**, 11 px in from
  both edges; the panel's dock keeps its last row above it. *(Firefox,
  2026-10-25.)*
- The side panel at width `M` is about **450×844**, full height, on the
  inline end (the left, in Hebrew). *(Platform check.)*
- `system.navigation.get()` returns `{ type: 'RECORD', objectType, path:
  '/app/record/<type>/<id>' }` on a card (other types: `VIEW`, `SETTINGS`),
  and `navigation` events carry the same shape: the side panel can follow
  the card being viewed. *(Platform check; spike diagnostics.)*
- Two record components (Account `objectType: 1`, Opportunity
  `objectType: 4`) **can share one build path**; `fireberry push` zips each.
  *(Registered `formy-fireberry-dev`, 2026-10-18.)*
- Manifest rules enforced by the CLI: record `height` ∈ S | M | L | XL and
  `iconName`, `iconColor`, `objectType` required; side-menu `width` ∈
  S | M | L and `iconName` required; global-menu `displayName`.
  *(CLI source, `dist/utils/components.utils.js`.)*

## Hosting and the browser

- Each component is served from its **own origin**,
  `https://1-<componentId>.apps.fireberry.com/`, at the root path (Vite
  `base: '/'` works), with no CSP or X-Frame-Options; the origin is stable
  across versions. Components do **not** share `localStorage`.
  *(Platform check.)* Formy's CORS therefore lists exact component origins,
  never `*.apps.fireberry.com`, which every other app shares.
- **Popups are allowed** (`window.open`); formy.co.il opens first-party,
  already signed in. Google sign-in / FedCM is **not** available in the
  frame. *(Platform check.)*
- The **Clipboard API is blocked** by the host's permissions policy;
  `document.execCommand('copy')` works. *(Platform check.)*
- `fireberry debug <componentId> localhost:<port>` makes Fireberry load the
  component from a local dev server inside the real CRM;
  `fireberry debug <componentId> --stop` restores the deployed build. Chrome
  asks for the Local Network Access permission for `app.fireberry.com`.
  *(Spike and `formy-fireberry-dev`, 2026-10-18.)* Firefox asks too, when the
  page first loads a component from localhost: "app.fireberry.com wants to
  access other apps and services on this device", Block / Allow, with
  "Remember my choice for this site". *(Firefox, 2026-10-25.)*
- A Fireberry session in Firefox ended twice in one morning (overnight, and
  again within about 40 minutes of signing in): plan physical sessions with
  the person who signs in at hand. *(2026-10-25.)*

## The SDK

- `REQUEST_CONTEXT` answers `{ recordId, objectType, userInfo: { fullName,
  id, organizationId, license }, permissions: { objects, features } }`.
  `license` is null for private apps. There is **no email and no signed
  identity**. *(Platform check; SDK source.)*
- The SDK posts to `'*'` and **checks no origin** on incoming messages.
  Formy installs a capture-phase guard in front of it. *(SDK source,
  `iframeMessageManager.js`.)*
- The user's email comes from a v3 query on object 9 (CrmUser):
  `emailaddress1`, `username`. *(Platform check.)*
- `record.storage` exists in the side panel but **throws there**; it works
  in record components. *(Platform check.)*
- `api.create('note', { notetext, objectid, objecttypecode })` from the
  side panel **does not create a note**: the panel's attempt on a sample
  Account failed while its field updates through `api.update` succeeded.
  Notes go over REST (below). *(Side panel of `formy-fireberry-dev`,
  Firefox, 2026-10-29.)*
- A v3 query answers either `data: [...]` or `data: { data: [...] }`.
  *(Spike diagnostics.)*
- Timing in production: init 92–133 ms; a current-user query about 132 ms;
  `getObjects` / `getFields` about 1 ms (cached by the host); `getField`
  160–300 ms each. *(Platform check.)*

## Data

- **Picklist labels** come back under the field name without `code`
  (`statuscode` → `status`, `isvalidforemailcode` → `isvalidforemail`) next
  to the stored number. **Lookup labels** come back as `<field>name`
  (`contacttid` → `contacttidname`), except the account lookup, whose label
  is `accountname`. *(v3 query on sample records, 2026-10-18.)*
- **Lookup traversal** works in v3 queries: `accountid_telephone1`,
  `accountid_emailaddress1` on an Opportunity. *(v3 query on the sample
  deal, 2026-10-18.)*
- `pcfsystemfield101` means different things per object: on Opportunity it
  is the deal total "סה״כ שווי עסקה" (number; `estimatedvalue` is labelled
  "ללא שימוש"); on Account it is "שותף מפנה" (a lookup). Fields are resolved
  by name, label and type, never by name alone. *(Metadata, 2026-10-18.)*
- Account has `needs` ("צרכים", textArea) and `description` ("תיאור").
  *(Metadata.)*
- Account `statuscode`: לקוח פעיל 2, לקוח לא פעיל 5, חדש 6, בתהליך 9,
  סגור 10. Opportunity statuses include 1, 2 ("מגע ראשוני"), 3, 6 (נמכר), 7.
  `isvalidforemailcode`: כן 1, לא 2. *(Metadata and queries.)*
- **Dates**: the SDK returns local Israel time with no zone
  (`2026-10-18T19:52:37`). The REST v3 query's `createdon` carries a `Z` but
  is Israel local time as well: a task created at 07:37:47Z read back as
  `2026-10-25T09:37:47.000Z`. Read only the date part of date fields, and
  never compare a v3 time with a real UTC instant. *(Spike; v3 query,
  2026-10-25.)*
- In query filters, `[` behaves as a LIKE wildcard; escape `[`, `%`, `_`
  in anything a person typed. *(Platform check.)*

## REST and tokens

- There is no OAuth, no app token and no install/uninstall webhook.
  Background writes need a user's API token in the `tokenid` header.
  *(Platform check.)*
- The CLI's token works as a REST `tokenid` for v3 queries and record
  calls, but `GET /api/record/crmuser/{id}` answers 401 with it; the v3
  `userid` operator identifies the token's owner. There is no REST call for
  the organization id. *(Platform check.)*
- **Notes**: `POST https://api.fireberry.com/api/record/note` with
  `{ notetext (HTML), objectid, objecttypecode }` creates a timeline note
  and answers `{ success: true, data: { Record: { noteid, … } } }`;
  `DELETE /api/record/note/{id}` removes it. *(Created and deleted one note
  on the sample Account, 2026-10-18.)*
- Files go to `POST /api/v2/record/{objectType}/{recordId}/files`
  (multipart `file`) with ASCII file names. *(Platform check.)*
- Rate limits: 100 calls a minute per organization; as few as 500 a day on
  Fireberry's Free plan. *(Fireberry documentation.)*

## Not yet verified physically

In Firefox the computer-use engine reached Fireberry's own page but not into
the cross-origin component frames on 2026-10-25; on 2026-10-29 clicks at
screenshot coordinates reached inside the side panel. In Chrome it reaches
inside them (2026-10-18). Firefox asks the local-network question again on
every page load while "Remember my choice" is unticked (2026-10-29).

The 2026-10-25 run verified the side panel opening on a card with the
recommended form and the customer's details in the depicted phone. The
2026-10-29 run (Firefox, `formy-fireberry-dev` in debug mode against a local
stack) verified the code sign-in, a send by copied link, the customer's
form and signature, and the side panel writing the answers into a sample
Account: empty fields filled, a different ID number held as a conflict and
kept, and a card without "(דוגמה)" refused by the development guard. These
remain:

- `record.storage.uploadFile` answer shape from a record component.
- The partitioned refresh cookie shared by three component origins inside
  `app.fireberry.com`, end to end against a deployed Formy API.
- A timeline note added over REST after a component wrote the answers
  (the REST call itself is verified above).
