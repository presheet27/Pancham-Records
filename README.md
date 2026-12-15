# Pancham Records

The two site pages are `PR User.html` and `PR Admin.html`. For local setup and first-time Supabase admin access, see [README-local-setup.md](README-local-setup.md).

## Admin data MCP server

The signed-in admin assistant sends questions to `/api/admin-assistant`. That function routes the question to a read-only MCP tool and returns its database-backed answer. The MCP server is also available at `/api/mcp` using Streamable HTTP.

MCP clients must send `Authorization: Bearer <Supabase admin access token>`. The server verifies the token and admin membership, then queries Supabase as that user so database row-level security remains in force. It does not use a service-role key.

Available tools are `get_workspace_overview`, `search_products`, `search_orders`, `get_series_summary`, `get_series_records`, `search_customers`, and `search_artists`. Tool inputs have bounded search and page sizes; there are no write or arbitrary-SQL tools.

Install the pinned server dependencies for local development with `npm install`. The production Supabase URL and publishable key can be supplied as `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY`; if unset, the server uses the same public project configuration as the storefront.
