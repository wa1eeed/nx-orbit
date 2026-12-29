# NX Orbit documentation

NX Orbit is a multi-tenant SaaS: a super-admin dashboard (`/admin`), a
subscriber panel (`/app`) that mirrors it per business, and a public
storefront page for every subscriber at **`orbit.nx.sa/{username}`**
(also `{username}.orbit.nx.sa` once wildcard DNS is enabled, and a verified
custom domain). Documentation is part of every change: update these files in
the same batch as the code.

| Document | Contents |
|---|---|
| [ARCHITECTURE.md](ARCHITECTURE.md) | System shape, tenancy, entitlements, billing, security model, deployment, wildcard DNS |
| [DATABASE.md](DATABASE.md) | Tables, tenant-isolation model, migrations |
| [PANEL-PARITY.md](PANEL-PARITY.md) | Admin page → client page checklist: capabilities, workflow, design, exclusions |
| [API.md](API.md) | Every endpoint: auth, examples, errors, `/api/v1` policy |
| [openapi.json](openapi.json) | OpenAPI 3.0 spec (public + tenant + admin + MCP), ready for developer docs |
| [DECISIONS.md](DECISIONS.md) | Architecture decision notes |
| [MOTION.md](MOTION.md) | Motion/interactive UX system: stack, tokens, performance + reduced-motion rules |
| `admin/` | Generated references (routes, MCP tools, data model) and configuration — regenerate with `npm run docs` in `backend/`; never edit generated files by hand |

Setup and deployment live in the root [README.md](../README.md); release
history in [CHANGELOG.md](../CHANGELOG.md).
