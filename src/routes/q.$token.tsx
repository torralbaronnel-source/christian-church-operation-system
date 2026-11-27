import { createFileRoute } from "@tanstack/react-router";
import { PassPage } from "@/features/membership/PassPage";

// `/q/$token` — what a permanent member pass opens when a phone's camera reads it.
//
// A separate page with no church shell, because the person holding the card has
// no account and must not be dropped into a portal they cannot use.
export const Route = createFileRoute("/q/$token")({
  head: () => ({
    meta: [
      { title: "Member pass - CCOS" },
      // The address holds the card's own secret and the page shows whose card it
      // is, so it must never be filed by a search engine. `robots.txt` already
      // keeps crawlers off `/q/`; this covers a link that is pasted somewhere a
      // crawler reaches directly.
      { name: "robots", content: "noindex, nofollow, noarchive" },
    ],
  }),
  component: PassRoute,
});

function PassRoute() {
  const { token } = Route.useParams();
  return <PassPage token={token} />;
}
