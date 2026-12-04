import { useEffect, useRef, useState } from 'react';
import { getCachedAsset, type PublicAssetManifest } from '../contracts/assetManifest';
import type { PresentationCue } from '../contracts/public';
import { IconChevronLeft, IconChevronRight, IconClose, IconDownload } from '../design/icons';
import { exportImageAsset } from '../platform/fileExport';
import { audioEngine } from './audioEngine';
import './presentation.css';

interface CgCurtainProps {
  manifest: PublicAssetManifest | null;
  cue: PresentationCue | null;
  galleryAssetId?: string | null;
  galleryAssetIds?: string[];
  onSelectGalleryAsset?: (assetId: string) => void;
  onDisplayed?: (cue: PresentationCue) => void;
  onNotify?: (msg: string) => void;
  onClose: () => void;
}

/**
 * Dual-ratio (landscape & portrait) mounted CG Curtain.
 * Honors R17 & R18:
 * - Never displays internal CG index numbers, filenames, or hidden titles.
 * - Submits idempotent exposure receipt ONLY after image loads AND enters visible viewport.
 * - Supports keyboard & swipe navigation across already-seen CGs in Gallery mode.
 */
export function CgCurtain({
  manifest,
  cue,
  galleryAssetId,
  galleryAssetIds = [],
  onSelectGalleryAsset,
  onDisplayed,
  onNotify,
  onClose
}: CgCurtainProps) {
  const assetId = cue?.asset_id ?? galleryAssetId ?? null;
  const asset = getCachedAsset(manifest, assetId);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const reportedRef = useRef<string | null>(null);
  const touchStartXRef = useRef<number | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [savingImage, setSavingImage] = useState(false);

  const handleSaveArtwork = async () => {
    if (!asset || savingImage) return;
    setSavingImage(true);
    try {
      const ext = asset.url.endsWith('.png') ? 'png' : 'webp';
      const res = await exportImageAsset({
        title: '保存画卷',
        defaultName: `雪落无声_画卷_${Date.now().toString(36)}.${ext}`,
        imageUrl: asset.url,
        mimeType: ext === 'png' ? 'image/png' : 'image/webp'
      });
      if (res.saved) {
        onNotify?.('画卷已保存');
      } else if (!res.canceled && res.message) {
        onNotify?.(res.message);
      }
    } finally {
      setSavingImage(false);
    }
  };

  const isGalleryNav = !cue && Boolean(galleryAssetId) && galleryAssetIds.length > 1 && Boolean(onSelectGalleryAsset);
  const currentIndex = isGalleryNav && galleryAssetId ? galleryAssetIds.indexOf(galleryAssetId) : -1;

  const stepGallery = (delta: number) => {
    if (!isGalleryNav || currentIndex < 0 || !onSelectGalleryAsset) return;
    const nextIdx = (currentIndex + delta + galleryAssetIds.length) % galleryAssetIds.length;
    onSelectGalleryAsset(galleryAssetIds[nextIdx]);
  };

  useEffect(() => {
    setLoaded(false);
    reportedRef.current = null;
    if (cue) {
      audioEngine.playUiSfx('cg');
    }
  }, [assetId, cue?.cue_id]);

  // Escape closes curtain; Left/Right navigate seen gallery CGs
  useEffect(() => {
    if (!assetId) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      } else if (isGalleryNav && e.key === 'ArrowLeft') {
        e.preventDefault();
        stepGallery(-1);
      } else if (isGalleryNav && e.key === 'ArrowRight') {
        e.preventDefault();
        stepGallery(1);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [assetId, onClose, isGalleryNav, currentIndex, galleryAssetIds]);

  // Confirm actual display visibility before emitting exposure receipt (R18)
  useEffect(() => {
    if (!cue || !loaded || !onDisplayed || !imgRef.current) return;
    if (reportedRef.current === cue.cue_id) return;

    const el = imgRef.current;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting && e.intersectionRatio >= 0.5)) {
          if (reportedRef.current !== cue.cue_id) {
            reportedRef.current = cue.cue_id;
            onDisplayed(cue);
          }
          observer.disconnect();
        }
      },
      { threshold: 0.5 }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [cue, loaded, onDisplayed]);

  if (!assetId || !asset) return null;

  return (
    <div
      className="cg-curtain-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="场景画卷"
      onClick={onClose}
      onTouchStart={(e) => {
        if (isGalleryNav) {
          touchStartXRef.current = e.touches[0]?.clientX ?? null;
        }
      }}
      onTouchEnd={(e) => {
        if (!isGalleryNav || touchStartXRef.current === null) return;
        const endX = e.changedTouches[0]?.clientX ?? touchStartXRef.current;
        const dx = endX - touchStartXRef.current;
        touchStartXRef.current = null;
        if (Math.abs(dx) >= 48) {
          stepGallery(dx < 0 ? 1 : -1);
        }
      }}
    >
      <div className="cg-frame-outer" onClick={(e) => e.stopPropagation()}>
        <span className="hui-corner hui-corner-tl" />
        <span className="hui-corner hui-corner-tr" />
        <span className="hui-corner hui-corner-bl" />
        <span className="hui-corner hui-corner-br" />
        <div className="cg-frame-inner">
          {!loaded && <div className="cg-loading-hint">展卷中…</div>}
          <img
            ref={imgRef}
            src={asset.url}
            alt=""
            className={`cg-image ${loaded ? 'is-loaded' : ''}`}
            onLoad={() => setLoaded(true)}
          />
        </div>
      </div>

      <div className="cg-curtain-actions" onClick={(e) => e.stopPropagation()}>
        {isGalleryNav && (
          <button
            type="button"
            className="cg-nav-btn"
            onClick={() => stepGallery(-1)}
            aria-label="上一幅画卷"
            title="上一幅（←）"
          >
            <IconChevronLeft size={16} />
          </button>
        )}

        <button type="button" className="cg-close-btn" onClick={onClose}>
          <IconClose size={15} />
          <span>{cue ? '收起画卷 · 回到正文' : '关闭预览'}</span>
        </button>

        <button
          type="button"
          className="cg-nav-btn"
          disabled={savingImage || !loaded}
          onClick={() => void handleSaveArtwork()}
          aria-label="保存画卷"
          title="保存画卷到本地"
          style={{ width: 'auto', padding: '0 12px', gap: 5, fontSize: 12.5 }}
        >
          <IconDownload size={14} />
          <span>{savingImage ? '保存中…' : '保存'}</span>
        </button>

        {isGalleryNav && (
          <>
            <button
              type="button"
              className="cg-nav-btn"
              onClick={() => stepGallery(1)}
              aria-label="下一幅画卷"
              title="下一幅（→）"
            >
              <IconChevronRight size={16} />
            </button>
            <span className="cg-counter-pill tabular">
              {currentIndex + 1} / {galleryAssetIds.length}
            </span>
          </>
        )}
      </div>
    </div>
  );
}
