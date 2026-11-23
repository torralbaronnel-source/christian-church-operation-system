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
- Developer access uses WorkOS-verified existing platform_users identities and separate, revocable Turso platform sessions; revalidate active staff and role on every operation, with owner-only legacy privileged bypasses, so console roles never grant accidental tenant root access.
- Church authentication uses headless WorkOS verification plus signed HttpOnly cookies backed by revocable Turso sessions; revalidate active person and church on every request and never trust browser role labels.
- Existing module server-function adapters authorize through the shared session guard before domain helpers; every tenant read or write derives Church ID from the session, preventing legacy direct-call bypasses.
- Account preferences use a church/person-scoped key and identity comes from the people row; the legacy owner preference row is only for authenticated platform developers.
- Validate church session responses at the auth query boundary; route platform-only sessions to the developer console without creating tenant permissions, so incompatible identity payloads cannot crash or unlock the church shell.
