"use client";

import { useEffect, useState } from "react";
import { auctionPath } from "@/lib/site";
import styles from "./spot-activity.module.css";

type Row = { position: number; name: string; opens: number; try_ons: number; deposits: number };

export function SpotActivity({ slug, token, recoveryCode }: { slug: string; token?: string | null; recoveryCode?: string | null }) {
  const [expanded, setExpanded] = useState(false);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!expanded) return;
    const controller = new AbortController();
    const headers: HeadersInit = token ? { Authorization: `Bearer ${token}` } : { "X-Auction-Manager-Key": recoveryCode || "" };
    async function load() {
      try {
        const response = await fetch(`/api/auctions/${encodeURIComponent(slug)}/spot-activity`, {
          headers, signal: controller.signal, cache: "no-store",
        });
        if (!response.ok) throw new Error();
        const result = await response.json();
        if (!controller.signal.aborted) { setRows(result.spots); setFailed(false); }
      } catch { if (!controller.signal.aborted) setFailed(true); }
    }
    void load();
    return () => controller.abort();
  }, [expanded, slug, token, recoveryCode, attempt]);

  return <details className={styles.activity} onToggle={event => setExpanded(event.currentTarget.open)}>
    <summary>Spot activity</summary>
    {expanded && <div>
      <p>Opens and logo try-ons count once per spot per browser tab session. Each confirmed deposit counts once, including later refunds.</p>
      {failed ? <p role="status">Activity could not be loaded.</p> : rows ? <table>
        <thead><tr><th>Spot</th><th>Opens</th><th>Try-ons</th><th>Deposits</th></tr></thead>
        <tbody>{rows.map(row => <tr key={row.position}><th scope="row"><a href={`${auctionPath(slug)}?spot=${row.position}`}>{row.position} · {row.name}</a></th>
          <td>{row.opens}</td><td>{row.try_ons}</td><td>{row.deposits}</td></tr>)}</tbody>
      </table> : <p role="status">Loading activity…</p>}
      <button type="button" className="text-link" onClick={() => setAttempt(value => value + 1)}>Refresh activity</button>
    </div>}
  </details>;
}
