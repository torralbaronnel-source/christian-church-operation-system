<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.
<!-- LOVABLE:END -->

- Data access goes through queryOptions factories in src/lib (e.g. membersQuery); routes prime them via loader ensureQueryData so caching stays centralized.
- List state (page, search, filters) lives in URL search params validated with zod, so views are shareable and cache keys are deterministic.
- Keep ministry definitions in a shared frontend-safe catalog and render ministry workspaces through one parameterized route, so every church ministry shares the same UI without duplicate pages.
- Membership Add/Edit uses a shared tabbed profile form and the CRM record model; normalize missing ministry centrally and preserve member IDs on updates so View and QR stay consistent.
- Granular access uses tenant-scoped roles, person assignments, resource/action grants and explicit user overrides through the central Hono API; deny-by-default resolution prevents browser role labels from becoming authorization.
- Developer authorization uses a signed, expiring HttpOnly cookie verified on the server; a visible console gate alone never protects privileged operations.
