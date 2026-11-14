<?php

return [
    'field_types' => ['client/data/blocks_types.json', 'api/app/Service/AI/Prompts/Form/FormFieldSchemas.php'],
    'field_operations' => ['api/app/Service/AI/Prompts/Form/FormChatOperationSchemas.php', 'api/app/Service/AI/FormChat/FormChatEditor.php'],
    'settings' => ['api/app/Service/AI/FormChat/FormSettingsCatalog.php', 'api/app/Http/Requests/UpdateFormRequest.php'],
    'notifications' => ['api/app/Service/AI/FormChat/FormNotificationCatalog.php', 'api/app/Service/AI/Prompts/Form/FormNotificationSchemas.php'],
    'repeaters' => ['api/app/Service/Forms/RepeaterSchema.php'],
    'logic' => ['api/app/Service/Forms/FormLogicConditionChecker.php', 'api/app/Service/Forms/FormLogicPropertyResolver.php'],
    'formulas' => ['api/app/Service/Forms/Computed/ArithmeticExpressionEvaluator.php', 'api/app/Service/Forms/Computed/FormulaValidator.php'],
    'presentation' => ['api/app/Service/AI/Prompts/Form/PresentationRules.php', 'client/data/blocks_types.json'],
    'entitlements' => ['api/config/plans.php', 'api/app/Service/Plans/PlanPolicy.php'],
    'integrations' => ['client/data/forms/integrations.json', 'api/app/Service/Forms/FormIntegrationGate.php'],
    'imports' => ['api/app/Service/Forms/Import/FormImportService.php', 'api/app/Service/FormImport/FormImportRegistry.php'],
    'privacy' => ['api/app/Service/Privacy/FormPrivacyPolicy.php', 'client/components/open/forms/components/form-components/FormPrivacySettings.vue'],
    'uploads' => ['api/app/Service/Storage/UploadSecurityService.php', 'api/config/opnform.php'],
    'send_modes' => ['api/app/Models/BulkSend.php', 'api/app/Http/Controllers/BulkSendController.php'],
    'contact_import' => ['api/app/Services/Contacts/ContactImporter.php'],
    'contact_bulk' => ['api/app/Http/Controllers/ContactController.php'],
    'form_bulk' => ['api/app/Http/Controllers/Forms/FormController.php'],
    'submission_exports' => ['api/app/Http/Requests/FormSubmissionExportRequest.php', 'api/app/Service/Forms/SubmissionExportWriter.php'],
    'pat_boundary' => ['api/config/sanctum-routes.php', 'api/app/Enums/AccessTokenAbility.php', 'api/app/Http/Middleware/AuthenticateWithJwtOrSanctum.php'],
];
