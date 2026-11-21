/**
 * @fileoverview Account, workspace and billing knowledge for the in-editor
 * assistant. Every customer-facing label is resolved by the manifest build.
 */
export const accountCapabilities = [
  // api/config/plans.php and PlanPolicy are the source for all tier allowances.
  {
    id: 'plan-and-usage',
    area: 'account',
    summary: {
      en: 'Owners can see their current plan, signed-document allowance, AI requests and storage from the billing and dashboard usage surfaces.',
      he: 'בעלי חשבון יכולים לראות את המסלול, מכסת המסמכים החתומים, בקשות ה-AI והאחסון במסכי החיוב והשימוש.',
    },
    asks: {
      he: [
        'איפה רואים כמה חתימות נשארו לי',
        'כמה בקשות AI יש במסלול שלי',
        'מה ההבדל בין המסלולים במכסות',
        'נגמרו לי החתימות מה קורה עכשיו',
        'איפה משדרגים מסלול',
        'כמה אחסון יש לי',
        'כמה שדות אפשר לשים בטופס חינמי',
      ],
      en: [
        'where can I see my plan usage',
        'how many signed documents do I have',
        'what happens when AI requests run out',
        'where do I upgrade',
      ],
    },
    keywords: {
      he: ['מסלול', 'מנוי', 'מכסה', 'חתימות', 'מסמכים חתומים', 'AI', 'אחסון', 'שדרוג', 'חינמי', 'לייט', 'בייסיק', 'פרו'],
      en: ['plan', 'billing', 'usage', 'quota', 'signed documents', 'AI requests', 'storage', 'upgrade'],
    },
    knowledge:
      'Plan usage is shown in the dashboard usage banner and in the user menu under {label:dashboard.user.billing}. '
      + 'That screen shows the current plan, {label:dashboard.plan_usage.signed_submissions}, AI request usage under account quotas, and each workspace\'s {label:dashboard.plan_usage.storage}. '
      + 'Signed documents per period: {label:plan_limits.plan_labels.free} 5 per calendar month, {label:plan_limits.plan_labels.lite} 25, {label:plan_limits.plan_labels.basic} 150, {label:plan_limits.plan_labels.pro} 500, {label:plan_limits.plan_labels.enterprise} unlimited; paid tiers count their billing period, not a separate calendar month. '
      + 'AI generations per month: Free 10, Lite 100, Basic 400, Pro 1,500, Unlimited unlimited. Free forms may hold 30 questions; paid tiers have no field cap. File upload size is 5MB / 10MB / 25MB / 50MB / 100MB, and workspace storage is 50MB / 500MB / 5GB / 20GB / unlimited. '
      + 'When signed documents are exhausted, signature forms can remain published but signing is paused: the notice uses {label:signed_allowance.exhausted_title_undated} and says {label:signed_allowance.consequence_undated}. When AI requests are exhausted, the AI surfaces show {label:ai_quota.exhausted_title} and {label:ai_quota.exhausted_cta}. Owners upgrade from the billing screen or the public pricing page.',
    location: {
      labelKeys: [
        'dashboard.user.billing',
        'dashboard.plan_usage.signed_submissions',
        'dashboard.plan_usage.storage',
        'plan_limits.plan_labels.free',
        'plan_limits.plan_labels.lite',
        'plan_limits.plan_labels.basic',
        'plan_limits.plan_labels.pro',
        'plan_limits.plan_labels.enterprise',
        'signed_allowance.exhausted_title_undated',
        'signed_allowance.consequence_undated',
        'ai_quota.exhausted_title',
        'ai_quota.exhausted_cta',
      ],
      files: [
        'api/config/plans.php',
        'api/app/Service/Plans/PlanPolicy.php',
        'client/components/users/settings/Billing.vue',
        'client/components/dashboard/PlanUsageBanner.vue',
        'client/components/dashboard/SignedAllowanceNotice.vue',
        'client/pages/pricing.vue',
      ],
    },
    see: ['signing-flow'],
  },

  // WorkspaceUserController and WorkspacePolicy enforce admin-only member changes.
  {
    id: 'team-members',
    area: 'account',
    summary: {
      en: 'Workspace admins can invite teammates from the members screen when the plan includes team invites; Basic and higher include it outside trials.',
      he: 'מנהלי סביבת עבודה יכולים להזמין חברים ממסך החברים כשהמסלול כולל הזמנות צוות; בייסיק ומעלה כוללים זאת מחוץ לתקופת ניסיון.',
    },
    asks: {
      he: [
        'איך אני מוסיף את המזכירה שלי כדי שתוכל לראות את התגובות',
        'אפשר לתת לעובד גישה לטפסים',
        'איך מוסיפים שותף לחשבון',
        'איך מזמינים עובד למערכת',
        'אפשר לתת למישהי גישה רק לקריאה',
        'למה אני לא מצליח להזמין חבר צוות',
        'איזה תפקידים יש בסביבת עבודה',
        'כמה חברי צוות כלולים במסלול',
        'האם חבר נוסף עולה כסף',
      ],
      en: [
        'how do I invite a teammate',
        'what roles can workspace members have',
        'why is inviting members locked',
        'are extra seats billed',
      ],
    },
    keywords: {
      he: ['חבר צוות', 'משתמשים', 'הרשאות', 'תפקיד', 'מנהל', 'קריאה בלבד', 'הזמנה', 'מושבים', 'חברים', 'מזכירה', 'עובד', 'עובדת', 'שותף', 'צוות', 'משתמש נוסף', 'גישה', 'הרשאות'],
      en: ['team', 'members', 'invite', 'roles', 'admin', 'readonly', 'seat', 'extra seats'],
    },
    knowledge:
      'Workspace members are managed from {label:dashboard.workspace.settings}, the {label:workspaces.settings.members.title} tab. Workspace admins click {label:workspaces.settings.members.invite}, enter an email and choose a role: {label:workspaces.invite_user.roles.user}, {label:workspaces.invite_user.roles.admin} or {label:workspaces.invite_user.roles.readonly}. '
      + '{label:workspaces.invite_user.roles.admin} can manage workspace settings and members; {label:workspaces.invite_user.roles.user} is a normal writable member; {label:workspaces.invite_user.roles.readonly} can view but the UI and policies block form/workspace mutations. '
      + 'Included seats: Free 1, Lite 1, Basic 3, Pro 10, Unlimited unlimited. On tiers with a finite bundle, active members above the included seats are billed as extra seats; pending invitations do not reserve a seat.',
    gates: [
      {
        feature: 'team_invites',
        closed:
          'Inviting workspace members comes with {label:plan_limits.plan_labels.basic} and above and is withheld during a trial. On this workspace the members screen shows {label:dashboard.workspace.upgrade_invite_title} instead of sending the invite.',
      },
    ],
    location: {
      labelKeys: [
        'dashboard.workspace.settings',
        'dashboard.workspace.upgrade_invite_title',
        'workspaces.settings.members.title',
        'workspaces.settings.members.invite',
        'workspaces.invite_user.roles.user',
        'workspaces.invite_user.roles.admin',
        'workspaces.invite_user.roles.readonly',
        'plan_limits.plan_labels.basic',
      ],
      files: [
        'client/components/workspaces/settings/Members.vue',
        'client/components/workspaces/settings/InviteUser.vue',
        'client/components/dashboard/WorkspaceDropdown.vue',
        'api/app/Http/Controllers/WorkspaceUserController.php',
        'api/app/Policies/WorkspacePolicy.php',
      ],
    },
    see: ['workspaces', 'billing-and-cancellation'],
  },

  // FormWorkspaceModal and FormController::updateWorkspace verify cross-workspace moves.
  {
    id: 'workspaces',
    area: 'account',
    summary: {
      en: 'A workspace groups forms, members, settings and billing usage; owners switch, create and sometimes move forms between workspaces from the dashboard.',
      he: 'סביבת עבודה מרכזת טפסים, חברים, הגדרות ושימוש; עוברים, יוצרים ולעיתים מעבירים אליה טפסים מהדשבורד.',
    },
    asks: {
      he: [
        'מה זה סביבת עבודה',
        'איך עוברים בין סביבות עבודה',
        'איך יוצרים סביבת עבודה חדשה',
        'כמה סביבות עבודה יש במסלול שלי',
        'אפשר להעביר טופס לסביבת עבודה אחרת',
        'למה חסום לי ליצור עוד סביבת עבודה',
      ],
      en: [
        'what is a workspace',
        'how do I switch workspaces',
        'how many workspaces can I create',
        'can I move a form to another workspace',
      ],
    },
    keywords: {
      he: ['סביבת עבודה', 'וורקספייס', 'workspace', 'החלפה', 'מעבר', 'העברת טופס', 'יצירה'],
      en: ['workspace', 'switch workspace', 'create workspace', 'move form', 'transfer form'],
    },
    knowledge:
      'A workspace holds forms, their responses, members and settings. '
      + 'The dashboard\'s workspace menu has {label:dashboard.workspace.switch}, {label:dashboard.workspace.settings} and {label:dashboard.workspace.create}. '
      + 'Free, Lite and Basic include one workspace; Pro and above have no limit, and on a plan at its limit creating one shows {label:dashboard.workspace.upgrade_create_title} '
      + 'A form can be moved to another workspace from the form page menu, in {ui:client/components/open/forms/components/FormWorkspaceModal.vue|העברת הטופס לסביבת עבודה אחרת}: {label:workspaces.form_workspace_modal.select}, then {label:workspaces.form_workspace_modal.change}; the owner has to be a member of the destination workspace.',
    location: {
      labelKeys: [
        'dashboard.workspace.switch',
        'dashboard.workspace.settings',
        'dashboard.workspace.create',
        'dashboard.workspace.upgrade_create_title',
        'workspaces.form_workspace_modal.current',
        'workspaces.form_workspace_modal.select',
        'workspaces.form_workspace_modal.change',
      ],
      files: [
        'client/components/dashboard/WorkspaceDropdown.vue',
        'client/components/workspaces/CreateWorkspaceModal.vue',
        'client/components/open/forms/components/FormWorkspaceModal.vue',
        'api/app/Http/Controllers/Forms/FormController.php',
        'api/app/Service/Plans/PlanPolicy.php',
      ],
    },
    see: ['team-members', 'plan-and-usage'],
  },

  // MCP is installation-gated by FORMY_MCP_ENABLED and exposes draft authoring only when the server reports it.
  {
    id: 'connect-ai-assistants',
    area: 'account',
    summary: {
      en: 'MCP connections let owners connect outside AI assistants to approved Formy data and actions when this installation has MCP enabled.',
      he: 'חיבורי MCP מאפשרים לחבר עוזרי AI חיצוניים לנתוני ופעולות Formy שאושרו, רק כשההתקנה מפעילה את MCP.',
    },
    asks: {
      he: [
        'איך מחברים את קלוד לפורמי',
        'אפשר לחבר ChatGPT לטפסים שלי',
        'מה זה MCP בהגדרות',
        'איך מנתקים עוזר AI',
        'האם Cursor יכול לקרוא את התגובות',
        'אפשר לתת לעוזר AI הרשאות רק לטופס מסוים',
      ],
      en: [
        'how do I connect Claude to Formy',
        'can ChatGPT access my forms',
        'what is MCP',
        'how do I disconnect an AI assistant',
      ],
    },
    keywords: {
      he: ['MCP', 'חיבורי AI', 'קלוד', 'Claude', 'ChatGPT', 'Cursor', 'VS Code', 'Claude Code', 'קופיילוט'],
      en: ['MCP', 'AI connections', 'Claude', 'ChatGPT', 'Cursor', 'VS Code', 'Claude Code', 'Copilot'],
    },
    knowledge:
      'MCP connections are managed in account settings under {label:mcp.settings_label}, then {label:mcp.manage_connections}. The connection page says the owner chooses exactly what each assistant may access, including workspaces, forms, fields and grants, and can later use {label:mcp.reduce_access} or {label:mcp.disconnect}. '
      + 'When an assistant connects, the consent screen opens on one read-only choice, {label:mcp.simple.level_structure} or {label:mcp.simple.level_responses}, over the forms the owner ticks or a whole workspace; nothing is granted until the owner clicks {label:mcp.approve_connection}, and {label:mcp.simple.advanced} opens the editor for single permissions, several workspaces and specific fields. '
      + 'The documented assistants are Claude, ChatGPT, Cursor, VS Code and Claude Code; any other assistant is refused when it tries to sign in. The in-app guide states that Claude custom connectors work on every Claude plan, with Free limited to one, and that after pasting the address the owner clicks Continue, keeps Claude\'s published identity as the OAuth client, and clicks Add. '
      + 'ChatGPT adds a custom MCP server only on the web, from Plugins, with no developer mode in the current flow; accounts that still show the older screens turn on developer mode under Settings, Apps, Advanced settings first. Full connections need a Business, Enterprise or Edu workspace (on Business only admins and owners add servers), Pro connects for reading only, and OpenAI does not list Plus or Free. Cursor, VS Code and Claude Code are desktop/developer tools. '
      + 'Current live ability is whatever the connection page reports: if draft authoring is not available, it shows the read-only intro and examples rather than promising draft creation. When it is available, the simple choices still grant reading only: for an assistant to create blank drafts and edit drafts, the owner opens {label:mcp.simple.advanced} and ticks {label:mcp.grants.forms_drafts_write} and {label:mcp.grants.operations_read}, and it never edits a form that is already published. Asking to publish or unpublish also needs {label:mcp.grants.forms_publish}, and the change waits for the owner\'s approval in Formy. Approving a connection is not approval for later publishing, deleting, exporting or sending; those operation approvals are separate when required.',
    gates: [
      {
        deployment: 'mcp',
        closed:
          'Connecting outside AI assistants is not switched on for this installation, so account settings do not show {label:mcp.settings_label}.',
      },
    ],
    location: {
      labelKeys: [
        'mcp.settings_label',
        'mcp.manage_connections',
        'mcp.reduce_access',
        'mcp.disconnect',
      ],
      files: [
        'client/components/users/settings/Modal.vue',
        'client/pages/settings/mcp/index.vue',
        'client/pages/settings/mcp/consent.vue',
        'client/components/mcp/McpSimpleConsent.vue',
        'client/components/mcp/McpConnectGuide.vue',
        'client/components/mcp/McpSettingsLink.vue',
        'api/config/mcp.php',
        'api/app/Http/Controllers/Mcp/McpConnectionController.php',
      ],
    },
    docs: 'features/connect-ai-assistants',
    see: ['api-tokens'],
  },

  // StudioAccess uses studio_workspace_access, not a plan feature or deployment switch.
  {
    id: 'document-studio',
    area: 'account',
    summary: {
      en: 'Document Studio is a selected-workspace pilot for printable PDF/DOC/DOCX libraries, not a normal plan feature yet.',
      he: 'סטודיו מסמכים הוא פיילוט לסביבות עבודה נבחרות לניהול ספריות PDF/DOC/DOCX להדפסה, לא יכולת מסלול רגילה עדיין.',
    },
    asks: {
      he: [
        'מה זה סטודיו מסמכים',
        'למה אין לי סטודיו במסך',
        'אפשר לערוך מסמכי PDF קיימים',
        'הסטודיו כלול במסלול שלי',
        'מי יכול לפתוח את Document Studio',
      ],
      en: [
        'what is Document Studio',
        'why do I not see the studio',
        'is Document Studio included in my plan',
        'who can access Document Studio',
      ],
    },
    keywords: {
      he: ['סטודיו מסמכים', 'Document Studio', 'PDF', 'DOCX', 'מסמכים להדפסה', 'ספריית מסמכים', 'פיילוט'],
      en: ['Document Studio', 'studio', 'PDF', 'DOCX', 'printable forms', 'pilot', 'document library'],
    },
    knowledge:
      'Document Studio ({label:studio.title}) is a pilot for libraries of printable documents — PDF, DOC and DOCX forms an organisation fills in, revises, reviews and exports as files. '
      + 'It is not part of any plan: Formy opens it for selected workspaces only. '
      + 'A workspace that has it sees {label:studio.title} in the dashboard; one that does not sees no entry, and opening a studio page directly shows {label:studio.access.denied_title} '
      + 'So do not send an owner to look for it: an owner who would like it for their documents can ask support.',
    location: {
      labelKeys: [
        'studio.title',
        'studio.access.denied_title',
      ],
      files: [
        'api/config/studio.php',
        'api/app/Service/Studio/StudioAccess.php',
        'api/app/Http/Middleware/EnsureDocumentStudioAccess.php',
        'api/app/Http/Controllers/Studio/StudioAccessController.php',
        'client/composables/studio/useStudioGate.js',
        'client/components/layouts/AppSidebar.vue',
      ],
    },
    docs: 'features/document-studio',
    see: ['workspaces'],
  },

  // useTokens.js mirrors the hard-coded token permissions and api-external.php shows signing-request use.
  {
    id: 'api-tokens',
    area: 'account',
    summary: {
      en: 'API access tokens are created from account settings, scoped by fixed permissions, and shown once for automation tools and signing requests.',
      he: 'טוקני API נוצרים מהגדרות החשבון, מוגבלים בהרשאות קבועות ומוצגים פעם אחת לשימוש באוטומציות ובבקשות חתימה.',
    },
    asks: {
      he: [
        'איפה יוצרים טוקן API',
        'איזה הרשאות יש לטוקן',
        'למה לא רואים שוב את הטוקן שיצרתי',
        'איך משתמשים בטוקן לשליחת בקשת חתימה',
        'אפשר לתת לטוקן רק קריאת טפסים',
        'זאפייר מבקש API token איפה זה',
      ],
      en: [
        'where do I create an API token',
        'what permissions can an API token have',
        'is the token shown again',
        'how do I use a token for signing requests',
      ],
    },
    keywords: {
      he: ['API', 'טוקן', 'אסימון', 'Access Token', 'הרשאות', 'זאפייר', 'Make', 'בקשת חתימה', 'אוטומציה'],
      en: ['API token', 'access token', 'permissions', 'abilities', 'Zapier', 'Make', 'signing request', 'automation'],
    },
    knowledge:
      'API tokens are created in the account settings, in the {ui:client/components/users/settings/AccessTokens.vue|גישה ל-API} tab, with {ui:client/components/users/settings/AccessTokens.vue|יצירת API Access Token חדש}: give the token a name and choose its {ui:client/components/users/settings/AccessTokenModal.vue|הרשאות}. '
      + 'The permissions on offer are {ui:client/composables/query/useTokens.js|ניהול אינטגרציות}, {ui:client/composables/query/useTokens.js|טפסים - קריאה}, {ui:client/composables/query/useTokens.js|טפסים - כתיבה}, {ui:client/composables/query/useTokens.js|סביבת עבודה - קריאה} and {ui:client/composables/query/useTokens.js|סביבת עבודה - כתיבה}. '
      + 'The token is shown once, when it is created, so it has to be copied then. '
      + 'The form\'s {label:forms.automation.api_title} section links straight to this screen with {label:forms.automation.token_link}, because the signing request needs a token with {ui:client/composables/query/useTokens.js|טפסים - כתיבה}. '
      + 'A token does not export or list responses. With {ui:client/composables/query/useTokens.js|ניהול אינטגרציות}, the external automation endpoints return only a form\'s newest response, '
      + 'or generated sample answers when it has none, as a sample for mapping fields; the responses themselves reach other systems through a webhook.',
    location: {
      labelKeys: [
        'forms.automation.token_link',
        'forms.automation.api_title',
      ],
      files: [
        'client/components/users/settings/AccessTokens.vue',
        'client/components/users/settings/AccessTokenModal.vue',
        'client/composables/query/useTokens.js',
        'client/components/pages/forms/show/FormAutomationReference.vue',
        'api/app/Http/Controllers/Settings/TokenController.php',
        'api/config/sanctum-routes.php',
        'api/routes/api-external.php',
      ],
    },
    see: ['connect-ai-assistants', 'signing-flow'],
  },

  // Billing.vue and CancelDialog.vue define the exact labels and cancellation consequence.
  {
    id: 'billing-and-cancellation',
    area: 'account',
    summary: {
      en: 'Owners manage plan changes, invoices, cancellation and deletion from user/workspace settings; cancellation keeps access until the paid period ends.',
      he: 'בעלי חשבון מנהלים שינוי מסלול, חשבוניות, ביטול ומחיקה מהגדרות המשתמש או סביבת העבודה; ביטול שומר גישה עד סוף התקופה ששולמה.',
    },
    asks: {
      he: [
        'איפה מבטלים מנוי',
        'איך מחליפים מסלול',
        'איפה מורידים חשבונית',
        'מה קורה אחרי ביטול מנוי',
        'איפה מוחקים חשבון',
        'איך מוחקים סביבת עבודה',
        'איפה מעדכנים אמצעי תשלום',
      ],
      en: [
        'where do I cancel my subscription',
        'how do I change plans',
        'where are invoices',
        'what happens after cancellation',
        'where do I delete my account or workspace',
      ],
    },
    keywords: {
      he: ['חיוב', 'מנוי', 'ביטול', 'חשבונית', 'תשלומים', 'אמצעי תשלום', 'מחיקת חשבון', 'מחיקת סביבת עבודה'],
      en: ['billing', 'subscription', 'cancel', 'invoice', 'payment method', 'delete account', 'delete workspace'],
    },
    knowledge:
      'Billing is reached from the user menu {label:dashboard.user.billing}. In that screen the owner sees {ui:client/components/users/settings/Billing.vue|המסלול הנוכחי}, can open {ui:client/components/users/settings/Billing.vue|שינוי מסלול} or {ui:client/components/users/settings/Billing.vue|בחירת מסלול}, and if the billing provider allows it, {ui:client/components/users/settings/Billing.vue|אמצעי תשלום ופרטי חיוב}. '
      + 'Invoices are in {ui:client/components/users/settings/Billing.vue|תשלומים וחשבוניות}; each invoice row may show {ui:client/components/users/settings/Billing.vue|הורדה}. Cancellation is {ui:client/components/users/settings/Billing.vue|ביטול המנוי}; the dialog says access is kept until the end of the paid period and then the account moves to the free plan, with no refund for the already-paid period. '
      + 'Account deletion is under user settings {ui:client/components/users/settings/Modal.vue|חשבון}, section {ui:client/components/users/settings/Account.vue|מחיקת חשבון}. Workspace deletion is in {label:dashboard.workspace.settings}, the {ui:client/components/workspaces/settings/Modal.vue|מידע} tab, under {label:workspaces.settings.information.delete_title}; it permanently removes the workspace and all forms in it.',
    location: {
      labelKeys: [
        'dashboard.user.billing',
        'dashboard.workspace.settings',
        'workspaces.settings.information.delete_title',
      ],
      files: [
        'client/components/users/settings/Billing.vue',
        'client/components/users/settings/billing/CancelDialog.vue',
        'client/components/users/settings/Modal.vue',
        'client/components/users/settings/Account.vue',
        'client/components/workspaces/settings/Modal.vue',
        'client/components/workspaces/settings/Information.vue',
      ],
    },
    see: ['plan-and-usage', 'workspaces'],
  },
]

export default accountCapabilities
