import { Capacitor } from '@capacitor/core';
import { useEffect, useState } from 'react';
import { CgCurtain } from './presentation/CgCurtain';
import { useGameSession } from './session/useGameSession';
import { DesktopShell } from './shell/DesktopShell';
import { MobileShell } from './shell/MobileShell';

const MOBILE_BREAKPOINT = 900;

function useIsMobileViewport(): boolean {
  const isNativeMobile =
    Capacitor.isNativePlatform() &&
    (Capacitor.getPlatform() === 'android' || Capacitor.getPlatform() === 'ios');
  const [isMobile, setIsMobile] = useState(
    () => isNativeMobile || window.innerWidth < MOBILE_BREAKPOINT
  );
  useEffect(() => {
    if (isNativeMobile) {
      setIsMobile(true);
      return;
    }
    const onResize = () => setIsMobile(window.innerWidth < MOBILE_BREAKPOINT);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [isNativeMobile]);
  return isMobile;
}

export function App() {
  const session = useGameSession();
  const isMobile = useIsMobileViewport();

  return (
    <>
      {isMobile ? <MobileShell session={session} /> : <DesktopShell session={session} />}

      {/* Global mounted dual-ratio CG Exhibition Curtain (first-time cue OR seen gallery preview) */}
      <CgCurtain
        manifest={session.manifest}
        cue={session.activeCgCue}
        galleryAssetId={session.galleryCgAssetId}
        galleryAssetIds={session.snapshot?.seen_cg_asset_ids ?? []}
        onSelectGalleryAsset={session.setGalleryCgAssetId}
        onDisplayed={(cue) => void session.recordCgDisplayed(cue)}
        onNotify={session.showToast}
        onClose={() => {
          session.setActiveCgCue(null);
          session.setGalleryCgAssetId(null);
        }}
      />

      {session.toastMessage && (
        <div className="mac-toast" role="status" aria-live="polite">
          {session.toastMessage}
        </div>
      )}
    </>
  );
}
