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

## Buffer sync is scheduled, quota-guarded, and owner-scoped

Ported from NX (owner decision 6.178 there, approved 2026-12-28: NX first,
then Orbit). Buffer's free-plan API quota (3,000 calls/30 days) is separate
from its 10-queued-posts-per-channel limit; the inherited 15-minute sync
polling alone needed 5,760 calls/month. Sync now runs at configured daily
times with one combined query, a self-counted rolling budget guard, and a
429 circuit breaker. Usage state is scoped per Buffer account, never
global: Orbit subscribers have no Buffer keys today, so the connection is
the platform owner's, tenant posts are excluded from delivery through it,
and a future per-tenant Buffer connection inherits isolation by account id.

Refinement (approved 2026-12-28, extending 6.178): the circuit breaker
pauses automatic sync for the full pause, but publishing probes through
it — at most one otherwise-deliverable approved post per
`publish_probe_hours` interval (default 1, 0 = full pause), first probe
one interval after the pause started, and only when a post is waiting, so
an idle pause costs zero calls and a waiting post is not held for the
whole pause after the limit frees up. A probe is the normal deliver path
for that one post and is counted; success clears the pause, another 429
renews it and spaces the next probe, and a non-429 failure keeps the
existing fail handling while still spending the probe. Probing never
triggers a sync, and ineligible posts (tenant, expired before the pause,
channel or stream off, no queue room) never spend it.
