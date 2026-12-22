import React, { useEffect, useRef, useState } from 'react';
import { api } from '../../lib/api';
import { useWorkspaceCustomization } from '../../contexts/WorkspaceCustomizationContext';

const PhotoLayer: React.FC<{ url: string; blurPx: number }> = ({ url, blurPx }) => {
    const [visible, setVisible] = useState(false);
    useEffect(() => {
        let raf2 = 0;
        const raf1 = requestAnimationFrame(() => {
            raf2 = requestAnimationFrame(() => setVisible(true));
        });
        return () => {
            cancelAnimationFrame(raf1);
            cancelAnimationFrame(raf2);
        };
    }, []);
    return (
        <div
            className="absolute inset-0 bg-cover bg-center transition-opacity duration-1000 ease-in-out"
            style={{
                backgroundImage: `url(${url})`,
                opacity: visible ? 1 : 0,
                filter: blurPx > 0 ? `blur(${blurPx}px)` : undefined,
                transform: blurPx > 0 ? 'scale(1.06)' : undefined,
            }}
        />
    );
};

/**
 * Full-viewport background rendered behind the main app shell when the user
 * enables an Immich photo rotation, custom image URL, or CSS gradient in
 * Settings → Appearance. Stays completely unmounted when mode is 'none'.
 */
export const AppBackground: React.FC = () => {
    const { effective, hasActiveBackground, photoNonce } = useWorkspaceCustomization();
    const bg = effective.background;

    const [photos, setPhotos] = useState<Array<{ id: number; url: string }>>([]);
    const photosRef = useRef(photos);
    photosRef.current = photos;

    useEffect(() => {
        if (!hasActiveBackground || bg.mode !== 'immich') {
            setPhotos((prev) => {
                prev.forEach((p) => URL.revokeObjectURL(p.url));
                return [];
            });
            return;
        }

        let cancelled = false;
        const loadPhoto = async () => {
            try {
                const blob = await api.getBlob('/api/integrations/immich/photo');
                if (cancelled) return;
                const url = URL.createObjectURL(blob);
                setPhotos((prev) => {
                    const next = [...prev, { id: Date.now() + Math.random(), url }];
                    while (next.length > 2) URL.revokeObjectURL(next.shift()!.url);
                    return next;
                });
            } catch {
                /* graceful fallback when Immich is unavailable */
            }
        };

        void loadPhoto();
        if (bg.intervalSeconds <= 0) {
            return () => { cancelled = true; };
        }
        const timer = window.setInterval(() => {
            if (!document.hidden) void loadPhoto();
        }, Math.max(15, bg.intervalSeconds) * 1000);

        return () => {
            cancelled = true;
            window.clearInterval(timer);
        };
    }, [hasActiveBackground, bg.mode, bg.intervalSeconds, photoNonce]);

    // Revoke any remaining blob URLs on unmount.
    useEffect(() => () => {
        photosRef.current.forEach((p) => URL.revokeObjectURL(p.url));
    }, []);

    if (!hasActiveBackground) return null;

    return (
        <div
            aria-hidden="true"
            className="pointer-events-none fixed inset-0 z-0 overflow-hidden bg-background"
        >
            {bg.mode === 'immich' && photos.map((p) => (
                <PhotoLayer key={p.id} url={p.url} blurPx={bg.blurPx} />
            ))}

            {bg.mode === 'image' && bg.imageUrl && (
                <div
                    className="absolute inset-0 bg-cover bg-center"
                    style={{
                        backgroundImage: `url("${bg.imageUrl.replace(/"/g, '%22')}")`,
                        filter: bg.blurPx > 0 ? `blur(${bg.blurPx}px)` : undefined,
                        transform: bg.blurPx > 0 ? 'scale(1.06)' : undefined,
                    }}
                />
            )}

            {bg.mode === 'gradient' && (
                <div
                    className="absolute inset-0"
                    style={{ backgroundImage: bg.gradient }}
                />
            )}

            {/* Readability dimming scrim */}
            {bg.dimOpacity > 0 && (
                <div
                    className="absolute inset-0"
                    style={{ backgroundColor: `rgba(0, 0, 0, ${(bg.dimOpacity / 100).toFixed(2)})` }}
                />
            )}
        </div>
    );
};

export default AppBackground;
