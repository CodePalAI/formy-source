<?php

namespace App\Service\Mcp\Contracts;

/**
 * Application grants, not OAuth scopes or Sanctum abilities. None is implicit
 * in transport admission, and none is selected by default.
 */
enum Grant: string
{
    case ContextRead = 'context.read';
    case WorkspacesRead = 'workspaces.read';
    case WorkspacesCreate = 'workspaces.create';
    case WorkspacesOrganize = 'workspaces.organize';
    case WorkspacesFoldersDelete = 'workspaces.folders.delete';
    case WorkspacesSettings = 'workspaces.settings.manage';
    case WorkspacesMembersRead = 'workspaces.members.read';
    case WorkspacesMembersManage = 'workspaces.members.manage';
    case WorkspacesSecurity = 'workspaces.security.manage';
    case WorkspacesDelete = 'workspaces.delete';
    case FormsRead = 'forms.metadata.read';
    case FormsDraftsWrite = 'forms.drafts.write';
    case FormsPublish = 'forms.publish';
    case FormsLiveWrite = 'forms.live.write';
    case FormsHistoryRead = 'forms.history.read';
    case FormsHistoryRestore = 'forms.history.restore';
    case FormsImport = 'forms.import';
    case FormsBulkWrite = 'forms.bulk.write';
    case FormsLifecycle = 'forms.lifecycle.manage';
    case FormsDelete = 'forms.delete';
    case FormsPurge = 'forms.purge';
    case FormsSharingRead = 'forms.sharing.read';
    case FormsSharingWrite = 'forms.sharing.manage';
    case FormsPrivacy = 'forms.privacy.manage';
    case FormsCustomCode = 'forms.custom-code.manage';
    case TemplatesRead = 'templates.read';
    case TemplatesWrite = 'templates.manage';
    case TemplatesDelete = 'templates.delete';
    case SubmissionsRead = 'submissions.read';
    case SubmissionsWrite = 'submissions.manage';
    case SubmissionsAggregate = 'submissions.aggregate';
    case SubmissionsDelete = 'submissions.delete';
    case SensitiveDataRead = 'data.sensitive.read';
    case ArtifactsRead = 'artifacts.read';
    case ArtifactsCreate = 'artifacts.create';
    case ExportsCreate = 'data.export';
    case ContactsRead = 'contacts.read';
    case ContactsWrite = 'contacts.manage';
    case ContactsDelete = 'contacts.delete';
    case ContactsExport = 'contacts.export';
    case SendingPrepare = 'sending.prepare';
    case SendingDispatch = 'sending.dispatch';
    case SigningRead = 'signing.read';
    case SigningConfigure = 'signing.configure';
    case SigningManage = 'signing.manage';
    case SigningEvidence = 'signing.evidence.read';
    case IntegrationsRead = 'integrations.read';
    case IntegrationsConfigure = 'integrations.configure';
    case IntegrationsReplay = 'integrations.replay';
    case IntegrationsDelete = 'integrations.delete';
    case IntegrationDataDelete = 'integrations.data.delete';
    case IntegrationsCredentials = 'integrations.credentials.manage';
    case NotificationsConfigure = 'notifications.configure';
    case FinanceRead = 'finance.read';
    case FinanceIssue = 'finance.issue';
    case FinanceReconcile = 'finance.reconcile';
    case AuditRead = 'audit.read';
    case AuditExport = 'audit.export';
    case AccountRead = 'account.read';
    case AccountProfile = 'account.profile.manage';
    case AccountSecurity = 'account.security.manage';
    case CredentialsRead = 'account.credentials.read';
    case CredentialsManage = 'account.credentials.manage';
    case AccountDelete = 'account.delete';
    case BillingRead = 'billing.read';
    case BillingManage = 'billing.manage';
    case JobsRead = 'operations.read';
    case JobsCancel = 'operations.cancel';
    case JobsReconcile = 'operations.reconcile';
    case AiGenerate = 'authoring.assistance.use';
    case SupportSend = 'support.send';

    public function category(): string
    {
        return match ($this) {
            self::WorkspacesDelete, self::FormsDelete, self::FormsPurge,
            self::SubmissionsDelete, self::ContactsDelete, self::TemplatesDelete,
            self::AccountDelete, self::IntegrationsDelete, self::IntegrationDataDelete,
            self::WorkspacesFoldersDelete => 'destructive',
            self::WorkspacesCreate, self::WorkspacesSettings, self::WorkspacesMembersManage,
            self::WorkspacesSecurity, self::FormsPrivacy, self::FormsCustomCode,
            self::IntegrationsCredentials, self::AccountSecurity,
            self::CredentialsManage => 'administrative',
            self::FinanceIssue, self::FinanceReconcile, self::BillingManage => 'financial',
            self::SendingDispatch, self::SigningManage, self::IntegrationsConfigure,
            self::IntegrationsReplay, self::NotificationsConfigure,
            self::SupportSend => 'egress',
            self::SubmissionsRead, self::SubmissionsAggregate, self::SensitiveDataRead,
            self::ArtifactsRead, self::ExportsCreate, self::ContactsRead,
            self::ContactsExport, self::SigningEvidence, self::AuditRead,
            self::AuditExport, self::CredentialsRead, self::BillingRead,
            self::FinanceRead => 'disclosure',
            default => 'domain',
        };
    }

    public function defaultGranted(): bool
    {
        return false;
    }
}
