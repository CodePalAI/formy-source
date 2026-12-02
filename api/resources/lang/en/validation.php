<?php

return [

    /*
    |--------------------------------------------------------------------------
    | Validation Language Lines
    |--------------------------------------------------------------------------
    |
    | The following language lines contain the default error messages used by
    | the validator class. Some of these rules have multiple versions such
    | as the size rules. Feel free to tweak each of these messages here.
    |
    */

    'accepted' => 'The :attribute must be accepted.',
    'active_url' => 'The :attribute is not a valid URL.',
    'after' => 'The :attribute must be a date after :date.',
    'after_or_equal' => 'The :attribute must be a date after or equal to :date.',
    'alpha' => 'The :attribute may only contain letters.',
    'alpha_dash' => 'The :attribute may only contain letters, numbers, dashes and underscores.',
    'alpha_num' => 'The :attribute may only contain letters and numbers.',
    'array' => 'The :attribute must be an array.',
    'before' => 'The :attribute must be a date before :date.',
    'before_or_equal' => 'The :attribute must be a date before or equal to :date.',
    'between' => [
        'numeric' => 'The :attribute must be between :min and :max.',
        'file' => 'The :attribute must be between :min and :max kilobytes.',
        'string' => 'The :attribute must be between :min and :max characters.',
        'array' => 'The :attribute must have between :min and :max items.',
    ],
    'boolean' => 'The :attribute field must be true or false.',
    'confirmed' => 'The :attribute confirmation does not match.',
    'date' => 'The :attribute is not a valid date.',
    'date_equals' => 'The :attribute must be a date equal to :date.',
    'date_format' => 'The :attribute does not match the format :format.',
    'different' => 'The :attribute and :other must be different.',
    'digits' => 'The :attribute must be :digits digits.',
    'digits_between' => 'The :attribute must be between :min and :max digits.',
    'dimensions' => 'The :attribute has invalid image dimensions.',
    'distinct' => 'The :attribute field has a duplicate value.',
    'email' => 'The :attribute must be a valid email address.',
    'indisposable' => 'Disposable email addresses are not allowed.',
    'ends_with' => 'The :attribute must end with one of the following: :values.',
    'exists' => 'The selected :attribute is invalid.',
    'file' => 'The :attribute must be a file.',
    'filled' => 'The :attribute field must have a value.',
    'gt' => [
        'numeric' => 'The :attribute must be greater than :value.',
        'file' => 'The :attribute must be greater than :value kilobytes.',
        'string' => 'The :attribute must be greater than :value characters.',
        'array' => 'The :attribute must have more than :value items.',
    ],
    'gte' => [
        'numeric' => 'The :attribute must be greater than or equal :value.',
        'file' => 'The :attribute must be greater than or equal :value kilobytes.',
        'string' => 'The :attribute must be greater than or equal :value characters.',
        'array' => 'The :attribute must have :value items or more.',
    ],
    'image' => 'The :attribute must be an image.',
    'in' => 'The selected :attribute is invalid.',
    'in_array' => 'The :attribute field does not exist in :other.',
    'integer' => 'The :attribute must be an integer.',
    'ip' => 'The :attribute must be a valid IP address.',
    'ipv4' => 'The :attribute must be a valid IPv4 address.',
    'ipv6' => 'The :attribute must be a valid IPv6 address.',
    'json' => 'The :attribute must be a valid JSON string.',
    'lt' => [
        'numeric' => 'The :attribute must be less than :value.',
        'file' => 'The :attribute must be less than :value kilobytes.',
        'string' => 'The :attribute must be less than :value characters.',
        'array' => 'The :attribute must have less than :value items.',
    ],
    'lte' => [
        'numeric' => 'The :attribute must be less than or equal :value.',
        'file' => 'The :attribute must be less than or equal :value kilobytes.',
        'string' => 'The :attribute must be less than or equal :value characters.',
        'array' => 'The :attribute must not have more than :value items.',
    ],
    'max' => [
        'numeric' => 'The :attribute may not be greater than :max.',
        'file' => 'The :attribute may not be greater than :max kilobytes.',
        'string' => 'The :attribute may not be greater than :max characters.',
        'array' => 'The :attribute may not have more than :max items.',
    ],
    'mimes' => 'The :attribute must be a file of type: :values.',
    'mimetypes' => 'The :attribute must be a file of type: :values.',
    'min' => [
        'numeric' => 'The :attribute must be at least :min.',
        'file' => 'The :attribute must be at least :min kilobytes.',
        'string' => 'The :attribute must be at least :min characters.',
        'array' => 'The :attribute must have at least :min items.',
    ],
    'multiple_of' => 'The :attribute must be a multiple of :value',
    'not_in' => 'The selected :attribute is invalid.',
    'not_regex' => 'The :attribute format is invalid.',
    'numeric' => 'The :attribute must be a number.',
    'password' => 'The password is incorrect.',
    'present' => 'The :attribute field must be present.',
    'regex' => 'The :attribute format is invalid.',
    'required' => 'The :attribute field is required.',
    'required_if' => 'The :attribute field is required when :other is :value.',
    'required_unless' => 'The :attribute field is required unless :other is in :values.',
    'required_with' => 'The :attribute field is required when :values is present.',
    'required_with_all' => 'The :attribute field is required when :values are present.',
    'required_without' => 'The :attribute field is required when :values is not present.',
    'required_without_all' => 'The :attribute field is required when none of :values are present.',
    'same' => 'The :attribute and :other must match.',
    'size' => [
        'numeric' => 'The :attribute must be :size.',
        'file' => 'The :attribute must be :size kilobytes.',
        'string' => 'The :attribute must be :size characters.',
        'array' => 'The :attribute must contain :size items.',
    ],
    'starts_with' => 'The :attribute must start with one of the following: :values.',
    'string' => 'The :attribute must be a valid text.',
    'timezone' => 'The :attribute must be a valid zone.',
    'unique' => 'The :attribute has already been taken.',
    'uploaded' => 'The :attribute failed to upload.',
    'url' => 'The :attribute format is invalid.',
    'uuid' => 'The :attribute must be a valid UUID.',

    /*
    |--------------------------------------------------------------------------
    | Custom Validation Language Lines
    |--------------------------------------------------------------------------
    |
    | Here you may specify custom validation messages for attributes using the
    | convention "attribute.rule" to name the lines. This makes it quick to
    | specify a specific custom language line for a given attribute rule.
    |
    */

    // Named rather than dropped: an automation that mistypes a field id
    // would otherwise send contracts with an empty price and nobody would
    // learn of it until one came back signed.
    'signing_request_unknown_fields' => 'These keys do not name a field on this form: :fields. Copy a field ID from the field settings panel in the form editor.',
    'signing_request_unusable_values' => 'These fields were sent a value we cannot put on a document: :fields. Send text, a number, or a list of them.',

    'custom' => [
        'attribute-name' => [
            'rule-name' => 'custom-message',
        ],
        // The password policy is min length + "a letter and a digit". Without
        // these, `regex` falls back to the generic "format is invalid", which
        // tells the user nothing about what to change.
        'password' => [
            'min' => 'The password must be at least :min characters.',
            'regex' => 'The password must include at least one letter and one digit.',
        ],
        'properties' => [
            'required' => "You can't save an empty form. Add at least one field and try again.",
        ],
        'analytics.provider' => [
            'in' => 'The selected analytics provider is unavailable. Choose a provider again, or clear the selection to turn analytics off.',
        ],
        'analytics.tracking_id' => [
            'required_if' => 'An analytics provider is selected, but its tracking ID is missing. Enter the ID from your account, or clear the provider to turn analytics off.',
            'string' => 'The analytics tracking ID must be text.',
            'max' => 'The analytics tracking ID may not exceed :max characters.',
            'regex' => 'The analytics tracking ID may contain only Latin letters, numbers, hyphens, underscores, and dots.',
        ],
        'submission_retention_value' => [
            'required_with' => 'You selected a response-retention unit, but the number is missing. Enter a number, or turn automatic response deletion off.',
        ],
        'submission_retention_unit' => [
            'required_with' => 'You selected when responses should be deleted, but the time unit is missing. Choose days, weeks, or months.',
        ],
        // `seo_meta.*` URLs end up in `og:image` / `<link rel="icon">` on the
        // public form page, so the generic "format is invalid" would leave the
        // owner guessing at what a valid image address looks like.
        'seo_meta.page_thumbnail' => [
            'regex' => 'The share image address must start with https:// or a slash.',
        ],
        'seo_meta.page_favicon' => [
            'regex' => 'The favicon address must start with https:// or a slash.',
        ],
        'logo_picture' => [
            'max' => 'The logo address is too long: up to :max characters. Upload the image itself, or paste a shorter address.',
        ],
        'cover_picture' => [
            'max' => 'The cover image address is too long: up to :max characters. Upload the image itself, or paste a shorter address.',
        ],
        'image_url' => [
            'max' => 'The image address is too long: up to :max characters. Paste a shorter address.',
        ],
        'one_email_per_line' => 'You need one valid email per line.',
        'export' => [
            'invalid_columns' => 'The columns contain invalid values: :columns',
            'row_mode_format' => 'One row per item is only available for Excel or CSV exports.',
        ],
        'webhook_headers' => [
            'max' => 'Maximum 10 custom headers allowed.',
            'name_invalid' => 'Header names must be non-empty strings.',
            'name_too_long' => "Header name ':header' exceeds 255 characters.",
            'blocked' => "The ':header' header cannot be customized for security reasons.",
            'value_invalid' => "Header values must be strings. ':header' has invalid value type.",
            'value_too_long' => "Header value for ':header' exceeds 255 characters.",
        ],
        'webhook_url' => [
            'invalid' => 'The webhook URL must be a valid URL.',
            'https_only' => 'The webhook URL must use HTTPS.',
            'credentials' => 'The webhook URL cannot contain embedded credentials.',
            'host_invalid' => 'The webhook URL host is invalid.',
            'unresolved' => 'The webhook URL host could not be resolved.',
            'public_only' => 'The webhook URL must resolve only to public IP addresses.',
        ],
    ],

    /*
    |--------------------------------------------------------------------------
    | Custom Validation Attributes
    |--------------------------------------------------------------------------
    |
    | The following language lines are used to swap our attribute placeholder
    | with something more reader friendly such as "E-Mail Address" instead
    | of "email". This simply helps us make our message more expressive.
    |
    */

    'attributes' => [
        'integration_setting' => 'integration setting',
        'title' => 'form title',
        'description' => 'form description',
        'tags' => 'tags',
        'visibility' => 'visibility',
        'language' => 'language',
        'font_family' => 'font',
        'theme' => 'theme',
        'presentation_style' => 'presentation style',
        'width' => 'form width',
        'size' => 'form size',
        'text_size' => 'text size',
        'layout_rtl' => 'layout direction',
        'border_radius' => 'corner radius',
        'dark_mode' => 'dark mode',
        'color' => 'form color',
        'uppercase_labels' => 'uppercase labels',
        'no_branding' => 'branding setting',
        'transparent_background' => 'transparent background',
        'translations' => 'form translations',
        'closes_at' => 'closing date',
        'closed_text' => 'closed-form message',
        'logo_picture' => 'form logo',
        'cover_picture' => 'cover image',
        'cover_settings' => 'cover-image settings',
        'cover_settings.focal_point' => 'cover-image focal point',
        'cover_settings.focal_point.x' => 'cover-image horizontal position',
        'cover_settings.focal_point.y' => 'cover-image vertical position',
        'cover_settings.brightness' => 'cover-image brightness',
        'cover_settings.height' => 'cover-image height',
        'cover_settings.zoom' => 'cover-image zoom',
        'cover_settings.overlay' => 'cover-image overlay',
        'logo_settings' => 'logo settings',
        'logo_settings.size' => 'logo size',
        'logo_settings.align' => 'logo alignment',
        'custom_code' => 'custom code',
        'custom_css' => 'custom CSS',
        'properties' => 'form fields',
        'submit_button_text' => 'submit-button text',
        're_fillable' => 'refill setting',
        're_fill_button_text' => 'refill-button text',
        'submitted_text' => 'success message',
        'redirect_url' => 'redirect address',
        'database_fields_update' => 'fields to update',
        'max_submissions_count' => 'response limit',
        'max_submissions_reached_text' => 'response-limit message',
        'editable_submissions' => 'response editing',
        'editable_submissions_button_text' => 'edit-response button text',
        'confetti_on_submission' => 'submission confetti',
        'success_template' => 'success design',
        'success_cta_text' => 'success-button text',
        'success_cta_url' => 'success-button address',
        'show_progress_bar' => 'progress bar',
        'auto_save' => 'response autosave',
        'auto_focus' => 'automatic focus',
        'enable_partial_submissions' => 'partial responses',
        'enable_ip_tracking' => 'IP tracking',
        'require_signer_identity_verification' => 'signer email access verification by a one-time code',
        'submission_retention_value' => 'response-retention duration',
        'submission_retention_unit' => 'response-retention unit',
        'pdf_settings' => 'PDF settings',
        'pdf_settings.enabled' => 'PDF generation',
        'pdf_settings.attach_to_owner_email' => 'owner-email PDF attachment',
        'pdf_settings.attach_to_respondent_email' => 'respondent-email PDF attachment',
        'pdf_settings.show_on_thank_you' => 'post-submission PDF',
        'pdf_settings.include_signature_certificate' => 'signature certificate',
        'pdf_settings.include_hidden_fields' => 'hidden PDF fields',
        'pdf_settings.include_in_webhooks' => 'webhook PDF delivery',
        'can_be_indexed' => 'search-engine visibility',
        'password' => 'form password',
        'use_captcha' => 'bot protection',
        'captcha_provider' => 'CAPTCHA provider',
        'slug' => 'form address',
        'custom_domain' => 'custom domain',
        'settings' => 'form settings',
        'settings.navigation_arrows' => 'navigation arrows',
        'settings.auto_next' => 'automatic next question',
        'analytics' => 'analytics settings',
        'analytics.provider' => 'analytics provider',
        'analytics.tracking_id' => 'analytics tracking ID',
        'google_account' => 'Google account',
        'spreadsheet' => 'Spreadsheet',
        'drive_root_folder' => 'Root folder',
        'drive_folder_path' => 'Folder path',
        'spreadsheet_tab' => 'Spreadsheet tab',
        'spreadsheet_row_mode' => 'Spreadsheet row layout',
        'spreadsheet_repeater_field' => 'Group the rows are split by',
        'seo_meta.page_title' => 'page title',
        'seo_meta.page_description' => 'page description',
        'seo_meta.site_name' => 'site name',
        'seo_meta.page_thumbnail' => 'share image',
        'seo_meta.page_favicon' => 'favicon',
    ],

    'invalid_input' => 'Invalid input',
    'custom_logic_error' => 'The validation rule set up for ":field" could not be checked because it is misconfigured. Please contact the form owner.',
    'integration_logic' => [
        'incomplete' => 'The integration logic conditions are incomplete.',
        'details_prefix' => 'Details:',
        'missing_condition_body' => 'Condition body is missing.',
        'missing_condition_property' => 'Condition field metadata is missing.',
        'missing_condition_property_type' => 'Condition field type is missing.',
        'missing_condition_operator' => 'Condition operator is missing.',
        'missing_condition_value' => 'Condition value is missing.',
        'configuration_missing_condition_type' => 'No configuration was found for this condition type.',
        'configuration_missing_condition_operator' => 'No configuration was found for this condition operator.',
        'wrong_condition_value_type' => 'Condition value type is invalid.',
        'missing_operator' => 'Condition-group operator is missing.',
        'extra_condition' => 'Condition group structure is invalid.',
        'wrong_sub_condition_type' => 'Condition-group children must be an array.',
    ],
    'integration_request' => [
        'oauth_required' => 'Please select a connected account for this integration.',
        'oauth_invalid' => 'The selected account is not valid or is no longer connected.',
        'oauth_missing_scopes' => ':email was connected for signing in only, so we do not have permission to write files to it. Reconnect it to use it here.',
    ],
    'google_sheets' => [
        'picker_owner_only' => 'Only the person who connected this Google account can browse or select files from its Drive. Choose your own account, or use a spreadsheet already available to this workspace.',
        'picker_not_configured' => 'Google Picker is not configured. Use a spreadsheet already available to this workspace, or create a new one.',
        'picker_reconnect' => 'Reconnect your Google account with permission to manage the files you choose, then try again.',
        'picker_selection_unavailable' => 'We could not verify that spreadsheet. Choose a Google Sheets file you can edit, make sure it is not in the trash, and try again.',
        'spreadsheet_unavailable' => 'That spreadsheet is not available to this Google account. Pick another one, or create a new spreadsheet.',
        'spreadsheet_unreachable' => 'We could not open that spreadsheet. It may have been deleted, or access for this Google account was revoked.',
    ],
    'email_integration' => [
        'single_recipient_only' => 'You can only send to a single email address on the free plan. Upgrade to Lite to send to multiple recipients.',
        'own_address_only' => 'You can only send email notification to your own email address (:email). Upgrade to Lite to send to other email addresses.',
        'limit_per_form' => 'Free users are limited to 1 email integration per form.',
        'invalid_recipients' => 'These are not valid email addresses: :addresses',
        'no_recipients' => 'Add at least one recipient — an email address or a field from the form.',
    ],
    'form_stats' => [
        'date_range_too_large' => 'Date range exceeds 3 months. Please select a shorter period.',
    ],

    'form_custom_domain' => [
        'not_connected' => 'This domain is not connected to the form\'s workspace. Connect it in the workspace\'s domain settings, or keep the form on Formy\'s address.',
    ],
    'form_analytics' => [
        'gtm_custom_domain_only' => 'Google Tag Manager loads only on a form shown on your own domain, never on Formy\'s address. On a form without your own domain connected, choose Google Analytics or the Meta Pixel.',
        'tracking_id_format' => [
            'meta_pixel' => 'A Meta Pixel ID is digits only, for example 1234567890123456.',
            'google_analytics' => 'A Google Analytics measurement ID starts with G-, for example G-ABC123DEF4. A Google tag ID (GT-) or a Google Ads ID (AW-) also works.',
            'gtm' => 'A Google Tag Manager container ID starts with GTM-, for example GTM-ABC1234.',
        ],
    ],
    'privacy_preset' => [
        'plan_required' => 'A protected questionnaire is available from the Basic plan and up.',
        'retention_justification_required' => 'A protected questionnaire needs either a deletion window or a written reason for keeping answers.',
        'retention_owner_required' => 'A protected questionnaire that keeps answers needs a named person responsible for them.',
    ],
    'workspace_email_settings' => [
        'host_required' => 'The host field is required.',
        'port_required' => 'The port field is required.',
        'username_required' => 'The username field is required.',
        'password_required' => 'The password field is required.',
    ],
    'workspace_brand' => [
        'page_background' => 'This background is not valid. Pick a color, gradient or image again.',
        'letterhead' => 'This letterhead is not valid. Upload the file again, or build the header again.',
    ],
    'custom_domains' => [
        'invalid' => 'Invalid domain: :domain',
        'already_used' => 'The domain :domain is already in use by another workspace.',
        'limit' => 'You can only add up to :limit domain(s).',
    ],
    'mention_field_too_complex' => 'The :attribute value is too complex to store. Simplify it or remove some fields from it.',

    'pdf_template' => [
        'unknown_field' => 'this zone is mapped to a field that no longer exists on the form.',
    ],
    'form_properties' => [
        'choice_open_answer_conflict' => '"Other, please specify" and "respondents can add new options" cannot both be on. Choose one.',
        'invalid' => 'Invalid form properties.',
        'duplicate_id' => 'The field ":name" reuses an id another field already has, so its answers would be overwritten. Change one of them.',
        'fields_limit' => 'The Free plan is limited to :limit fields per form (you tried :count). Lite includes unlimited fields.',
        'field_required' => 'The :field field is required.',
        'field_must_be_boolean' => 'The :field field must be a boolean.',
        'field_must_be_integer' => 'The :field field must be an integer.',
        'field_must_be_number' => 'The :field field must be a number.',
        'field_must_be_string' => 'The :field field must be a string.',
        'field_min' => 'The :field field must be at least :min.',
        'field_max' => 'The :field field must not be greater than :max.',
        'field_min_chars' => 'The :field field must be at least :min characters.',
        'field_max_chars' => 'The :field field must not exceed :max characters.',
        'field_invalid_format' => 'The :field field has an invalid format.',
    ],
    /*
     * Editor labels for property keys. Property validation errors surface in
     * the author-facing save-error modal, so they must name the control the
     * author sees ("Formula"), not the JSON key ("formula"). Anything missing
     * here falls back to the raw key.
     */
    'form_property_labels' => [
        // Core
        'hidden' => 'Hidden',
        'required' => 'Required',
        'multiple' => 'Multiple',
        'help_position' => 'Help text position',
        'width' => 'Field width',
        'align' => 'Alignment',
        // Nested, not 'image.layout': trans() reads a dot as a nesting
        // separator, so a flat key with a dot in it can never resolve.
        'image' => [
            'layout' => 'Image layout',
        ],
        // Text
        'multi_lines' => 'Multi-line text',
        'max_char_limit' => 'Character limit',
        'show_char_limit' => 'Show character counter',
        'secret_input' => 'Secret input',
        'remember_on_device' => 'Allow respondents to save in this browser',
        'input_mask' => 'Input mask',
        'slot_char' => 'Placeholder character',
        'generates_uuid' => 'Generate unique ID',
        'generates_auto_increment_id' => 'Generate incrementing ID',
        'auto_increment_prefix' => 'Running-number prefix',
        'auto_increment_min_digits' => 'Running-number minimum digits',
        // Date
        'with_time' => 'Include time',
        'time_only' => 'Time only',
        'date_range' => 'Date range',
        'prefill_today' => 'Prefill today',
        'disable_past_dates' => 'Disable past dates',
        'disable_future_dates' => 'Disable future dates',
        // Select
        'allow_creation' => 'Allow adding options',
        'allow_other' => '"Other" option',
        'other_label' => '"Other" option label',
        'other_placeholder' => '"Other" box placeholder',
        'suggest_past_answers' => 'Suggest answers from past responses',
        'without_dropdown' => 'Show without dropdown',
        'min_selection' => 'Minimum selections',
        'max_selection' => 'Maximum selections',
        'option_scores_enabled' => 'Score each option',
        // Files
        'max_file_size' => 'Maximum file size',
        'allowed_file_types' => 'Allowed file types',
        // Checkbox
        'use_toggle_switch' => 'Toggle switch',
        // Number
        'min_value' => 'Minimum value',
        'max_value' => 'Maximum value',
        // Scale / slider endpoint captions
        'min_label' => 'Low end caption',
        'max_label' => 'High end caption',
        // Computed
        'formula' => 'Formula',
        'mode' => 'Calculation type',
        'from_field' => 'Start field',
        'to_field' => 'End field',
        'date_field' => 'Date field',
        'date_part' => 'Value to extract',
        'output_format' => 'Result format',
        'duration_style' => 'Duration style',
        'hide_zero_units' => 'Hide empty units',
        'negative_behavior' => 'Negative value behaviour',
        'negative_text' => 'Negative value text',
        'empty_text' => 'Empty value text',
        'display_style' => 'Display style',
        'display_template' => 'Display template',
        // Repeatable field groups
        'repeater' => 'Repeatable group',
        'min_entries' => 'Minimum entries',
        'max_entries' => 'Maximum entries',
        'add_label' => 'Add button label',
        'entry_label' => 'Entry label',
        'total_field' => 'Field to sum',
        'total_must_equal' => 'Total must equal',
        'total_label' => 'Total label',
        'logic' => 'Logic',
    ],
    'form_property_logic' => [
        'conditions_incomplete' => 'The logic conditions for :field are not complete.',
        'actions_invalid' => 'The logic actions for :field are not valid.',
        'details_prefix' => ' Error detail(s): ',
        'errors' => [
            'missing_condition_body' => 'missing condition body',
            'missing_condition_property' => 'missing condition property',
            'missing_condition_property_type' => 'missing condition property type',
            'missing_condition_operator' => 'missing condition operator',
            'configuration_missing_condition_type' => 'configuration not found for condition type',
            'configuration_missing_condition_operator' => 'configuration not found for condition operator',
            'missing_condition_value' => 'missing condition value',
            'wrong_condition_value_type' => 'wrong type of condition value',
            'invalid_regex_pattern' => 'invalid regex pattern',
            'conditions_must_be_array' => 'conditions must be an array',
            'skip_to_page_invalid' => 'skipping to a page is only available on a page break, and needs a destination page',
            'set_value_invalid' => 'filling in a value automatically is only available on fields that hold a typed answer, and needs a value to fill in',
            'conditions_too_deep' => 'conditions are nested too deeply (maximum :max levels)',
            'too_many_conditions' => 'too many conditions on this field (maximum :max)',
            'missing_operator' => 'missing operator',
            'extra_condition' => 'extra condition',
            'wrong_sub_condition_type' => 'wrong sub-condition type',
        ],
    ],
    'property' => [
        'unnamed_field' => 'Unknown',
        'position' => 'Field number :position',
        'id_required' => 'A unique id is required.',
        'name_required' => 'Every field needs a name.',
        'type_required' => 'Choose a type for every field.',
        'boolean_field' => 'The :field field must be true or false.',
        'enum_invalid' => 'The :field field must be one of: :values.',
        'image_url_invalid' => 'The image address must be a valid web URL.',
        'image_alt_invalid' => 'The image alt text must be text of at most 125 characters.',
        'image_brightness_integer' => 'The image brightness must be a whole number.',
        'image_brightness_range' => 'The image brightness must be between -100 and 100.',
        'image_focal_point_invalid' => 'The :axis focal point must be a number between 0 and 100.',
        'remember_on_device_unsupported' => 'Browser saving is not available for ":name" with these field settings. Turn it off, or use a visible, editable single-line text, email, phone or single-choice field without secret input, generated IDs or PDF-only display.',
        'option_display_mode_invalid' => 'The option display mode must be one of: :values.',
        'option_image_size_invalid' => 'The option image size must be one of: :values.',
        'options_array' => 'The options must be an array.',
        'options_at_least_one' => 'At least one option is required.',
        'option_array' => 'Option must be an array.',
        'option_name_required' => 'The option name is required.',
        'option_id_required' => 'The option id is required.',
        'option_image_required' => 'The image field is required for select options.',
        'option_image_url' => 'The image must be a valid URL.',
        'option_score_numeric' => 'The option score must be a number.',
        // Repeatable field groups
        'repeater_only_on_group' => 'Repeatable group settings are only valid on a repeatable group field.',
        'repeater_invalid' => 'The settings for the repeatable group ":name" are not valid.',
        'repeater_fields_array' => 'The fields inside the repeatable group ":name" are not valid.',
        'repeater_needs_field' => 'The repeatable group ":name" needs at least one field.',
        'repeater_too_many_fields' => 'The repeatable group ":name" may contain at most :max fields.',
        'repeater_field_invalid' => 'Field number :position in the repeatable group ":name" is not valid.',
        'repeater_field_id_required' => 'Field number :position in the repeatable group ":name" is missing an id.',
        'repeater_field_duplicate_id' => 'Two fields in the repeatable group ":name" share the same id, so their answers would overwrite each other.',
        'repeater_field_name_required' => 'Field number :position in the repeatable group ":name" is missing a name.',
        'repeater_field_type_unsupported' => 'The field type of ":field" is not supported inside a repeatable group.',
        'repeater_field_option_unsupported' => 'The option ":option" is not supported on ":field" inside a repeatable group.',
        'repeater_field_options_required' => 'The select field ":field" inside the repeatable group needs at least one option.',
        'repeater_max_entries_invalid' => 'The maximum number of entries in ":name" must be a positive whole number.',
        'repeater_max_entries_ceiling' => 'The repeatable group ":name" may allow at most :max entries per submission.',
        'repeater_min_entries_invalid' => 'The minimum number of entries in ":name" must be a non-negative whole number.',
        'repeater_min_above_max' => 'In the repeatable group ":name" the minimum number of entries is greater than the maximum.',
        'repeater_total_field_invalid' => 'The field chosen to be summed in ":name" does not exist or is not a number field.',
        'repeater_total_needs_source' => 'To compare the total of ":name", first choose which number field to sum.',
        'repeater_total_target_invalid' => 'The field the total of ":name" is compared against does not exist or is not a number or computed field.',
    ],
    'oauth_redirect' => [
        'intent_required' => 'The intent field is required.',
        'intent_invalid' => 'The intent must be `auth`, `integration`, or `forms_import`.',
    ],

    'invalid_json' => 'Invalid input. Please correct and try again.',
    'invalid_captcha' => 'Invalid CAPTCHA. Please prove you\'re not a bot.',
    'complete_captcha' => 'Please complete the captcha.',
    'input_mask' => [
        'invalid_pattern' => 'Invalid mask pattern.',
        'format_mismatch' => 'Does not match the required format: :mask',
    ],
    'yes' => 'Yes',
    'no' => 'No',

    'from_date_required' => 'From date is required',
    'to_date_required' => 'To date is required',
    'from_date_before_or_equal' => 'From date must be before or equal to To date',
    'rating_min' => 'A rating must be selected',
    'select_min' => 'Please select at least :min options',
    'select_max' => 'Please select no more than :max options',
    'number_min' => 'The value must be :min or more',
    'number_max' => 'The value must be :max or less',

    /*
    |--------------------------------------------------------------------------
    | Domain-specific validation language lines
    |--------------------------------------------------------------------------
    |
    | Mirrors of the keys defined in resources/lang/he/validation.php for the
    | matrix and payment property validators (api/app/Rules/MatrixValidationRule.php
    | and api/app/Rules/PropertyValidators/PaymentPropertyValidator.php). Tests
    | are pinned to the `en` locale (see api/tests/TestCase.php), so these are
    | the canonical English copies the upstream OpnForm Pest suite asserts on.
    |
    */

    'matrix' => [
        'must_be_array' => 'The :attribute field must be an array.',
        'invalid_row' => 'The value for row :row is invalid.',
        'row_required' => 'The :row field is required.',
        'invalid_column' => "Invalid value ':column' for row ':row'.",
    ],

    'repeater' => [
        'default_entry_label' => 'Entry',
        'default_total_label' => 'Total',
        'required' => 'Please fill in at least :min entries in ":name".',
        'must_be_list' => 'The data received for ":name" is not valid. Please refresh and try again.',
        'too_many' => '":name" accepts at most :max entries.',
        'too_large' => 'The content you entered in ":name" is too long. Please shorten it and try again.',
        'not_enough' => 'Please fill in at least :min entries in ":name".',
        'entry_invalid' => ':entry :position is not valid. Please refresh and try again.',
        'unknown_field' => ':entry :position contains a value that does not belong to this form. Please refresh and try again.',
        'cell_required' => 'Please fill in ":field" in :entry :position.',
        'cell_invalid' => 'The value of ":field" in :entry :position is not valid. :reason',
        'total_mismatch' => 'The entries in ":name" add up to :sum, but :label should be :expected. Please correct the amounts to continue.',
    ],

    'payment' => [
        'amount_required' => 'A payment amount is required.',
        'amount_numeric' => 'The payment amount must be a number.',
        'amount_min' => 'Amount must be a number of at least :min or a field reference',
        'currency_required' => 'A currency must be selected.',
        'currency_invalid' => 'The selected currency is not supported.',
        'stripe_account_required' => 'A Stripe account must be connected to the form to accept payments.',
        'stripe_account_invalid' => 'The connected Stripe account is invalid.',
        'description_string' => 'The payment description must be a string.',
        'metadata_array' => 'The payment metadata must be an array.',
        'unsupported' => 'This payment configuration is not supported.',
        'cardcom' => [
            'one_block' => 'A form can have only one payment.',
            'unavailable' => 'Payments in forms aren\'t available in this workspace.',
            'connection_required' => 'Choose the Cardcom connection that takes the payments.',
            'connection_invalid' => 'The chosen Cardcom connection isn\'t working. Choose another one, or update its details in the workspace settings.',
            'connection_test_staff_only' => 'Cardcom\'s test terminal is for Formy staff only. Choose your business\'s own terminal.',
            'max_installments' => 'The maximum number of installments must be between 1 and :max.',
            'product_name' => 'The product name must be between 1 and :max characters.',
            'amount' => 'Enter an amount between :min and :max, with at most two decimal places.',
            'amount_field_select' => 'Choose the choice field that sets the price.',
            'amount_field_computed' => 'Choose the calculated field the amount comes from.',
            'computed_unavailable' => 'Calculated fields aren\'t available right now, so the amount can\'t come from one. Choose a fixed amount or a price per option.',
            'amount_source' => 'Choose how the amount is set: a fixed amount, a price per option, or a calculated field.',
            'option_prices_empty' => 'Enter a price for at least one option.',
            'option_price' => 'The price of ":option" must be between :min and :max, with at most two decimal places.',
            'document_mode' => 'Choose whether Cardcom issues a document for the payment.',
            'document_name_field' => 'For Cardcom to issue a document, choose the field where the customer writes their name.',
            'field_missing' => 'The chosen field is no longer in the form. Choose another one.',
            'email_field' => 'Choose an email field.',
            'conflicts' => [
                'signing_round' => 'A payment can\'t be combined with a signing round on the same form. Turn off the signing round, or remove the payment.',
                'editable_submissions' => 'A payment can\'t be combined with editable responses. Turn off editable responses, or remove the payment.',
                'database_fields_update' => 'A payment can\'t be combined with updating an existing record. Turn off record matching, or remove the payment.',
                'morning_tax_invoice' => 'Cardcom already issues a document for the payment, so Morning can\'t issue a tax invoice on the same form. Choose another Morning document, or turn off Cardcom\'s document.',
            ],
        ],
    ],
    'ai_document_mimes' => 'Upload a photo, PDF, Word, Excel, PowerPoint or text file. Anything else can be saved as a PDF and uploaded.',
    'ai_document_doc_unreadable' => 'We could not read that Word document. Make sure it is a valid DOC file, or save it as DOCX or PDF and try again.',
    'ai_document_docx_unreadable' => 'We could not read that Word document. Make sure it is a valid DOCX file, or save it as a PDF and try again.',
    'ai_document_unreadable' => 'We could not open that file. Make sure it opens normally on your computer, or save it as a PDF and try again.',
    'ai_document_max' => 'That file is too large. The limit is 15MB.',
    'ai_document_batch_max' => 'You can upload up to :count files at a time. You can send more straight after.',
    'ai_attachments_total_too_large' => 'Those files are too large to send together. The limit is :sizeMB in one request.',
    'no_payment_card_number' => 'Do not enter a payment card number in this form. To pay, use the secure way the business offers.',
    'no_payment_card_number_payment_field' => 'This field cannot contain a payment card number. Use the form\'s secure payment field to collect payments.',
];
