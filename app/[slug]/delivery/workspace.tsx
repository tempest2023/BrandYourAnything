"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";

import { useI18n } from "@/app/i18n-provider";
import { MAX_DELIVERY_UPLOAD, type Delivery } from "@/lib/delivery";
import { localeTag } from "@/lib/i18n";
import { loadManagedAuctions, MANAGED_AUCTIONS_CHANGE_EVENT } from "@/lib/managed-auctions";
import { getSupabaseBrowser, isSupabaseBrowserConfigured } from "@/lib/supabase-browser";

import { deliveryCopy } from "./messages";
import styles from "./workspace.module.css";

type Action = "artwork" | "approve" | "photo" | "receive";

function PrivateImage({ url, headers, label, children }: {
  url: string; headers: Headers; label: string; children?: ReactNode;
}) {
  const { locale } = useI18n();
  const c = deliveryCopy[locale];
  const [src, setSrc] = useState("");
  const [failed, setFailed] = useState(false);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    let objectUrl: string | undefined;
    async function load() {
      try {
        const response = await fetch(url, { headers, cache: "no-store", signal: controller.signal });
        if (!response.ok) throw new Error();
        const blob = await response.blob();
        if (controller.signal.aborted) return;
        objectUrl = URL.createObjectURL(blob);
        setSrc(objectUrl);
      } catch { if (!controller.signal.aborted) setFailed(true); }
    }
    void load();
    return () => { controller.abort(); if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [url, headers]);
  return <>
    {src && <a className={styles.imageBox} href={src} target="_blank" rel="noreferrer" aria-label={`${label} · ${c.fullSize}`}>
      {/* Authenticated object URLs are local to this browser document. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={src} alt={label} onLoad={() => setReady(true)} onError={() => setFailed(true)} />
    </a>}
    {!ready && <small role="status">{failed ? c.unavailable : c.loadingImage}</small>}
    {ready && children}
  </>;
}

function Workspace({ slug, token, manager }: { slug: string; token: string; manager: string }) {
  const { locale, formatDate, t } = useI18n();
  const c = deliveryCopy[locale];
  const api = `/api/auctions/${encodeURIComponent(slug)}/delivery`;
  const headers = useMemo(() => {
    const result = new Headers();
    if (token) result.set("Authorization", `Bearer ${token}`);
    if (manager) result.set("x-auction-manager-key", manager);
    return result;
  }, [token, manager]);
  const [rows, setRows] = useState<Delivery[]>([]);
  const [position, setPosition] = useState(0);
  const [fetchedPhase, setPhase] = useState<"loading" | "ready" | "gate" | "missing" | "unavailable">("loading");
  const phase = !token && !manager ? "gate" : fetchedPhase;
  const [notice, setNotice] = useState<"saved" | "stale" | "unavailable" | "invalid" | "tooLarge" | null>(null);
  const [busy, setBusy] = useState(false);
  const [refresh, setRefresh] = useState(0);

  const load = useCallback(async (signal?: AbortSignal) => {
    if (!token && !manager) return;
    try {
      const response = await fetch(api, { headers, cache: "no-store", signal });
      if (response.ok) {
        const { deliveries } = await response.json() as { deliveries: Delivery[] };
        if (!signal?.aborted) { setRows(deliveries); setPhase("ready"); }
      } else {
        setRows([]);
        setPhase(response.status === 401 ? "gate" : response.status === 404 ? "missing" : "unavailable");
      }
    } catch { if (!signal?.aborted) { setRows([]); setPhase("unavailable"); } }
  }, [api, headers, token, manager]);

  useEffect(() => {
    const controller = new AbortController();
    queueMicrotask(() => { if (!controller.signal.aborted) void load(controller.signal); });
    return () => controller.abort();
  }, [load, refresh]);

  const row = rows.find((r) => r.position === position) ?? rows[0];
  async function act(action: Action, file?: File) {
    if (!row || busy) return;
    if (file && file.size > MAX_DELIVERY_UPLOAD) { setNotice("tooLarge"); return; }
    setBusy(true);
    setNotice(null);
    try {
      const response = await fetch(`${api}?spot=${row.position}&revision=${row.revision}&action=${action}`, { method: "POST", headers, body: file });
      setNotice(response.ok ? "saved" : response.status === 409 ? "stale" : response.status === 415 ? "invalid" : response.status === 413 ? "tooLarge" : "unavailable");
    } catch { setNotice("unavailable"); }
    await load();
    setBusy(false);
  }

  function upload(action: "artwork" | "photo", label: string) {
    return <div className={styles.upload}>
      <label className={styles.fileButton}>{label}
        <input type="file" accept="image/png,image/jpeg,image/webp" disabled={busy}
          onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = "";
            if (file) void act(action, file);
          }} />
      </label>
      <small>{c.files}</small>
    </div>;
  }

  if (phase !== "ready" || !row) return <section className={styles.gate}>
    <h1>{c.title}</h1><p role="status">{c[phase === "ready" ? "missing" : phase]}</p>
    {(phase === "gate" || phase === "missing") && <div className={styles.links}>
      <Link href={token ? "/auth" : `/auth?mode=sign-in&next=${encodeURIComponent(`/${slug}/delivery`)}`}>{token ? t("common.account") : c.signIn}</Link>
      <Link href="/manage">{c.manage}</Link>
    </div>}
    {phase === "unavailable" && <button onClick={() => setRefresh(refresh + 1)}>{c.retry}</button>}
  </section>;

  const money = (cents: number | null) => cents === null ? c.unknown : new Intl.NumberFormat(localeTag(locale), {
    style: "currency", currency: "USD", currencyDisplay: "code",
  }).format(cents / 100);
  const media = (kind: "artwork" | "photo") => `${api}?spot=${row.position}&revision=${row.revision}&media=${kind}`;
  return <>
    <header className={styles.heading}>
      <p>{row.title}</p><h1>{c.title}</h1>
      <div className={styles.meta}><span>{row.seller ? c.seller : c.buyer}</span><i />{row.received_at ? c.complete : c.inProgress}</div>
    </header>
    {rows.length > 1 && <label className={styles.selector}>{c.select}
      <select aria-label={c.select} value={row.position} disabled={busy} onChange={e => { setPosition(Number(e.target.value)); setNotice(null); }}>
        {rows.map(r => <option value={r.position} key={r.position}>{r.position} · {r.spot_name}</option>)}
      </select>
    </label>}
    <div className={styles.summary}>
      <div className={styles.spot}><span>{String(row.position).padStart(2, "0")}</span><div><h2>{row.spot_name}</h2><p>{row.brand}</p></div></div>
      <dl>{[[c.bid, money(row.total)], [c.paid, money(row.deposit)], [c.balance, money(row.deposit === null ? null : row.total - row.deposit)]].map(([label, value]) =>
        <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
      <p>{c.terms}</p>
    </div>
    <div className={styles.workflow}>
      <section><h2>{c.artwork}</h2><p>{row.approved_at ? c.agreed : row.has_artwork ? c.reviewing : row.buyer ? c.buyerLogo : c.sellerLogo}</p>
        {row.has_artwork && <PrivateImage key={media("artwork")} url={media("artwork")} headers={headers} label={c.artwork}>
          {row.seller && !row.approved_at && <button disabled={busy} onClick={() => void act("approve")}>{c.approve}</button>}
        </PrivateImage>}
        {row.buyer && !row.approved_at && upload("artwork", row.has_artwork ? c.replace : c.propose)}
      </section>
      <section><h2>{c.proof}</h2>
        {row.has_photo ? <PrivateImage key={media("photo")} url={media("photo")} headers={headers} label={c.proof}>
          {row.buyer && !row.received_at && <><p>{c.reviewPhoto}</p><button disabled={busy} onClick={() => void act("receive")}>{c.receive}</button></>}
        </PrivateImage> : <><p>{!row.approved_at ? c.waitingProof : row.seller ? c.needPhoto : c.waitingPhoto}</p>
          {row.approved_at && row.seller && upload("photo", c.upload)}</>}
      </section>
    </div>
    {row.has_photo && <section className={styles.receipt}><h2>{c.receipt}</h2>
      <p>{row.received_at ? <><strong>{c.received}</strong> · {formatDate(row.received_at)}</> : c.waitingReceipt}</p>
    </section>}
    <footer className={styles.refresh}>
      <p role="status">{notice && c[notice]}</p>
      <button disabled={busy} onClick={() => { setNotice(null); setPhase("loading"); setRefresh(refresh + 1); }}>{c.retry}</button>
    </footer>
  </>;
}

export function DeliveryPage({ slug }: { slug: string }) {
  const { locale } = useI18n();
  const c = deliveryCopy[locale];
  const [token, setToken] = useState<string | null>(() => isSupabaseBrowserConfigured() ? null : "");
  const [manager, setManager] = useState("");
  useEffect(() => {
    const readManager = () => setManager(loadManagedAuctions().find(a => a.slug === slug)?.recoveryCode ?? "");
    readManager();
    window.addEventListener("storage", readManager);
    window.addEventListener(MANAGED_AUCTIONS_CHANGE_EVENT, readManager);
    const subscription = isSupabaseBrowserConfigured()
      ? getSupabaseBrowser().auth.onAuthStateChange((_event, session) => setToken(session?.access_token ?? "")).data.subscription
      : null;
    return () => {
      subscription?.unsubscribe();
      window.removeEventListener("storage", readManager);
      window.removeEventListener(MANAGED_AUCTIONS_CHANGE_EVENT, readManager);
    };
  }, [slug]);
  return <main className={styles.page}>
    <nav><Link href={`/${slug}`}>← {c.back}</Link><span>Brand Anything</span></nav>
    {token === null ? <p role="status">{c.loading}</p> : <Workspace key={`${slug}:${token}:${manager}`} slug={slug} token={token} manager={manager} />}
  </main>;
}
