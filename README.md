# Christian Church Operation System

Please build the Church Relations Management System (Church CRM) based on the attached specification. The frontend must be fast. Start by scaffolding the Church CRM frontend shell with code splitting, query caching, and a paginated member directory.

This project was built with [Lovable](https://lovable.dev).

**Before editing, load the matching skills.** `AGENTS.md` holds the mandatory rule and the table mapping each area of the project — UI/UX, motion, database, API and worker, auth and permissions — to the skills that must be loaded first. It applies to every change, even small ones.

**Seven guardrails are non-negotiable.** No schema change without a migration file; no authorization change without permission tests; no cross-church data access without a stored governance rule; no weakening of Platform Owner authority; no deploy without the relevant tests; no security resting on frontend checks alone; and no feature replaced before its dependencies are checked. They are written out in `AGENTS.md`, and blocking one must be reported plainly rather than worked around.

## Build with Lovable

Continue developing this project in the [Lovable editor](https://lovable.dev/projects/327639aa-7997-42de-a1a6-1db67d5d2b18).

- **Ship faster**: describe what you want to build and Lovable handles the code.
- **Stay in sync**: every change made in Lovable is committed straight to this repository.
- **Full ownership**: this code is yours. Push to `main` on GitHub and your changes sync back into Lovable, ready for your next prompt.

## Development 


Prefer working locally? You need Node.js and npm — [install with nvm](https://github.com/nvm-sh/nvm#installing-and-updating).

```sh
git clone <this-repository-url>
cd <repository-name>
npm i
npm run dev
```
