"use client";

import { useRef, useState, type PointerEvent } from "react";
import { photoRectStyle, roundCoordinate, type PhotoRect } from "@/lib/photo-placement";
import styles from "./photo-stage.module.css";

type PhotoSpot = { id: number; name: string; photoRect?: PhotoRect; logo?: string };
type Point = { x: number; y: number };

function point(event: PointerEvent<HTMLDivElement>): Point {
  const bounds = event.currentTarget.getBoundingClientRect();
  const fraction = (value: number) => roundCoordinate(Math.max(0, Math.min(1, value)));
  return {
    x: fraction((event.clientX - bounds.left) / bounds.width),
    y: fraction((event.clientY - bounds.top) / bounds.height),
  };
}

function rectangle(start: Point, end: Point): PhotoRect {
  return {
    x: Math.min(start.x, end.x),
    y: Math.min(start.y, end.y),
    width: roundCoordinate(Math.abs(start.x - end.x)),
    height: roundCoordinate(Math.abs(start.y - end.y)),
  };
}

export function PhotoStage({
  src,
  label,
  spots,
  selectedId,
  onSelect,
  onDraw,
}: {
  src: string;
  label: string;
  spots: PhotoSpot[];
  selectedId: number;
  onSelect: (id: number) => void;
  onDraw?: (rect: PhotoRect) => void;
}) {
  const start = useRef<Point | null>(null);
  const [draft, setDraft] = useState<PhotoRect | null>(null);
  const [failedUrl, setFailedUrl] = useState("");
  if (src === failedUrl) return <p role="status">The object photo could not be loaded.</p>;
  return (
    <div className={styles.frame}>
      <div
        className={onDraw ? styles.drawing : styles.stage}
        onPointerDown={(event) => {
          if (
            !onDraw ||
            !event.isPrimary ||
            event.button !== 0 ||
            (event.target as Element).closest("button")
          )
            return;
          start.current = point(event);
          event.currentTarget.setPointerCapture(event.pointerId);
          setDraft(rectangle(start.current, start.current));
        }}
        onPointerMove={(event) => {
          if (event.isPrimary && start.current) setDraft(rectangle(start.current, point(event)));
        }}
        onPointerCancel={(event) => {
          if (event.isPrimary) {
            start.current = null;
            setDraft(null);
          }
        }}
        onPointerUp={(event) => {
          if (!event.isPrimary || !start.current) return;
          onDraw?.(rectangle(start.current, point(event)));
          start.current = null;
          setDraft(null);
        }}
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- Object and signed Storage URLs share an uncropped coordinate frame. */}
        <img
          className={styles.photo}
          src={src}
          alt={label}
          draggable={false}
          onError={() => setFailedUrl(src)}
        />
        {spots.map(
          (spot) =>
            spot.photoRect && (
              <button
                type="button"
                key={spot.id}
                style={photoRectStyle(spot.photoRect)}
                className={styles.spot}
                aria-pressed={selectedId === spot.id}
                aria-label={`Spot ${spot.id}, ${spot.name}`}
                onClick={() => onSelect(spot.id)}
              >
                {spot.logo /* eslint-disable-next-line @next/next/no-img-element -- Signed bidder artwork. */ && (
                  <img src={spot.logo} className={styles.logo} alt="" />
                )}
                <span>{spot.id}</span>
              </button>
            ),
        )}
        {draft && <span className={styles.draft} style={photoRectStyle(draft)} />}
      </div>
    </div>
  );
}
