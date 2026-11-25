// The CCOS request catalogue.
//
// One door to every request contract the API accepts: the shared primitives in
// the flat exports, and each domain under its own name.
//
//   import { emailSchema, finance } from "@/schemas";
//   const schema = finance.donationInputSchema;
//
// Domains are namespaced rather than flattened because two of them legitimately
// own a `churchRefSchema` and a `prayerTierSchema`. Flattening would either hide
// one of them or pick a winner at random; a namespace says which domain you mean.
//
// A screen imports the exact schema it posts to, so client-side validation and
// the worker cannot drift apart - which is the whole point of this directory.

export * from "./common.schema";

export * as auth from "./auth.schema";
export * as account from "./account.schema";
export * as membership from "./membership.schema";
export * as finance from "./finance.schema";
export * as events from "./events.schema";
export * as prayer from "./prayer.schema";
export * as portalRequests from "./portal-requests.schema";
