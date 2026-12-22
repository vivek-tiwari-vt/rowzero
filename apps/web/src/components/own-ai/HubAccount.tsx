"use client";

import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Field } from "@/components/ui/Field";
import { useFocusSoon } from "@/hooks/useFocusSoon";
import { useHubAccount } from "@/hooks/useHub";
import type { Me } from "@/lib/api/types";
import { refusal } from "@/lib/roles";

/** For gated and private models. The token is sent once, stored encrypted by the server and never shown again. */
export function HubAccount({ me }: { me: Me | null }) {
  const { account, connect, disconnect } = useHubAccount();
  const [token, setToken] = useState("");
  const [box, focusSoon] = useFocusSoon<HTMLDivElement>();
  if (!account) return null;
  // The API lets only a team's admin connect or disconnect; `can_connect` says no more than that the server can.
  const why = refusal(me, "manage_team");
  const failed = connect.error ?? disconnect.error;
  return (
    <div ref={box} tabIndex={-1} className="flex w-full flex-col items-start gap-2">
      {account.is_connected ? (
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-dense text-secondary">Connected to Hugging Face as {account.username}. Accept the model&apos;s terms there.</p>
          <Button
            variant="ghost"
            pending={disconnect.pending}
            disabled={why !== null}
            onClick={() => {
              focusSoon();
              void disconnect.run();
            }}
          >
            Disconnect
          </Button>
        </div>
      ) : why || !account.can_connect ? (
        <p className="text-dense text-secondary">{why ? `Connecting a Hugging Face account: ${why}` : "Connecting an account needs a secrets key on the server."}</p>
      ) : (
        <form
          className="flex w-full max-w-prose flex-wrap items-end gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (connect.pending) return;
            void connect.run(token).then((done) => {
              if (!done) return;
              setToken("");
              focusSoon();
            });
          }}
        >
          <div className="min-w-0 flex-1">
            <Field label="Hugging Face read token" type="password" autoComplete="off" value={token} onChange={(event) => setToken(event.target.value)} />
          </div>
          <Button type="submit" variant="quiet" pending={connect.pending} disabled={token.length < 8}>
            Connect
          </Button>
        </form>
      )}
      {why && account.is_connected ? <p className="text-dense text-secondary">{why}</p> : null}
      {failed ? <p role="alert" className="text-dense text-critical">{failed.detail}</p> : null}
    </div>
  );
}
