"use client";

import Image from "next/image";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { AccountNav } from "@/app/auth/account-nav";
import { SpotPreview } from "@/app/spot-preview";
import { useSpotPreviewId, selectPreviewSpot } from "@/app/use-spot-preview";
import { usePreviewFile } from "@/app/use-preview-file";
import previewStyles from "@/app/spot-preview.module.css";
import { useI18n } from "@/app/i18n-provider";
import { PreferenceControls } from "@/app/preference-controls";
import { useCheckoutReturn } from "@/app/use-checkout-return";
import { useAuctionAvailability } from "@/app/use-auction-availability";
import { useHasManagedAuctions } from "@/app/use-has-managed-auctions";
import { AuctionStatus } from "@/app/auction-status";
import { PaymentNotice } from "@/app/payment-notice";
import {
  STARTER_HISTORY,
  STARTER_SPOTS,
  type AuctionSnapshot,
  type Spot,
} from "@/lib/auction";
import { createSpotLogoCache, stabilizeSpotLogoUrls, type SpotLogoCache } from "@/lib/spot-logo-url";
import { formatRelativeTime } from "@/lib/i18n";
import { laptopBaseSpotCount, laptopSpotNameKey } from "@/lib/laptop-layout";
import type { Locale } from "@/lib/i18n";
import type { AuctionCampaign, AuctionCampaignSnapshot } from "@/lib/campaign-auction";
import { canPlaceBid, MAX_BID_AMOUNT_USD } from "@/lib/bid-limits";
import {
  amountFromUsd,
  amountToUsd,
  amountToUsdCents,
  currencyDisplayName,
  currencySymbol,
  formatMoney as formatCurrency,
  minimumDisplayAmount,
  maximumDisplayAmount,
} from "@/lib/money";
import type { Currency } from "@/lib/money";
import { DEFAULT_AUCTION_SLUG } from "@/lib/site";

function compactMoney(amountUsd: number, currency: Currency, locale: Locale) {
  const converted = amountFromUsd(amountUsd, currency);
  const rounded = Math.round(converted);
  const sym = currencySymbol(currency);
  if (rounded >= 1_000_000) {
    const m = rounded / 1_000_000;
    return `${sym}${Number.isInteger(m) ? m : m.toFixed(1).replace(/\.0$/, "")}M`;
  }
  if (rounded >= 10_000) {
    const k = rounded / 1_000;
    return `${sym}${Number.isInteger(k) ? k : k.toFixed(1).replace(/\.0$/, "")}K`;
  }
  return formatCurrency(amountUsd, currency, locale, 0);
}

type LidView = "live" | "final";
const ModelAuction = dynamic(() => import("@/app/laptop/[slug]/laptop-auction").then((module) => module.LaptopAuction));
type TableView = "spots" | "history";
type AuctionLandingProps = {
  campaign?: AuctionCampaign;
  initialSnapshot?: AuctionSnapshot;
};

const CAMPAIGN_GOAL_USD = 3200;
const DEFAULT_AUCTION_CLOSE = "2026-09-09T08:00:00Z";
const SOURCE_URL = "https://github.com/tempest2023/BrandYourAnything";
const CREATE_URL = "/sell";
const X_ACCOUNT_URL = "https://x.com/biIIIionaire";
const X_PAYMENT_URL = "https://x.com/i/money/pay/biIIIionaire";
const BUY_ME_A_COFFEE_URL = "https://www.buymeacoffee.com/tempes666";

function XIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231L18.244 2.25Zm-1.161 17.52h1.833L7.084 4.126H5.117L17.083 19.77Z" />
    </svg>
  );
}

function useCountdown(closesAt = DEFAULT_AUCTION_CLOSE) {
  const { t } = useI18n();
  const [remaining, setRemaining] = useState({ days: 0, hours: 0, minutes: 0, closed: false });

  useEffect(() => {
    const auctionEnd = new Date(closesAt).getTime();
    const update = () => {
      const left = Math.max(0, auctionEnd - Date.now());
      const days = Math.floor(left / 86_400_000);
      const hours = Math.floor((left % 86_400_000) / 3_600_000);
      const minutes = Math.floor((left % 3_600_000) / 60_000);
      setRemaining({ days, hours, minutes, closed: left === 0 });
    };
    update();
    const timer = window.setInterval(update, 30_000);
    return () => window.clearInterval(timer);
  }, [closesAt]);

  return remaining.closed
    ? t("laptop.closed")
    : t("common.countdown", {
      days: remaining.days,
      hours: remaining.hours,
      minutes: remaining.minutes,
    });
}

function Logo({ spot, compact = false }: { spot: Spot; compact?: boolean }) {
  const { t } = useI18n();
  if (!spot.logo) return <span>{spot.holder || t("common.available")}</span>;
  return (
    <span className={`brand-logo ${compact ? "brand-logo--compact" : ""}`}>
      {/* The signed Storage URL is per-request, so the Image Optimization API
          cannot cache it and would spend the plan's transformation quota. */}
      <Image src={spot.logo} alt={spot.holder} width={180} height={100} unoptimized />
    </span>
  );
}

