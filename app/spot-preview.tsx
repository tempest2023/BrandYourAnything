/* eslint-disable @next/next/no-img-element */
"use client";

import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";
import { useI18n } from "@/app/i18n-provider";
import { recordSpotActivity, selectPreviewSpot } from "@/app/use-spot-preview";
import { MAX_LOGO_BYTES } from "@/lib/bid-validation";
import type { Spot } from "@/lib/auction";
import type { AuctionCampaign } from "@/lib/campaign-auction";
import { getBrandModelFormat } from "@/lib/brand-model";
import { laptopBaseSpotCount } from "@/lib/laptop-layout";
import { formatMoney } from "@/lib/money";
import { auctionPath } from "@/lib/site";
import styles from "./spot-preview.module.css";

const ModelStage = dynamic(() => import("./model-stage").then(module => module.ModelStage), { ssr: false });

// Photo listings supply normalized coordinates in the same public spot snapshot.
type Placement = Spot & { photoRect?: { x: number; y: number; width: number; height: number } };

export function SpotPreview({ campaign, spot, spots, canBid, closed, onBid }: {
  campaign: AuctionCampaign & { displayMonths?: number };
  spot: Placement;
  spots: Spot[];
  canBid: boolean;
  closed: boolean;
  onBid: (file: File | null) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const { t, currency, locale } = useI18n();
  const [art, setArt] = useState<{ file: File; image: HTMLImageElement } | null>(null);
  const [problem, setProblem] = useState<"file" | "placement" | null>(null);
  const [share, setShare] = useState("");
  const [photoReady, setPhotoReady] = useState(false);
  const generation = useRef(0);
  const layout = spot.photoRect;
  const model = campaign.assetType === "anything" && !layout;
  const missing = (model && !(campaign.modelUrl && spot.surfacePosition && spot.surfaceNormal))
    || (layout && !campaign.photoUrl);
  const months = campaign.displayMonths ?? Number(campaign.story.match(/\bEach approved brand placement stays on for (6|12|24) months\./)?.[1]);
  const money = (value: number) => formatMoney(value, currency, locale);
  const onTry = () => recordSpotActivity(campaign.slug, spot.id, "try_on");

  useEffect(() => {
    dialog.current?.showModal();
    recordSpotActivity(campaign.slug, spot.id, "open");
  }, [campaign.slug, spot.id]);

  useEffect(() => () => { if (art) URL.revokeObjectURL(art.image.src); }, [art]);

  async function changeArt(file?: File) {
    const version = ++generation.current;
    setProblem(null);
    setArt(null);
    if (input.current) input.current.value = "";
    if (!file) return;
    if (!file.size || file.size > MAX_LOGO_BYTES || !["image/png", "image/jpeg", "image/webp", "image/svg+xml"].includes(file.type)) {
      setProblem("file");
      return;
    }
    const image = new Image();
    image.src = URL.createObjectURL(file);
    try {
      await image.decode();
      if (!image.naturalWidth || !image.naturalHeight) throw new Error();
      if (dialog.current && version === generation.current) {
        setArt({ file, image });
        return;
      }
    } catch {
      if (dialog.current && version === generation.current) setProblem("file");
    }
    URL.revokeObjectURL(image.src);
  }

  async function copySpot() {
    const url = new URL(auctionPath(campaign.slug), location.origin);
    url.searchParams.set("spot", String(spot.id));
    try {
      await navigator.clipboard.writeText(url.href);
      setShare("copied");
    } catch {
      setShare(url.href);
    }
  }

  return (
    <dialog ref={dialog} aria-labelledby="placement-name" className={styles.dialog}
      onCancel={() => selectPreviewSpot(null)} onClick={event => { if (event.target === event.currentTarget) selectPreviewSpot(null); }}>
      <div className={styles.panel}>
        <header>
          <div><p>{t("common.spot")} {String(spot.id).padStart(2, "0")} · {campaign.assetName}</p><h2 id="placement-name">{spot.name}</h2></div>
          <button className={styles.close} type="button" onClick={() => selectPreviewSpot(null)} aria-label={t("common.close")}>×</button>
        </header>
        {missing ? <p role="status">{t("spot.unavailable")}</p> : layout && campaign.photoUrl ? (
          <div className={styles.photo}>
            <img src={campaign.photoUrl} alt={campaign.assetName} onLoad={() => setPhotoReady(true)} onError={() => { setPhotoReady(false); setProblem("placement"); }} />
            <span style={{ left: layout.x * 100 + "%", top: layout.y * 100 + "%", width: layout.width * 100 + "%", height: layout.height * 100 + "%" }}>
              {art && photoReady ? <img src={art.image.src} onLoad={onTry} alt={t("spot.art", { id: spot.id })} /> : spot.id}
            </span>
          </div>
        ) : model && campaign.modelUrl ? (
          <ModelStage sourceUrl={campaign.modelUrl} sourceKey={campaign.assetVersion || campaign.modelUrl.split("?")[0]}
            format={getBrandModelFormat(campaign.modelFileName || "") || undefined}
            className={styles.model} label={campaign.assetName} selectedSpotId={spot.id}
            spots={[{ ...spot, position: spot.surfacePosition, normal: spot.surfaceNormal }]}
            preview={{ art: art?.image ?? null, onRender: placed => { if (placed) onTry(); else setProblem("placement"); } }} />
        ) : (
          <div className={styles.stage}>
            <div className={`mac-lid ${laptopBaseSpotCount(spots) === 6 ? "mac-lid--six" : ""}`}>
              {!spots.some(item => item.logoCover) && /^mac(?:book)?\b/i.test(campaign.objectName) && <img className="apple-mark" src="/apple-logo.svg" alt="" />}
              {spots.map(item => {
                const active = item.id === spot.id;
                const logo = active && art ? art.image.src : item.logo;
                return <span key={item.id} data-selected={active} className={`lid-spot lid-spot--${item.id} ${item.logoCover ? "lid-spot--logo-cover" : ""}`}>
                  {logo ? <img src={logo} alt={active && art ? t("spot.art", { id: spot.id }) : item.holder} onLoad={active && art ? onTry : undefined} /> : item.id}
                </span>;
              })}
            </div>
          </div>
        )}
        <dl className={styles.terms}>
          <div><dt>{t("spot.floor")}</dt><dd>{money(spot.openingBid ?? spot.minBid)}</dd></div>
          <div><dt>{t("spot.minimum")}</dt><dd>{money(spot.minBid)}</dd></div>
          <div><dt>{t("spot.term")}</dt><dd>{months ? t("spot.months", { count: months }) : t("spot.unknown")}</dd></div>
        </dl>
        {!missing && <div className={styles.upload}>
          <button type="button" onClick={() => input.current?.click()}>{t("spot.upload")}</button>
          <input ref={input} type="file" hidden accept="image/png,image/jpeg,image/webp,image/svg+xml" aria-label={t("spot.upload")}
            onChange={event => void changeArt(event.target.files?.[0])} />
          <div><small>{art?.file.name ?? t("spot.local")}</small>
            {art && <button type="button" className={styles.remove} onClick={() => void changeArt()}>{t("spot.remove")}</button>}
          </div>
        </div>}
        {problem && <p role="alert">{t(problem === "file" ? "spot.badFile" : "spot.unavailable")}</p>}
        <footer>
          <button type="button" onClick={() => void copySpot()}>{t(share === "copied" ? "spot.copied" : "spot.share")}</button>
          <button type="button" className={styles.primary} disabled={!canBid} onClick={() => onBid(art?.file ?? null)}>
            {t(canBid ? "spot.bid" : closed ? "spot.closed" : "spot.paused")}
          </button>
        </footer>
        {share && share !== "copied" && <input readOnly aria-label={t("spot.share")} value={share} onFocus={event => event.target.select()} />}
      </div>
    </dialog>
  );
}
