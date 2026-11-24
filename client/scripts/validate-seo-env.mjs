#!/usr/bin/env node
const env = process.env.NUXT_PUBLIC_ENV || 'local'
const appUrl = process.env.NUXT_PUBLIC_APP_URL || ''
const expectedOrigin = process.env.SEO_EXPECTED_ORIGIN || 'https://formy.co.il'
const requireProduction = process.env.SEO_REQUIRE_PRODUCTION === 'true'

const failures = []
const warnings = []

if (requireProduction && env !== 'production') {
  failures.push(`SEO_REQUIRE_PRODUCTION=true requires NUXT_PUBLIC_ENV=production; received ${env}`)
}

if (env === 'production') {
  if (!appUrl) {
    failures.push('NUXT_PUBLIC_APP_URL must be set in production')
  } else {
    try {
      const parsedAppUrl = new URL(appUrl)
      if (!['http:', 'https:'].includes(parsedAppUrl.protocol)) {
        failures.push('NUXT_PUBLIC_APP_URL must use http or https')
      }
      if (parsedAppUrl.origin !== expectedOrigin) {
        failures.push(`NUXT_PUBLIC_APP_URL origin is ${parsedAppUrl.origin}; expected ${expectedOrigin}`)
      }
    } catch {
      failures.push('NUXT_PUBLIC_APP_URL must be an absolute URL in production')
    }
  }
} else if (appUrl) {
  try {
    const parsedAppUrl = new URL(appUrl)
    if (parsedAppUrl.origin === expectedOrigin) {
      warnings.push(`Non-production env ${env} points NUXT_PUBLIC_APP_URL at ${expectedOrigin}`)
    }
  } catch {
    warnings.push('NUXT_PUBLIC_APP_URL is set but is not an absolute URL')
  }
}

if (warnings.length) {
  console.warn('SEO env warnings:')
  for (const warning of warnings) console.warn(`- ${warning}`)
}

if (failures.length) {
  console.error('SEO env validation failed:')
  for (const failure of failures) console.error(`- ${failure}`)
  process.exit(1)
}

console.log(`SEO env validation passed for ${env}`)