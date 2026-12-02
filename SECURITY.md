# Security Policy

Thank you for helping keep this project and its users safe. We take security issues seriously and appreciate responsible disclosure.

This file summarizes **how to report a vulnerability**. The detailed disclosure policy is [`ops/signing-service/security-disclosure-policy.md`](./ops/signing-service/security-disclosure-policy.md). For how Formy secures the service it operates — access control, network segmentation, logging, retention, incident response — see [`docs/security/information-security-policy.md`](./docs/security/information-security-policy.md).

## Supported Versions

We generally support the latest release series and the `main` branch. Security fixes may be backported at the maintainers' discretion when feasible.

## Reporting a Vulnerability

-   Please do not open public GitHub issues for security reports.
-   Email [security@formy.co.il](mailto:security@formy.co.il?subject=Security%20Vulnerability%20Report%20for%20Formy&body=Please%20describe%20the%20vulnerability%20in%20detail%20including%20affected%20version%2C%20steps%20to%20reproduce%2C%20impact%2C%20and%20any%20suggested%20mitigations.) with details. If that address is unavailable, use [support@formy.co.il](mailto:support@formy.co.il).

When reporting, include as much information as possible:

-   Affected version(s) and environment
-   Steps to reproduce, proof-of-concept, or exploit scenario
-   Impact assessment and potential severity
-   Any suggested mitigations or workarounds

## Safe Harbor

We consider research conducted under this policy and the detailed disclosure policy to be authorized. If you follow them:

-   We will not pursue legal action
-   We will not request law enforcement investigations

Please:

-   Avoid privacy violations, data exfiltration, or service disruption
-   Do not access more data than necessary to demonstrate the vulnerability
-   Do not perform actions that could harm users or infrastructure

## Out of Scope Examples

-   Reports from automated scanners without an exploitable impact
-   Missing security headers that do not lead to a concrete vulnerability
-   Clickjacking on pages without sensitive actions
-   Use of known-vulnerable dependencies without a proven exploit path in this project

## Public Disclosure

We prefer coordinated disclosure. Please contact us first and follow the response and disclosure expectations in [`ops/signing-service/security-disclosure-policy.md`](./ops/signing-service/security-disclosure-policy.md).
