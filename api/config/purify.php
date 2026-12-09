<?php

use App\Service\HtmlPurifier\OpenFormsHtmlDefinition;

return [

    /*
    |--------------------------------------------------------------------------
    | Default Config
    |--------------------------------------------------------------------------
    |
    | This option defines the default config that is provided to HTMLPurifier.
    |
    */

    'default' => 'default',

    /*
    |--------------------------------------------------------------------------
    | Config sets
    |--------------------------------------------------------------------------
    |
    | Here you may configure various sets of configuration for differentiated use of HTMLPurifier.
    | A specific set of configuration can be applied by calling the "config($name)" method on
    | a Purify instance. Feel free to add/remove/customize these attributes as you wish.
    |
    | Documentation: http://htmlpurifier.org/live/configdoc/plain.html
    |
    |   Core.Encoding               The encoding to convert input to.
    |   HTML.Doctype                Doctype to use during filtering.
    |   HTML.Allowed                The allowed HTML Elements with their allowed attributes.
    |   HTML.ForbiddenElements      The forbidden HTML elements. Elements that are listed in this
    |                               string will be removed, however their content will remain.
    |   CSS.AllowedProperties       The Allowed CSS properties.
    |   AutoFormat.AutoParagraph    Newlines are converted in to paragraphs whenever possible.
    |   AutoFormat.RemoveEmpty      Remove empty elements that contribute no semantic information to the document.
    |
    */

    'configs' => [

        'default' => [
            'HTML.Allowed' => 'h1,h2,h3,h4,h5,h6,b,u,s,strong,i,em,a[href|title],ul,ol[start],li,p,br,blockquote,pre,code,'
                . 'table,thead,tbody,tfoot,tr,th[align|colspan|rowspan],td[align|colspan|rowspan],'
                . 'span[mention|mention-field-id|mention-field-name|mention-fallback],*[style]',
            'HTML.ForbiddenElements' => '',
            'CSS.AllowedProperties' => 'font,font-size,font-weight,font-style,text-decoration,color,text-align',

            'AutoFormat.AutoParagraph' => false,
            'AutoFormat.RemoveEmpty' => false,

            /*
             * Protect Links
             */
            'HTML.Nofollow' => true,
            'HTML.TargetBlank' => true,
            'HTML.TargetNoreferrer' => true,
            'HTML.TargetNoopener' => true,

            /*
             * Allow Notion links: allow Notion custom protocol
             */
            'URI.AllowedSchemes' => [
                'http' => true,
                'https' => true,
                'mailto' => true,
                'tel' => true,
                'notion' => true,
            ],
        ],

        /*
         * The raw-HTML block of an admin-authored email template.
         *
         * Separate from `default` because the two are sanitising different
         * things for different readers. `default` guards form content shown in
         * a browser; this guards markup handed to Gmail and Outlook, which
         * still need table-based layout, images and layout attributes beyond
         * the simple rich-text tables allowed in forms.
         *
         * `script`, `style`, `iframe`, `object` and `form` are absent from the
         * allow-list and so are dropped: mail clients either strip them anyway
         * or treat them as a phishing signal, and an admin account is not a
         * good reason to trust arbitrary markup.
         *
         * `role="presentation"` is not allowed here, because HTMLPurifier's
         * HTML5 definition does not declare it and teaching it to would mean
         * editing the shared, cached definition every profile depends on. The
         * generated layout tables still carry it — they are assembled in PHP
         * and never pass through here.
         */
        'email' => [
            'HTML.Allowed' => 'h1,h2,h3,h4,p,br,hr,b,strong,i,em,u,s,small,'
                .'a[href|title|target|rel],ul,ol,li,blockquote,pre,code,'
                .'img[src|alt|width|height],'
                .'table[width|cellpadding|cellspacing|border],thead,tbody,tr,'
                .'th[align|valign|width|colspan|rowspan],td[align|valign|width|colspan|rowspan],'
                .'div,span,center,*[style|class|dir|align]',
            'HTML.ForbiddenElements' => 'script,style,iframe,object,embed,form,input,button',
            'CSS.AllowedProperties' => 'font,font-family,font-size,font-weight,font-style,'
                .'line-height,letter-spacing,text-decoration,text-align,text-transform,'
                .'color,background,background-color,border,border-top,border-bottom,'
                .'border-left,border-right,border-radius,border-collapse,'
                .'margin,margin-top,margin-bottom,margin-left,margin-right,'
                .'padding,padding-top,padding-bottom,padding-left,padding-right,'
                .'width,max-width,min-width,height,max-height,display,direction,vertical-align',

            // `border-radius` and `display` are registered by HTMLPurifier only
            // behind these two flags. Without them the properties above are not
            // merely dropped, they raise "style attribute is not supported"
            // warnings, which in a strict test run is a failure. Both remain
            // value-validated: `display` is an enum, not free text.
            'CSS.Proprietary' => true,
            'CSS.AllowTricky' => true,

            'AutoFormat.AutoParagraph' => false,
            'AutoFormat.RemoveEmpty' => false,

            'HTML.Nofollow' => false,
            'HTML.TargetBlank' => false,

            // No `notion:` here. A link scheme that only resolves inside a
            // desktop app is a dead link in an inbox.
            'URI.AllowedSchemes' => [
                'http' => true,
                'https' => true,
                'mailto' => true,
                'tel' => true,
            ],
        ],

        /*
         * Interpolated text inside a structured block.
         *
         * Deliberately far narrower than `email`: a heading or paragraph is
         * laid out by the block renderer, so the author needs emphasis, a line
         * break and the occasional inline link, and nothing else. Everything
         * unlisted survives as visible text rather than markup, which is what
         * makes an interpolated form title safe to drop into a sentence.
         *
         * `a` is allowed so a footer can read "אפשר <a>להסיר</a>" instead of
         * printing a bare URL mid-sentence. It is not a way for data to inject
         * a link: the block renderer escapes every value *before* Liquid runs,
         * so only markup the author typed by hand is ever real markup here.
         */
        'email_inline' => [
            'HTML.Allowed' => 'b,strong,i,em,u,s,br,a[href|title|target|rel]',
            'AutoFormat.AutoParagraph' => false,
            'AutoFormat.RemoveEmpty' => false,
            'URI.AllowedSchemes' => [
                'http' => true,
                'https' => true,
                'mailto' => true,
                'tel' => true,
            ],
        ],

    ],

    /*
    |--------------------------------------------------------------------------
    | HTMLPurifier definitions
    |--------------------------------------------------------------------------
    |
    | Here you may specify a class that augments the HTML definitions used by
    | HTMLPurifier. Additional HTML5 definitions are provided out of the box.
    | When specifying a custom class, make sure it implements the interface:
    |
    |   \Stevebauman\Purify\Definitions\Definition
    |
    | Note that these definitions are applied to every Purifier instance.
    |
    | Documentation: http://htmlpurifier.org/docs/enduser-customize.html
    |
    */

    'definitions' => OpenFormsHtmlDefinition::class,

    /*
    |--------------------------------------------------------------------------
    | HTMLPurifier CSS definitions
    |--------------------------------------------------------------------------
    |
    | Here you may specify a class that augments the CSS definitions used by
    | HTMLPurifier. When specifying a custom class, make sure it implements
    | the interface:
    |
    |   \Stevebauman\Purify\Definitions\CssDefinition
    |
    | Note that these definitions are applied to every Purifier instance.
    |
    | CSS should be extending $definition->info['css-attribute'] = values
    | See HTMLPurifier_CSSDefinition for further explanation
    |
    */

    'css-definitions' => null,

    /*
    |--------------------------------------------------------------------------
    | Serializer
    |--------------------------------------------------------------------------
    |
    | The storage implementation where HTMLPurifier can store its serializer files.
    | If the filesystem cache is in use, the path must be writable through the
    | storage disk by the web server, otherwise an exception will be thrown.
    |
    */

    'serializer' => [
        // Formy: align with config/cache.php on the Laravel 11 env var name
        // (CACHE_STORE, not the legacy CACHE_DRIVER) so the purifier's
        // definition cache uses the same configured store as the rest of the app.
        'driver' => env('CACHE_STORE', 'file'),
        'cache' => \Stevebauman\Purify\Cache\CacheDefinitionCache::class,
    ],

    // 'serializer' => [
    //    'disk' => env('FILESYSTEM_DRIVER', 'local'),
    //    'path' => 'purify',
    //    'cache' => \Stevebauman\Purify\Cache\FilesystemDefinitionCache::class,
    // ],

];
