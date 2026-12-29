import { useState } from "react";
import { Dialog } from "radix-ui";
import { useMutation } from "@tanstack/react-query";
import { X } from "lucide-react";
import { Button } from "./button";
import {
  type Kind,
  type Command,
  type Summary,
  number,
  request,
  Declined,
} from "./api";

export function Transfer({
  data,
  done,
  refresh,
}: {
  data: Summary;
  done: (message: string) => void;
  refresh: () => void;
}) {
  const storage = "pending:" + data.id;
  const [pending, save] = useState<Command | null>(() =>
    JSON.parse(sessionStorage.getItem(storage) || "null"),
  );
  const [kind, setKind] = useState<Kind | null>(pending?.kind ?? null);
  const [amount, setAmount] = useState(pending?.amount.toString() ?? "");
  const [note, setNote] = useState(pending?.note ?? "");
  const grant = kind === "GRANT";
  const next = data.balance + (grant ? 1 : -1) * Number(amount);
  const value = Number(amount);
  const error =
    amount && (!Number.isInteger(value) || value < 1 || value > 1e9)
      ? "Enter a whole number from 1 to 1,000,000,000."
      : next < 0
        ? `Not enough tokens. ${data.name} has ${number(data.balance)} available.`
        : next > 1e9
          ? "A balance can't go above 1,000,000,000 tokens. Enter a smaller amount."
          : "";
  function clear() {
    sessionStorage.removeItem(storage);
    save(null);
  }
  const mutation = useMutation({
    networkMode: "always",
    mutationFn: (cmd: Command) => request("/" + data.id + "/entries", cmd),
    onSuccess: (_, cmd) => {
      clear();
      setKind(null);
      done(
        number(cmd.amount) +
          (cmd.amount === 1 ? " token " : " tokens ") +
          (grant ? "granted" : "spent"),
      );
    },
    onError: (e) => {
      if (e instanceof Declined) {
        clear();
        refresh();
      }
    },
  });
  // A pending request has an unknown result, so it is not shown as an error.
  const problem = pending ? "" : mutation.error?.message || error;
  function open(k: Kind) {
    mutation.reset();
    setAmount("");
    setNote("");
    setKind(k);
  }
  return (
    <>
      <div className="flex gap-3 mt-6">
        {pending ? (
          <Button className="mint" onClick={() => setKind(pending.kind)}>
            Check unfinished {pending.kind.toLowerCase()}
          </Button>
        ) : (
          <>
            <Button className="mint" onClick={() => open("GRANT")}>
              <span>+</span> Grant tokens
            </Button>
            <Button className="glass" onClick={() => open("SPEND")}>
              <span>−</span> Spend tokens
            </Button>
          </>
        )}
      </div>
      <Dialog.Root
        open={!!kind}
        onOpenChange={(v) => {
          if (!v && !mutation.isPending) setKind(null);
        }}
      >
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 bg-slate-950/45" />
          <Dialog.Content className="modal">
            <Dialog.Title className="text-xl font-semibold">
              {grant ? "Grant" : "Spend"} tokens
            </Dialog.Title>
            <Dialog.Description className="mt-1 text-sm text-gray-600">
              {data.name} · {number(data.balance)} available
            </Dialog.Description>
            {!mutation.isPending && (
              <Dialog.Close
                aria-label="Close"
                className="absolute top-6 right-6"
              >
                <X size={18} />
              </Dialog.Close>
            )}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!kind || mutation.isPending) return;
                const cmd = pending ?? {
                  kind,
                  amount: Number(amount),
                  note,
                  key: crypto.randomUUID(),
                };
                sessionStorage.setItem(storage, JSON.stringify(cmd));
                save(cmd);
                mutation.mutate(cmd);
              }}
            >
              <label>
                Amount
                <input
                  type="number"
                  required
                  min={1}
                  max={1e9}
                  step={1}
                  placeholder="0"
                  disabled={!!pending}
                  value={amount}
                  onChange={(e) => {
                    mutation.reset();
                    setAmount(e.target.value);
                  }}
                />
              </label>
              <label>
                Description (optional)
                <input
                  maxLength={100}
                  placeholder={grant ? "Monthly allowance" : "Image generation"}
                  value={note}
                  disabled={!!pending}
                  onChange={(e) => {
                    mutation.reset();
                    setNote(e.target.value);
                  }}
                />
              </label>
              <p
                className={"my-5 text-sm" + (problem ? " text-red-700" : "")}
                role="status"
              >
                {mutation.isPending
                  ? "Processing…"
                  : pending
                    ? "We didn't get a reply, so we don't know if this went through. Try again: it will only count once. You can also close this and come back to it later in this tab."
                    : problem || "Balance after transaction: " + number(next)}
              </p>
              <Button
                className="w-full bg-emerald-900 text-white"
                disabled={mutation.isPending || (!pending && !!error)}
              >
                {mutation.isPending
                  ? "Processing…"
                  : pending
                    ? "Try again"
                    : grant
                      ? "Confirm grant"
                      : "Confirm spend"}
              </Button>
            </form>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </>
  );
}
