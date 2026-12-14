# Changelog

## 2.4.8 - 2026-12-14

- Credential snapshots now expose an optional `credentialPath` that records the source and acquisition steps. Existing custom providers can continue to return credentials without this field.
- OIDC credentials retain the token source when reusing a provider builder. Direct bearer tokens report that they came from caller parameters.
