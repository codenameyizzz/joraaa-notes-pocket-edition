import React, { useEffect, useRef, useState } from 'react';
import { DitherMode, renderDitheredToCanvas, resolveVaultImageSrc } from './ditherUtils';

interface HardwareImageProps {
  src: string;
  alt?: string;
  defaultMode?: DitherMode;
  isCover?: boolean;
}

export const HardwareImage: React.FC<HardwareImageProps> = ({
  src,
  alt = 'COVER',
  defaultMode = 'atkinson',
  isCover = false,
}) => {
  const [mode, setMode] = useState<DitherMode>(defaultMode);
  const [controlsOpen, setControlsOpen] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  const frameRef = useRef<HTMLDivElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const resolvedSrc = resolveVaultImageSrc(src);

  useEffect(() => {
    setMode(defaultMode);
  }, [defaultMode, src]);

  useEffect(() => {
    setFailed(false);
    const img = imgRef.current;
    if (img && img.complete && img.naturalWidth > 0) {
      setLoaded(true);
    } else {
      setLoaded(false);
    }
  }, [resolvedSrc]);

  useEffect(() => {
    if (!loaded || mode === 'raw' || !imgRef.current || !canvasRef.current) return;
    try {
      renderDitheredToCanvas(imgRef.current, canvasRef.current, mode, isCover ? 640 : 540, isCover ? 156 : 220);
    } catch {
      setMode('raw');
    }
  }, [loaded, mode, isCover, resolvedSrc]);

  // Dismiss controls automatically when user clicks outside the image
  useEffect(() => {
    if (!controlsOpen) return;
    const onDocDown = (e: MouseEvent) => {
      if (frameRef.current && !frameRef.current.contains(e.target as Node)) {
        setControlsOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocDown);
    return () => document.removeEventListener('mousedown', onDocDown);
  }, [controlsOpen]);

  return (
    <div
      ref={frameRef}
      className={`hw-image-frame ${isCover ? 'hw-image-frame--cover' : ''} ${controlsOpen ? 'is-controls-open' : ''}`}
      onClick={() => setControlsOpen((v) => !v)}
      title="Click image to toggle RAW / BAYER / ATKINSON LCD display mode"
    >
      <div className="hw-image-bar" onClick={(e) => e.stopPropagation()}>
        <span>{isCover ? `COVER // ${src.split('/').pop()?.toUpperCase()}` : alt.toUpperCase()}</span>
        <div className="hw-image-modes">
          {(['raw', 'bayer', 'atkinson'] as DitherMode[]).map((m) => (
            <button
              key={m}
              type="button"
              className={`hw-image-mode-btn ${mode === m ? 'is-active' : ''}`}
              onClick={() => setMode(m)}
            >
              {m === 'atkinson' ? 'ATKIN' : m.toUpperCase()}
            </button>
          ))}
        </div>
      </div>

      <div className="hw-image-viewport" style={isCover ? { maxHeight: '164px' } : undefined}>
        {failed ? (
          <div style={{ padding: '12px', fontFamily: 'var(--font-chrome)', fontSize: '10px', color: 'var(--lcd-3)' }}>
            IMAGE MISSING: {src}
          </div>
        ) : (
          <>
            <img
              ref={imgRef}
              src={resolvedSrc}
              alt={alt}
              crossOrigin="anonymous"
              onLoad={() => {
                setLoaded(true);
                setFailed(false);
              }}
              onError={() => {
                setLoaded(false);
                setFailed(true);
              }}
              style={{ display: mode === 'raw' || !loaded ? 'block' : 'none' }}
            />
            <canvas
              ref={canvasRef}
              style={{ display: mode !== 'raw' && loaded ? 'block' : 'none' }}
            />
          </>
        )}
      </div>
    </div>
  );
};
