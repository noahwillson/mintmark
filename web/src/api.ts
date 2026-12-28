export type Kind = "GRANT" | "SPEND";
export type User = { id: string; name: string };
export type Command = { kind: Kind; amount: number; note: string; key: string };
export type Summary = User & {
  balance: number;
  granted: number;
  spent: number;
  verified: boolean;
  next: number | null;
  entries: Array<
    Omit<Command, "key"> & {
      id: number;
      balanceAfter: number;
      createdAt: string;
    }
  >;
};
export const number = (n: number) => n.toLocaleString("en-US");
export class Declined extends Error {}
export async function request<T>(path = "", command?: Command): Promise<T> {
  const res = await fetch(
    "/api/accounts" + path,
    command
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(command),
          signal: AbortSignal.timeout(15000),
        }
      : {},
  );
  const data = await res.json();
  if (!res.ok) {
    if ([400, 404, 409, 422].includes(res.status))
      throw new Declined(data.message);
    throw new Error("Unable to confirm request");
  }
  return data;
}
