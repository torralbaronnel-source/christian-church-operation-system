import { createFileRoute } from "@tanstack/react-router";
import { PassPage } from "@/features/membership/PassPage";

// `/q/$token` — what a permanent member pass opens when a phone's camera reads it.
//
// A separate page with no church shell, because the person holding the card has
// no account and must not be dropped into a portal they cannot use.
export const Route = createFileRoute("/q/$token")({
  component: PassRoute,
});

function PassRoute() {
  const { token } = Route.useParams();
  return <PassPage token={token} />;
}
