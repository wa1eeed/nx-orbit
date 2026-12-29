# Architecture decision notes

## Username page is `orbit.nx.sa/{username}`

Chosen over subdomain-first because it works immediately with no DNS or
certificate work, and matches how owners share links. Subdomain
(`{username}.orbit.nx.sa`) and verified custom domain resolve to the same
tenant when enabled. Username = tenant slug everywhere; one namespace,
reserved platform segments blocked.

## Locked features stay visible

Every module appears in the subscriber panel even when the plan excludes
it, with a lock and an upgrade prompt. Hiding features hides the reason
to upgrade. The server enforces the identical gate, so visibility is a
sales surface, not a security boundary.

## Panel parity by reuse, not copies

The subscriber panel reuses the platform's tables and services with
tenant scoping (content items for blog/social, media registry, customers,
leads, invoices, tracking links, campaigns, affiliate profiles,
verification catalog) instead of divergent tenant-only copies. New
tenant-only tables exist only where the concept is tenant-only (billing,
invites, tokens, referrals, social accounts).

## Two kinds of money, never mixed

SaaS subscription payments go to the platform's Tap account; a tenant's
store revenue goes to that tenant's own Tap account with its own sealed
keys. There is no fallback from a tenant store to platform keys — a
missing key is an honest "payment not enabled" state, not silent
collection into the wrong account.

## No saved cards, no silent charging

The Tap integration does not save cards, so renewal is an issued invoice
plus a hosted payment link, with a 7-day grace period before suspension.
The UI says this plainly instead of implying auto-renewal charging.

## Payment truth comes from the gateway

A charge attempt proves nothing. Invoices and orders become paid only
after a signature-verified webhook and a gateway re-read showing live
`CAPTURED` for the exact amount and currency. Test-mode captures are
recorded and confirm nothing, in billing and in store orders alike.

## Foreign ids answer 404

Tenant isolation failures return the same answer as missing rows, so one
tenant cannot probe another's data. Entitlement failures are the
opposite: explicit `403 upgrade_required`, because the tenant is meant
to see and buy the feature.

## `/api/v1` is an alias today, a contract tomorrow

`/api/v1/*` rewrites to the same handlers as `/api/*`. Integrations
should target v1; breaking changes will introduce a new prefix rather
than mutate v1.

## Documentation is part of the change

README, CHANGELOG, `docs/` and the OpenAPI spec update in the same batch
as code. Generated references (`docs/admin/reference/`) are regenerated,
never hand-edited; the docs-sync test enforces routes, env vars,
migrations and version coverage.