function MacLid({
  spots,
  showApple = true,
  canBid,
  closed,
  onSelect,
}: {
  spots: Spot[];
  showApple?: boolean;
  canBid: boolean;
  closed: boolean;
  onSelect: (spot: Spot) => void;
}) {
  const { currency, locale, t } = useI18n();
  const money = (amount: number) => formatCurrency(amount, currency, locale);
  const compact = (amount: number) => compactMoney(amount, currency, locale);

  return (
    <div className="lid-stage" aria-label={t("home.lidAria")}>
      <div className={`mac-lid ${laptopBaseSpotCount(spots) === 6 ? "mac-lid--six" : ""}`}>
        <div className="lid-camera" />
        {showApple && !spots.some((spot) => spot.logoCover) && <Image className="apple-mark" src="/apple-logo.svg" alt={t("common.appleLogo")} width={160} height={160} />}
        {spots.map((spot) => {
          const hasBid = spot.bids > 0 && Boolean(spot.holder);
          const spotNameKey = laptopSpotNameKey(spot, spots);
          const spotName = spotNameKey ? t(spotNameKey) : spot.name;

          return (
            <button
              className={`lid-spot lid-spot--${spot.id} ${spot.logoCover ? "lid-spot--logo-cover" : ""} ${hasBid ? "" : "lid-spot--available"}`}
              key={spot.id}
              disabled={!canBid || !canPlaceBid(spot)}
              title={!canPlaceBid(spot) ? t("common.bidLimitReached") : undefined}
              onClick={() => onSelect(spot)}
              aria-label={hasBid
                ? t("home.heldSpotAria", { id: spot.id, name: spotName, size: spot.size, holder: spot.holder, amount: money(spot.bid) })
                : t("home.openSpotAria", { id: spot.id, name: spotName, size: spot.size, amount: money(spot.minBid) })}
            >
              {hasBid ? <Logo spot={spot} /> : <span className="lid-spot-number">{spot.id}</span>}
              {(!hasBid || spot.logo) && <span className="lid-holder">{hasBid ? spot.holder : t("common.available")}</span>}
              <span className="lid-price">{hasBid ? compact(spot.bid) : t("common.starts", { amount: compact(spot.minBid) })}</span>
              <span className="lid-outbid">{closed ? t("laptop.closed") : !canPlaceBid(spot) ? t("common.bidLimitReached") : hasBid ? t("common.outbid") : t("common.placeBid")}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

type BidApiResponse = {
  error?: string;
  checkoutUrl?: string;
};

function BidDialog({
  previewFile,
  spot,
  assetVersion,
  endpoint,
  spots,
  onClose,
}: {
  spot: Spot | null;
  previewFile?: File | null;
  assetVersion?: string;
  endpoint: string;
  spots: Spot[];
  onClose: () => void;
}) {
  const { currency, locale, t, setCurrency } = useI18n();
  const money = (amountUsd: number) => formatCurrency(amountUsd, currency, locale);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const minimumDisplayBid = spot ? minimumDisplayAmount(spot.minBid, currency) : 0;
  const maximumDisplayBid = maximumDisplayAmount(MAX_BID_AMOUNT_USD, currency);
  const currencyHasBid = minimumDisplayBid <= maximumDisplayBid;
  const bidContext = `${spot?.id ?? "closed"}-${spot?.minBid ?? 0}-${currency}`;
  const [bidInput, setBidInput] = useState(() => ({ context: bidContext, value: String(minimumDisplayBid) }));
  const bid = bidInput.context === bidContext ? bidInput.value : String(minimumDisplayBid);
  const logoInput = usePreviewFile(previewFile);
  const [logoName, setLogoName] = useState(previewFile?.name ?? "");
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [idempotencyKey, setIdempotencyKey] = useState(() => crypto.randomUUID());

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (spot && !dialog.open) dialog.showModal();
    if (!spot && dialog.open) dialog.close();
  }, [spot]);

  const amount = Number(bid) || 0;
  const amountUsd = amountToUsd(amount, currency);
  const depositUsd = amountUsd * 0.2;

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!spot || !canPlaceBid(spot) || !currencyHasBid || submitting) return;

    setSubmitting(true);
    setErrorMessage("");

    const form = event.currentTarget;
    const formData = new FormData(form);
    const amountCents = amountToUsdCents(amount, currency);
    formData.set("spotId", String(spot.id));
    formData.set("amountCents", String(amountCents));
    formData.set("idempotencyKey", idempotencyKey);
    if (assetVersion) formData.set("assetVersion", assetVersion);

    try {
      const response = await fetch(endpoint, { method: "POST", body: formData });
      const payload = await response.json() as BidApiResponse;
      if (response.ok && payload.checkoutUrl) {
        window.location.assign(payload.checkoutUrl);
        return;
      }
      setErrorMessage(payload.error || t("home.bidError"));
      if (response.status === 409) setIdempotencyKey(crypto.randomUUID());
    } catch {
      setErrorMessage(t("home.networkError"));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <dialog ref={dialogRef} className="bid-dialog" onClose={onClose} onClick={(event) => {
      if (event.target === dialogRef.current) onClose();
    }}>
      {spot && (
        <div className="bid-panel">
          <button className="dialog-close" onClick={onClose} aria-label={t("common.close")}>×</button>
          <form onSubmit={handleSubmit}>
              <div className="bid-heading">
                <p className="eyebrow">{t("common.spot")} {spot.id}</p>
                <h3>{laptopSpotNameKey(spot, spots) ? t(laptopSpotNameKey(spot, spots)!) : spot.name}</h3>
                <p>{t("home.spotSticker", {
                  size: spot.size === "L" ? t("common.large") : spot.size === "M" ? t("common.medium") : t("common.small"),
                  dimensions: spot.dimensions,
                })}</p>
                {spot.bids > 0 ? (
                  <p className="current-bid">{t("home.currentBidLine", {
                    amount: money(spot.bid), holder: spot.holder, count: spot.bids,
                    bids: spot.bids === 1 ? t("common.bid").toLowerCase() : t("common.bids"),
                  })}</p>
                ) : (
                  <p className="current-bid">{t("home.openingBidLine", { amount: money(spot.minBid) })}</p>
                )}
              </div>

              <label htmlFor="bid">{t("home.yourBid", { currency: currencyDisplayName(currency) })}</label>
              <div className="money-input">
                <input id="bid" type="number" min={minimumDisplayBid} max={maximumDisplayBid} step="0.01" value={bid} onChange={(event) => setBidInput({ context: bidContext, value: event.target.value })} required />
                <span>{currencySymbol(currency)}</span>
              </div>
              <p className="field-note">{t("home.minimumBid", { amount: money(spot.minBid) })}</p>
              {!currencyHasBid && <button type="button" onClick={() => setCurrency("USD")}>{t("common.bidInUsd")}</button>}

              <div className="deposit-box">
                <p><span>{t("home.expectedDeposit", { amount: money(amountUsd) })}</span><span>{money(depositUsd)}</span></p>
                <p className="due"><span>{t("home.paymentIntegration")}</span><strong>{t("home.stripeCheckout")}</strong></p>
                <small>{t("home.stripeDepositNote")}</small>
              </div>

              <div className="form-grid">
                <label>{t("common.brandName")}<input name="brandName" type="text" maxLength={80} placeholder="Microsoft" required /></label>
                <label>{t("common.email")}<input name="email" type="email" maxLength={254} placeholder="you@microsoft.com" required /></label>
                <label>{t("common.website")} <span>({t("common.optional")})</span><input name="website" type="url" maxLength={2048} placeholder="https://microsoft.com" /></label>
                <label>{t("common.xHandle")} <span>({t("common.optional")})</span><input name="xHandle" type="text" maxLength={50} placeholder="@microsoft" /></label>
              </div>

              <label className="upload-label" htmlFor="logo-upload">{t("common.logo")}</label>
              <label className="upload-zone" htmlFor="logo-upload">
                <input id="logo-upload" name="logo" ref={logoInput} type="file" accept=".png,.jpg,.jpeg,.webp,.svg" onChange={(event) => setLogoName(event.target.files?.[0]?.name ?? "")} />
                <span className="upload-icon">⇧</span>
                <strong>{logoName || t("home.uploadLogo")}</strong>
                <small>{logoName ? t("home.logoReady") : t("home.logoFormats")}</small>
              </label>

              {errorMessage && <p className="bid-error" role="alert">{errorMessage}</p>}
              <button className="primary-button bid-submit" type="submit" disabled={submitting || !canPlaceBid(spot) || !currencyHasBid}>
                {submitting ? t("home.redirectingCheckout") : t("home.payDeposit")}
              </button>
              <p className="hand-check">{t("home.reviewNote")}</p>
            </form>
        </div>
      )}
    </dialog>
  );
}

export function AuctionLandingPage({ campaign: initialCampaign, initialSnapshot }: AuctionLandingProps) {
  const [campaign, setCampaign] = useState(initialCampaign);
  const { closed, canBid } = useAuctionAvailability(campaign);
  const { currency, locale, t, formatDate } = useI18n();
  const hasManagedAuctions = useHasManagedAuctions();
  const money = (amount: number) => formatCurrency(amount, currency, locale);
  const campaignGoal = campaign?.goal ?? CAMPAIGN_GOAL_USD;
  const auctionEndpoint = campaign
    ? `/api/auctions/${encodeURIComponent(campaign.slug)}`
    : "/api/auction";
  const bidEndpoint = campaign
    ? `/api/auctions/${encodeURIComponent(campaign.slug)}/bids/checkout`
    : `/api/auctions/${DEFAULT_AUCTION_SLUG}/bids/checkout`;
  const showAuthorFooter = !campaign || campaign.slug === DEFAULT_AUCTION_SLUG;
  const isMac = !campaign || /^mac\b/i.test(campaign.objectName);
  const machineImage = campaign?.photoUrl ?? "/macbook.webp";
  const machineAssetKey = campaign && !campaign.photoUrl && !isMac
    ? null
    : `machine:${machineImage}`;
  const [lidView, setLidView] = useState<LidView>("live");
  const [tableView, setTableView] = useState<TableView>("spots");
  const [spots, setSpots] = useState<Spot[]>(initialSnapshot?.spots ?? STARTER_SPOTS);
  const [history, setHistory] = useState(initialSnapshot?.history ?? STARTER_HISTORY);
  const [backendStatus, setBackendStatus] = useState<"connecting" | "live" | "offline">(
    initialSnapshot ? "live" : "connecting",
  );
  const [selectedSpotId, setSelectedSpotId] = useState<number | null>(null);
  const previewId = useSpotPreviewId();
  const previewSpot = spots.find(spot => spot.id === previewId);
  const [previewFile, setPreviewFile] = useState<File | null>(null);
  const [loadedFinalAssets, setLoadedFinalAssets] = useState<Set<string>>(() => new Set());
  const [failedFinalAssets, setFailedFinalAssets] = useState<Set<string>>(() => new Set());
  const spotLogoCache = useRef<SpotLogoCache | null>(null);
  if (spotLogoCache.current === null) {
    const cache = createSpotLogoCache();
    // Hold the server-rendered URLs so the first poll keeps them.
    stabilizeSpotLogoUrls(initialSnapshot?.spots ?? [], cache);
    spotLogoCache.current = cache;
  }
  const countdown = useCountdown(campaign?.closesAt);
  const selectedSpot = canBid ? spots.find((spot) => spot.id === selectedSpotId && canPlaceBid(spot)) ?? null : null;
  const totalRaised = useMemo(() => spots.reduce((sum, spot) => sum + (spot.bids > 0 ? spot.bid : 0), 0), [spots]);
  const filledSpotCount = useMemo(() => spots.filter((spot) => spot.bids > 0).length, [spots]);
  const availableSpotCount = spots.length - filledSpotCount;
  const goalProgress = Math.min(100, Math.round((totalRaised / campaignGoal) * 100));
  const openingBySize = (size: Spot["size"], fallback: number) => {
    const amounts = spots.filter((spot) => spot.size === size).map((spot) => spot.minBid);
    return amounts.length ? Math.min(...amounts) : fallback;
  };
  const finalAssetKeys = useMemo(() => [
    ...(machineAssetKey ? [machineAssetKey] : []),
    ...spots.filter((spot) => spot.logo).map((spot) => `logo:${spot.id}:${spot.logo}`),
  ], [machineAssetKey, spots]);
  const finalLookReady = finalAssetKeys.every((key) => loadedFinalAssets.has(key));
  const finalLookFailed = finalAssetKeys.some((key) => failedFinalAssets.has(key));

  const markFinalAssetReady = useCallback((key: string) => {
    setLoadedFinalAssets((current) => {
      if (current.has(key)) return current;
      const next = new Set(current);
      next.add(key);
      return next;
    });
    setFailedFinalAssets((current) => {
      if (!current.has(key)) return current;
      const next = new Set(current);
      next.delete(key);
      return next;
    });
  }, []);

  const markFinalAssetFailed = useCallback((key: string) => {
    setFailedFinalAssets((current) => {
      if (current.has(key)) return current;
      const next = new Set(current);
      next.add(key);
      return next;
    });
  }, []);

  const applySnapshot = useCallback((snapshot: AuctionCampaignSnapshot) => {
    setCampaign(snapshot.campaign);
    setSpots(stabilizeSpotLogoUrls(snapshot.spots, spotLogoCache.current!));
    setHistory(snapshot.history);
    setBackendStatus("live");
  }, []);
  const paymentState = useCheckoutReturn(applySnapshot, campaign?.slug ?? DEFAULT_AUCTION_SLUG);

  const refreshAuction = useCallback(async () => {
    try {
      const response = await fetch(auctionEndpoint, { cache: "no-store" });
      if (!response.ok) throw new Error("Auction API unavailable");
      applySnapshot(await response.json() as AuctionCampaignSnapshot);
    } catch {
      setBackendStatus("offline");
    }
  }, [applySnapshot, auctionEndpoint]);

  useEffect(() => {
    if (campaign?.assetType === "anything") return;
    const initialTimer = window.setTimeout(() => void refreshAuction(), 0);
    const timer = window.setInterval(() => void refreshAuction(), 5_000);
    return () => {
      window.clearTimeout(initialTimer);
      window.clearInterval(timer);
    };
  }, [refreshAuction, campaign?.assetType]);

  if (campaign?.assetType === "anything") return <ModelAuction initialSnapshot={{ campaign, spots, history }} />;

  return (
    <>
      <a className="skip-link" href="#main-content">{t("common.skip")}</a>
      <nav className="site-nav">
        <div className="nav-inner">
          <a className="wordmark" href="#top" aria-label={t("common.home")}>
            <Image src="/logo-small.png" alt="" width={41} height={41} preload />
            <span>Brand Anything</span>
          </a>
          <div className="nav-links">
            <a className="nav-link--how" href="#how">{t("common.how")}</a>
            <a className="nav-link--faq" href="#faq">{t("common.faq")}</a>
          </div>
          <div className="nav-actions">
            <PreferenceControls />
            <a className="dark-button" href="#spots">{t(closed ? "common.finalResults" : "common.getSpot")}</a>
            <AccountNav />
          </div>
        </div>
      </nav>

      <main id="main-content">
        <header className="hero" id="top">
          <div className={`live-visitors ${closed ? "live-visitors--closed" : ""}`}><span />{closed ? t("laptop.closed") : t("home.auctionOpen")}</div>
          {!closed && <p className="total-visits"><span>·</span>{t("home.spotsAvailable", { count: availableSpotCount })}</p>}
          <h1>{campaign?.title ?? t("home.heroTitle")}</h1>
          <p className="hero-subtitle">{campaign?.tagline ?? t("home.heroSubtitle")}</p>
          <PaymentNotice {...paymentState} />
          {campaign && (closed || !campaign.paymentsEnabled) && <AuctionStatus closed={closed} slug={campaign.slug} />}

          <div className="funding">
            <div className="funding-row">
              <p><strong>{money(totalRaised)}</strong><span>{t("home.raised")}</span></p>
              <p>{t("home.goal", { amount: money(campaignGoal), progress: goalProgress })}</p>
            </div>
            <div className="progress-track"><span style={{ width: `${goalProgress}%` }} /></div>
            <p className="auction-time">{closed ? t("laptop.closed") : `${t("home.auctionEnds", { countdown })} · ${filledSpotCount === 0 ? t("home.firstBrand") : t("home.stillOutbid")}`}</p>
            <p className={`data-status data-status--${backendStatus}`} aria-live="polite">
              <span />{backendStatus === "live" ? t("home.dbLive") : backendStatus === "connecting" ? t("home.dbConnecting") : t("home.dbOffline")}
            </p>
          </div>

          <div className="lid-view">
            <div className={`lid-layer lid-layer--live ${lidView === "live" ? "is-active" : ""}`} aria-hidden={lidView !== "live"}>
              <MacLid spots={spots} showApple={isMac} canBid={canBid} closed={closed} onSelect={(spot) => setSelectedSpotId(spot.id)} />
            </div>
            <div className={`lid-layer lid-layer--final ${lidView === "final" && finalLookReady ? "is-active" : ""}`} aria-hidden={lidView !== "final" || !finalLookReady}>
              <div className={`final-mac ${laptopBaseSpotCount(spots) === 6 ? "final-mac--six" : ""}`}>
                {campaign?.photoUrl && machineAssetKey ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={campaign.photoUrl}
                    alt={`${campaign.title} — ${campaign.objectName}`}
                    onLoad={() => markFinalAssetReady(machineAssetKey)}
                    onError={() => markFinalAssetFailed(machineAssetKey)}
                  />
                ) : isMac && machineAssetKey ? (
                  <Image
                    src="/macbook.webp"
                    alt={campaign ? `${campaign.title} — ${campaign.objectName}` : t("home.finalAlt")}
                    width={1536}
                    height={1024}
                    loading="eager"
                    fetchPriority="high"
                    sizes="(max-width: 768px) 96vw, 900px"
                    onLoad={() => markFinalAssetReady(machineAssetKey)}
                    onError={() => markFinalAssetFailed(machineAssetKey)}
                  />
                ) : (
                  <div className="final-pc-shell" role="img" aria-label={`${campaign?.title ?? "Auction"} — ${campaign?.objectName ?? "Object"}`} />
                )}
                {spots.map((spot) => (
                  <span className={`final-sticker final-sticker--${spot.id} ${spot.logoCover ? "final-sticker--logo-cover" : ""}`} key={spot.id} aria-hidden="true">
                    {spot.logo && (
                      <Image
                        src={spot.logo}
                        alt=""
                        width={180}
                        height={100}
                        unoptimized
                        loading="eager"
                        onLoad={() => markFinalAssetReady(`logo:${spot.id}:${spot.logo}`)}
                        onError={() => markFinalAssetFailed(`logo:${spot.id}:${spot.logo}`)}
                      />
                    )}
                  </span>
                ))}
              </div>
            </div>
            {lidView === "final" && !finalLookReady && (
              <div className={`final-loading ${finalLookFailed ? "final-loading--error" : ""}`} role="status" aria-live="polite">
                <span aria-hidden="true">{finalLookFailed ? "!" : ""}</span>
                <strong>{finalLookFailed ? t("home.finalLoadError") : t("home.finalPreparing")}</strong>
                <small>{finalLookFailed ? t("home.finalErrorNote") : t("home.finalLoadingNote")}</small>
                {finalLookFailed && <button type="button" onClick={() => window.location.reload()}>{t("common.reload")}</button>}
              </div>
            )}
          </div>

          <div className="segmented" role="group" aria-label={t("home.lidView")}>
            <button className={lidView === "live" ? "active" : ""} aria-pressed={lidView === "live"} onClick={() => setLidView("live")}>{t("common.liveAuction")}</button>
            <button className={lidView === "final" ? "active" : ""} aria-pressed={lidView === "final"} onClick={() => setLidView("final")}>{t("home.finalLook")}</button>
          </div>
          <p className="lid-caption">{closed ? t("common.finalResults") : lidView === "live" ? (canBid ? t("home.tapBid") : t("common.spots")) : finalLookFailed ? t("home.incompleteHidden") : !finalLookReady ? t("home.appearWhenReady") : filledSpotCount === 0 ? t("home.cleanSlate") : t("home.finishedLid")}</p>

          <div className="hero-close">
            <p>{campaign?.story ?? t("home.zeroPlaceholders")}</p>
            <p>{campaign?.objectName ?? t("home.outsideWorld")}</p>
            <div>
              <a className="primary-button" href="#spots">{t("common.getSpot")}</a>
              <a className="text-link" href="#how">{t("common.how")} ›</a>
            </div>
          </div>
        </header>

        <section className="statement" aria-labelledby="statement-title">
          <div className="statement-inner">
            <div>
              <p className="statement-kicker">{campaign ? t("laptop.byOwner", { owner: campaign.ownerName }) : t("home.recognisableLid")}</p>
              <h2 id="statement-title">{campaign?.tagline ?? t("home.statement")}</h2>
              <a href="#spots">{t("home.seeAuction")}</a>
            </div>
            <div className="dark-mac" aria-hidden="true">
              {isMac && <Image className="dark-apple" src="/apple-logo.svg" alt="" width={96} height={96} />}
              <i className="sticker-dot one" /><i className="sticker-dot two" /><i className="sticker-dot three" />
            </div>
          </div>
        </section>

        <section className="auction-section" id="spots">
          <div className="section-inner auction-inner">
            <p className="auction-status">{!closed && <span />}{closed ? t("laptop.closed") : t("home.auctionStatus", { countdown, available: availableSpotCount, total: spots.length })}</p>
            <h2>{t(closed ? "common.finalResults" : "home.auctionTitle")}</h2>
            <p className="section-lead">{t("home.auctionLead")}</p>
            <p className="section-copy">{t("home.auctionPrices", {
              small: money(openingBySize("S", 125)),
              medium: money(openingBySize("M", 200)),
              large: money(openingBySize("L", 400)),
            })}</p>

            <div className="segmented table-tabs" role="tablist" aria-label={t("home.tableView")}>
              <button role="tab" className={tableView === "spots" ? "active" : ""} aria-selected={tableView === "spots"} onClick={() => setTableView("spots")}>{t("common.spots")}</button>
              <button role="tab" className={tableView === "history" ? "active" : ""} aria-selected={tableView === "history"} onClick={() => setTableView("history")}>{t("common.history")} ({history.length})</button>
            </div>

            {tableView === "spots" ? (
              <div className="spots-table-wrap" role="region" aria-label={t("home.stickerBids")} tabIndex={0}>
                <table className="spots-table">
                  <thead><tr><th>{t("common.spot")}</th><th>{t("common.size")}</th><th>{t("common.brand")}</th><th>{t("common.bid")}</th><th><span className="sr-only">{t("common.action")}</span></th></tr></thead>
                  <tbody>
                    {spots.map((spot) => (
                      <tr key={spot.id}>
                        <td data-label={t("common.spot")}><span className="spot-number">{spot.id}</span><strong>{laptopSpotNameKey(spot, spots) ? t(laptopSpotNameKey(spot, spots)!) : spot.name}</strong></td>
                        <td data-label={t("common.size")}><span className={`size-tag size-tag--${spot.size.toLowerCase()}`}>{spot.size}</span>{spot.dimensions}</td>
                        <td data-label={t("common.brand")}>{spot.bids === 0 ? <span className="availability-pill">{t("common.available")}</span> : spot.website ? <a href={spot.website} target="_blank" rel="noreferrer"><Logo spot={spot} compact /></a> : <Logo spot={spot} compact />}</td>
                        <td data-label={spot.bids === 0 ? t("home.startingBid") : t("common.currentBid")}><strong>{compactMoney(spot.bids === 0 ? spot.minBid : spot.bid, currency, locale)}</strong><small>{spot.bids === 0 ? t("common.noBids") : `${spot.bids} ${spot.bids === 1 ? t("common.bid").toLowerCase() : t("common.bids")}`}</small></td>
                        <td data-label={t("common.action")}><button className={previewStyles.entry} disabled={!campaign} onClick={() => selectPreviewSpot(spot.id)}>{t("spot.preview")}</button><button disabled={!canBid || !canPlaceBid(spot)} className={`outbid-button ${spot.bids > 0 ? "outbid-button--outbid" : ""}`.trim()} onClick={() => setSelectedSpotId(spot.id)}>{closed ? t("laptop.closed") : !canPlaceBid(spot) ? t("common.bidLimitReached") : spot.bids === 0 ? t("common.placeBid") : t("common.outbid")}</button></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="history-list" role="tabpanel">
                {history.length > 0 ? history.map((item) => (
                    <div className="history-row" key={item.id}>
                      <span className="history-avatar">{item.brand.charAt(0)}</span>
                      <p><strong>{item.brand}</strong> {t("home.bidOnSpot", { spot: item.spot })}<small>{formatRelativeTime(locale, item.createdAt)}</small></p>
                      <strong>{money(item.amount)}</strong>
                    </div>
                  )) : (
                    <div className="history-empty">
                      <span aria-hidden="true">01</span>
                      <strong>{t("home.firstLine")}</strong>
                      <p>{t("home.noImportedHistory")}</p>
                    </div>
                  )}
              </div>
            )}
          </div>
        </section>

        <section className="how-section" id="how">
          <div className="section-inner how-inner">
            <h2>{t("common.how")}</h2>
            <ol className="steps">
              <li><span>1</span><div><h3>{t("home.pickSpot")}</h3><p>{t("home.pickSpotBody")}</p></div></li>
              <li><span>2</span><div><h3>{t("home.winBid")}</h3><p>{t("home.winBidBody")}</p></div></li>
              <li><span>3</span><div><h3>{t("home.stickerRides")}</h3><p>{t("home.stickerRidesBody")}</p></div></li>
            </ol>
          </div>
        </section>

        <section className="specs-section" id="specs">
          <div className="section-inner specs-inner">
            <h2>{t("home.moneyTitle")}</h2>
            <p className="specs-intro">{campaign?.story ?? t("home.specIntro", { amount: money(CAMPAIGN_GOAL_USD) })}</p>
            <div className="spec-card">
              <div className="spec-card-head"><h3>{campaign?.objectName ?? t("home.specModel")}</h3><strong>{money(campaignGoal)}</strong></div>
              {campaign ? (
                <dl>
                  <div><dt>{t("laptop.owner")}</dt><dd>{campaign.ownerName}</dd></div>
                  <div><dt>{t("laptop.closes")}</dt><dd suppressHydrationWarning>{formatDate(campaign.closesAt)}</dd></div>
                  <div><dt>{t("common.spots")}</dt><dd>{spots.length}</dd></div>
                  <div><dt>{t("common.openingBid")}</dt><dd>{money(Math.min(...spots.map((spot) => spot.minBid)))}</dd></div>
                  <div><dt>{t("common.bids")}</dt><dd>{spots.reduce((sum, spot) => sum + spot.bids, 0)}</dd></div>
                  <div><dt>{t("home.raised")}</dt><dd>{money(totalRaised)}</dd></div>
                </dl>
              ) : (
                <dl>
                  <div><dt>{t("home.specChip")}</dt><dd>{t("home.specChipValue")}</dd></div>
                  <div><dt>{t("home.specMemory")}</dt><dd>{t("home.specMemoryValue")}</dd></div>
                  <div><dt>{t("home.specStorage")}</dt><dd>{t("home.specStorageValue")}</dd></div>
                  <div><dt>{t("home.specDisplay")}</dt><dd>{t("home.specDisplayValue")}</dd></div>
                  <div><dt>{t("home.specKeyboard")}</dt><dd>{t("home.specKeyboardValue")}</dd></div>
                  <div><dt>{t("home.specBox")}</dt><dd>{t("home.specBoxValue")}</dd></div>
                </dl>
              )}
            </div>
            {campaign ? (
              <p className="spec-note">{campaign.tagline}</p>
            ) : (
              <p className="spec-note">{t("home.priceNote")} <a href="https://www.apple.com/shop/buy-mac/macbook-pro" target="_blank" rel="noreferrer">{t("home.applePrice")}</a></p>
            )}
          </div>
        </section>

        <section className="faq-section" id="faq">
          <div className="section-inner faq-inner">
            <h2>{t("home.questions")}</h2>
            <div className="faq-list">
              <details><summary>{t("home.faq.real.q")}<span aria-hidden="true">+</span></summary><div className="faq-answer"><p>{t("home.faq.real.a")}</p></div></details>
              <details><summary>{t("home.faq.why.q")}<span aria-hidden="true">+</span></summary><div className="faq-answer"><p>{t("home.faq.why.a1")}</p><p>{t("home.faq.why.a2")}</p></div></details>
              <details><summary>{t("home.faq.get.q")}<span aria-hidden="true">+</span></summary><div className="faq-answer"><p>{t("home.faq.get.a1")}</p><ul><li>{t("home.faq.get.li1")}</li><li>{t("home.faq.get.li2")}</li></ul><p>{t("home.faq.get.a2")}</p></div></details>
              <details><summary>{t("home.faq.payment.q")}<span aria-hidden="true">+</span></summary><div className="faq-answer"><p>{t("home.faq.payment.a")}</p></div></details>
              <details><summary>{t("home.faq.outbid.q")}<span aria-hidden="true">+</span></summary><div className="faq-answer"><p>{t("home.faq.outbid.a")}</p></div></details>
              <details><summary>{t("home.faq.brands.q")}<span aria-hidden="true">+</span></summary><div className="faq-answer"><p>{t("home.faq.brands.a")}</p></div></details>
              <details><summary>{t("home.faq.change.q")}<span aria-hidden="true">+</span></summary><div className="faq-answer"><p>{t("home.faq.change.a")}</p></div></details>
              <details><summary>{t("home.faq.list.q")}<span aria-hidden="true">+</span></summary><div className="faq-answer"><p><a href={CREATE_URL}>{t("home.faq.list.a")}</a></p></div></details>
            </div>
          </div>
        </section>

        <section className="waitlist-section" id="waitlist">
          <div className="waitlist-card">
            <div className="anything-visual" aria-hidden="true">
              <div className="anything-visual-meta">
                <span>OBJECT / OPEN FORMAT</span>
                <span className="anything-live">READY</span>
              </div>
              <div className="anything-orbit">
                <div className="anything-core">
                  <span>BRAND</span>
                  <strong>ANY<br />THING</strong>
                </div>
                <i className="anything-marker anything-marker-one">01</i>
                <i className="anything-marker anything-marker-two">06</i>
                <i className="anything-marker anything-marker-three">10</i>
              </div>
              <div className="anything-object-list">
                <span>Car</span>
                <span>Boat</span>
                <span>Aircraft</span>
                <span>Yours</span>
              </div>
            </div>
            <div className="anything-content">
              <p className="eyebrow">{t("home.yourMachineMinutes")}</p>
              <h2>{t("home.listOwnTitle")}</h2>
              <p className="anything-copy">{t("home.listOwnBody")}</p>
              <ol className="anything-path" aria-label="Brand Anything creation flow">
                <li>
                  <b>01</b>
                  <span><strong>{t("home.anythingBring")}</strong><small>{t("home.anythingBringDetail")}</small></span>
                </li>
                <li>
                  <b>02</b>
                  <span><strong>{t("home.anythingBuild")}</strong><small>{t("home.anythingBuildDetail")}</small></span>
                </li>
                <li>
                  <b>03</b>
                  <span><strong>{t("home.anythingAuction")}</strong><small>{t("home.anythingAuctionDetail")}</small></span>
                </li>
              </ol>
              <div className="anything-actions">
                <a className="dark-button anything-cta" href={CREATE_URL}>
                  <span>{t("home.createAuction")}</span>
                  <i aria-hidden="true">↗</i>
                </a>
                <small><span aria-hidden="true" />{t("home.selfHost")}</small>
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className="site-footer">
        <div className={showAuthorFooter ? "footer-inner" : "footer-inner footer-inner--legal-only"}>
          {showAuthorFooter && (
            <Image
              className="footer-avatar"
              src="/github-avatar.jpeg"
              alt=""
              width={72}
              height={72}
              sizes="72px"
            />
          )}
          <div>
            {showAuthorFooter && (
              <>
                <p className="footer-title">{t("home.footerTitle")}</p>
                <p className="footer-connect-copy">{t("home.footerFollow")}</p>
                <div className="footer-support-links" aria-label={t("home.footerSupportLabel")}>
                  <a className="footer-support-link" href={X_ACCOUNT_URL} target="_blank" rel="noreferrer">
                    <span className="footer-support-icon"><XIcon /></span>
                    {t("home.footerFollowX")}
                  </a>
                  <a className="footer-coffee-link" href={BUY_ME_A_COFFEE_URL} target="_blank" rel="noreferrer">
                    <Image
                      className="footer-coffee-image"
                      src="/buy-me-a-coffee.png"
                      alt={t("home.footerCoffee")}
                      width={170}
                      height={37}
                      sizes="170px"
                    />
                  </a>
                  <a className="footer-support-link" href={X_PAYMENT_URL} target="_blank" rel="noreferrer">
                    <span className="footer-support-icon footer-support-icon--payment">
                      <XIcon />
                      <span className="footer-support-badge">$</span>
                    </span>
                    {t("home.footerTipX")}
                  </a>
                </div>
                <p>{t("home.footerOpenSource")} <a href={SOURCE_URL} target="_blank" rel="noreferrer">Brand Anything ↗</a></p>
                <p>{t("home.footerContribute")} <a href={`${SOURCE_URL}/issues`} target="_blank" rel="noreferrer">GitHub ↗</a></p>
              </>
            )}
            <div className="footer-meta">
              {hasManagedAuctions && <Link href="/manage">{t("common.manageAuctions")}</Link>}
              <Link href="/privacy">{t("common.privacy")}</Link>
              <Link href="/terms">{t("common.terms")}</Link>
              <a href={SOURCE_URL} target="_blank" rel="noreferrer">{t("home.sourceGithub")}</a>
            </div>
            <p className="legal">{t("home.legal")}</p>
          </div>
        </div>
      </footer>

      <a className="floating-cta" href={CREATE_URL}>{t("common.listLaptopArrow")}</a>
      {campaign && previewSpot && <SpotPreview key={`${campaign.slug}-${previewSpot.id}-${campaign.assetVersion ?? ""}`}
        campaign={campaign} spot={previewSpot} spots={spots} canBid={canBid && canPlaceBid(previewSpot)} closed={closed}
        onBid={file => { setPreviewFile(file); setSelectedSpotId(previewSpot.id); selectPreviewSpot(null); }} />}
      <BidDialog
        previewFile={previewFile}
        assetVersion={campaign?.assetVersion}
        spots={spots}
        key={`${selectedSpot?.id ?? "closed"}-${campaign?.assetVersion ?? ""}`}
        spot={selectedSpot}
        endpoint={bidEndpoint}
        onClose={() => { setSelectedSpotId(null); setPreviewFile(null); }}
      />
    </>
  );
}

export default function Home() {
  return <AuctionLandingPage />;
}
