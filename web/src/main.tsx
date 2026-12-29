import { useState, useEffect } from "react";
import { createRoot } from "react-dom/client";
import {
  keepPreviousData,
  QueryClient,
  QueryClientProvider,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import {
  ArrowDownLeft,
  ArrowUpRight,
  ShieldCheck,
  Layers,
  ChevronDown,
  RefreshCw,
  Check,
  TriangleAlert,
} from "lucide-react";
import { Transfer } from "./Transfer";
import { Button } from "./button";
import { type Summary, type User, request, number } from "./api";
import "@fontsource-variable/inter";
import "./style.css";

function Loading({ failed, retry }: { failed: boolean; retry: () => void }) {
  return (
    <div role="status" className="p-12 text-center">
      {failed ? (
        <>
          We couldn't load this page. Check your connection.{" "}
          <Button onClick={retry}>Try again</Button>
        </>
      ) : (
        "Loading account…"
      )}
    </div>
  );
}
function App() {
  const users = useQuery({
    queryKey: ["users"],
    queryFn: () => request<User[]>(),
  });
  const [id, select] = useState(
    () => sessionStorage.getItem("accountId") ?? "",
  );
  if (!users.data)
    return <Loading failed={users.isError} retry={users.refetch} />;
  const user = users.data.find((u) => u.id === id) ?? users.data[0];
  if (!user)
    return (
      <p>There are no users yet. Run pnpm db:setup to add the demo users.</p>
    );
  return (
    <>
      <header>
        <div className="wrap flex justify-between items-center">
          <div className="flex items-center gap-2 text-xl tracking-tight font-bold">
            <Layers color="#087960" strokeWidth={2.6} size={27} />
            Mintmark
          </div>
          <div className="picker">
            <b>
              {user.name
                .split(" ")
                .map((n) => n[0])
                .join("")}
            </b>
            {user.name}
            <ChevronDown size={15} />
            <select
              aria-label="Choose account"
              value={user.id}
              onChange={(e) => {
                sessionStorage.setItem("accountId", e.target.value);
                select(e.target.value);
              }}
            >
              {users.data.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name}
                </option>
              ))}
            </select>
          </div>
        </div>
      </header>
      <Dashboard key={user.id} id={user.id} />
    </>
  );
}
function Dashboard({ id }: { id: string }) {
  const [kind, filter] = useState("");
  const [pages, setPages] = useState<number[]>([]);
  const [notice, setNotice] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setNotice(""), 3500);
    return () => clearTimeout(timer);
  }, [notice]);
  const before = pages.at(-1);
  const params = new URLSearchParams();
  if (kind) params.set("kind", kind);
  if (before) params.set("before", String(before));
  const client = useQueryClient();
  const q = useQuery({
    queryKey: ["summary", id, kind, before],
    queryFn: () => request<Summary>("/" + id + "?" + params),
    // Safe across accounts: Dashboard remounts when the account changes.
    placeholderData: keepPreviousData,
  });
  // Another tab changed this account. Refetch, so the server stays the only source
  // of the balance. Opening also refetches, to catch changes missed while offline.
  useEffect(() => {
    const events = new EventSource("/api/accounts/" + id + "/events");
    events.onopen = events.onmessage = () =>
      void client.invalidateQueries({ queryKey: ["summary", id] });
    return () => events.close();
  }, [id, client]);
  const data = q.data;
  function refresh() {
    void client.invalidateQueries({ queryKey: ["summary", id] });
  }
  if (!data) return <Loading failed={q.isError} retry={q.refetch} />;
  return (
    <main className="wrap">
      <div className="flex items-center justify-between mb-5">
        <h1>Token overview</h1>
        <Button variant="ghost" onClick={refresh} disabled={q.isFetching}>
          <RefreshCw className={q.isFetching ? "animate-spin" : ""} /> Refresh
        </Button>
      </div>
      {q.isError && (
        <p role="alert">
          We couldn't refresh. This balance may be out of date.
        </p>
      )}
      <section className="hero">
        <svg
          viewBox="0 0 640 240"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          {Array.from({ length: 50 }, (_, i) => (
            <path
              key={i}
              d={`M0 ${245 + i * 2} C190 ${300 - i * 7} 245 ${-130 + i * 8} 415 ${100 + i * 3} S570 ${-30 + i * 8} 680 ${-45 + i * 4}`}
            />
          ))}
        </svg>
        <div className="relative">
          <p>Available balance</p>
          <div className="amount">
            {number(data.balance)} <small>tokens</small>
          </div>
          <Transfer
            data={data}
            refresh={refresh}
            done={(msg) => {
              setNotice(msg);
              filter("");
              setPages([]);
              refresh();
            }}
          />
        </div>
      </section>
      <section className="stats">
        <div>
          <ArrowDownLeft className="in" />
          <div>
            Total granted<strong>{number(data.granted)}</strong>
          </div>
        </div>
        <div>
          <ArrowUpRight className="out" />
          <div>
            Total spent<strong>{number(data.spent)}</strong>
          </div>
        </div>
        <div title="Compares all posted grants minus spends with the available balance">
          {data.verified ? (
            <ShieldCheck className="in" />
          ) : (
            <TriangleAlert className="out" />
          )}
          <div>
            Ledger check
            <strong>{data.verified ? "Verified" : "Doesn't match"}</strong>
          </div>
        </div>
      </section>
      <section className="panel">
        <div className="flex items-center justify-between p-5">
          <h2>Transaction history</h2>
          <select
            aria-label="Filter transactions"
            value={kind}
            onChange={(e) => {
              filter(e.target.value);
              setPages([]);
            }}
          >
            <option value="">All types</option>
            <option value="GRANT">Grants</option>
            <option value="SPEND">Spends</option>
          </select>
        </div>
        <table>
          <thead>
            <tr>
              <th>Transaction</th>
              <th>Date & time</th>
              <th>Amount</th>
              <th>Balance</th>
            </tr>
          </thead>
          <tbody>
            {data.entries.map((row) => {
              const grant = row.kind === "GRANT";
              const time = new Date(row.createdAt).toLocaleString("en-US", {
                month: "short",
                day: "numeric",
                year: "numeric",
                hour: "numeric",
                minute: "2-digit",
              });
              const type = grant ? "Grant" : "Spend";
              return (
                <tr key={row.id}>
                  <td>
                    <div className="flex items-center gap-3">
                      {grant ? (
                        <ArrowDownLeft className="in" />
                      ) : (
                        <ArrowUpRight className="out" />
                      )}
                      <div>
                        {row.note || type}
                        <small>
                          {type}
                          <span className="sm:hidden"> · {time}</span>
                        </small>
                      </div>
                    </div>
                  </td>
                  <td>{time}</td>
                  <td className={grant ? "text-emerald-700" : ""}>
                    {grant ? "+" : "−"}
                    {number(row.amount)}
                  </td>
                  <td>{number(row.balanceAfter)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {!data.entries.length && (
          <p className="p-10 text-center text-gray-500">
            No transactions to show.
          </p>
        )}
        {(!!pages.length || data.next !== null) && (
          <footer>
            <Button
              variant="outline"
              disabled={!pages.length || q.isPlaceholderData}
              onClick={() => setPages(pages.slice(0, -1))}
            >
              Newer
            </Button>
            Page {pages.length + 1}
            <Button
              variant="outline"
              disabled={!data.next || q.isPlaceholderData}
              onClick={() => data.next && setPages([...pages, data.next])}
            >
              Older
            </Button>
          </footer>
        )}
      </section>
      {notice && (
        <div role="status" className="toast">
          <Check size={17} />
          {notice}
        </div>
      )}
    </main>
  );
}
const client = new QueryClient({ defaultOptions: { queries: { retry: 1 } } });
createRoot(document.getElementById("root")!).render(
  <QueryClientProvider client={client}>
    <App />
  </QueryClientProvider>,
);
