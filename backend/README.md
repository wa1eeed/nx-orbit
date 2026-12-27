# NX Orbit Hub (backend)

Express + PostgreSQL 16 modular monolith behind `https://orbit.nx.sa`:
the storefront API (`/api/orbit`), the admin hub (`/admin`, `/api/hub`),
the hub MCP server (`/mcp`) and tracking links (`/go`). The Orbit
storefront module lives in `src/modules/orbit`; migration `066_orbit`
adds its tables. Full documentation: [`../README.md`](../README.md).
