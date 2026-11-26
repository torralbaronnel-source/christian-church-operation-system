import { useEffect, useState } from "react";
import { apiRequest } from "@/lib/api-client";

/**
 * What a permanent pass opens when the card is scanned by a phone's own camera.
 *
 * No sign-in: the person holding the card is not a portal user, and the card
 * carries nothing but a random token. The answer is the name on the card and
 * the number printed under it - never a phone number, never a church list.
 */
export function PassPage({ token }: { token: string }) {
  const [state, setState] = useState<"loading" | "valid" | "unknown">("loading");
  const [name, setName] = useState<string>();
  const [memberNo, setMemberNo] = useState<string>();

  useEffect(() => {
    let alive = true;
    apiRequest<{ status: string; displayName?: string; memberNo?: string }>(
      "/api/public/pass",
      { method: "POST", body: { raw: token } },
    )
      .then((result) => {
        if (!alive) return;
        if (result.status === "valid" && result.displayName && result.memberNo) {
          setName(result.displayName);
          setMemberNo(result.memberNo);
          setState("valid");
        } else {
          setState("unknown");
        }
      })
      .catch(() => alive && setState("unknown"));
    return () => {
      alive = false;
    };
  }, [token]);

  return (
    <main className="grid min-h-dvh place-items-center bg-[#f8f9fc] px-5 py-10">
      <div className="w-full max-w-sm rounded-2xl border border-[#e3e6ef] bg-white p-6 text-center shadow-sm">
        <img src="/brand/coss-mark.png" alt="COSS.life emblem" className="mx-auto h-12 w-12" />

        {state === "loading" && (
          <p className="mt-5 text-sm text-[#5b6474]">Checking that pass…</p>
        )}

        {state === "valid" && (
          <>
            <p className="mt-5 text-[11px] font-semibold uppercase tracking-widest text-[#0d9488]">
              COSS.life member pass
            </p>
            <h1 className="mt-2 text-xl font-bold text-[#0f172a]">{name}</h1>
            <p className="mt-1 font-mono text-sm text-[#1d4ed8]">{memberNo}</p>
            <p className="mt-5 text-xs leading-relaxed text-[#5b6474]">
              This pass identifies the person. It records nothing until a church scans it, and it
              opens no other records.
            </p>
          </>
        )}

        {state === "unknown" && (
          <>
            <h1 className="mt-5 text-lg font-bold text-[#0f172a]">This pass is not recognised</h1>
            <p className="mt-2 text-sm leading-relaxed text-[#5b6474]">
              It may have been replaced or withdrawn. Ask your church office for a new one.
            </p>
          </>
        )}
      </div>
    </main>
  );
}
