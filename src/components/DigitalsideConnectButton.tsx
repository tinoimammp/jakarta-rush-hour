import { useEffect, useRef, useState } from 'react';
import { ShieldCheck, Loader2, AlertTriangle } from 'lucide-react';
import { useAuthStore } from '../stores/authStore';
import { audioSystem } from '../game/systems/AudioSystem';

interface DigitalsideConnectButtonProps {
  onSuccess?: () => void;
  compact?: boolean;
  label?: string;
}

export function DigitalsideConnectButton({
  onSuccess,
  compact = false,
  label = 'Masuk dengan Digitalside ID',
}: DigitalsideConnectButtonProps) {
  const refreshAuthStatus = useAuthStore((s) => s.refreshAuthStatus);
  const [connecting, setConnecting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const popupRef = useRef<Window | null>(null);
  const pollTimerRef = useRef<number | null>(null);

  const stopPolling = () => {
    if (pollTimerRef.current !== null) {
      window.clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  };

  useEffect(() => {
    const handleMessage = async (event: MessageEvent) => {
      // Strict same-origin & popup source validation
      if (event.origin !== window.location.origin) return;
      if (!popupRef.current || event.source !== popupRef.current) return;

      if (event.data?.type === 'OAUTH_AUTH_SUCCESS') {
        stopPolling();
        popupRef.current = null;
        await refreshAuthStatus({ autoLoadCloudProfile: true });
        setConnecting(false);
        setError(null);
        onSuccess?.();
      } else if (event.data?.type === 'OAUTH_AUTH_ERROR') {
        stopPolling();
        popupRef.current = null;
        setConnecting(false);
        setError(String(event.data.error || 'Login Digitalside ID gagal.'));
      }
    };

    window.addEventListener('message', handleMessage);
    return () => {
      window.removeEventListener('message', handleMessage);
      stopPolling();
    };
  }, [onSuccess, refreshAuthStatus]);

  const handleConnect = async () => {
    audioSystem.playUiClick();
    setError(null);
    setConnecting(true);

    try {
      const response = await fetch('/api/auth/url', { credentials: 'include' });
      const data = (await response.json().catch(() => ({}))) as {
        url?: string;
        error?: string;
      };

      if (!response.ok || !data.url) {
        setConnecting(false);
        setError(data.error || 'Gagal mendapatkan URL login Digitalside ID.');
        return;
      }

      // Open provider authorization URL directly in popup (never container routes or top-level redirect)
      const popup = window.open(data.url, 'digitalside_oauth', 'width=560,height=700');
      if (!popup) {
        setConnecting(false);
        setError('Popup diblokir browser. Izinkan popup untuk masuk dengan Digitalside ID.');
        return;
      }

      popupRef.current = popup;
      stopPolling();
      pollTimerRef.current = window.setInterval(async () => {
        if (!popup.closed) return;
        stopPolling();
        popupRef.current = null;
        await refreshAuthStatus({ autoLoadCloudProfile: true });
        setConnecting(false);
        if (useAuthStore.getState().connected) {
          setError(null);
          onSuccess?.();
        }
      }, 500);
    } catch {
      setConnecting(false);
      setError('Gagal memulai proses masuk. Coba lagi sebentar.');
    }
  };

  return (
    <div className="space-y-2">
      <button
        type="button"
        onClick={handleConnect}
        disabled={connecting}
        className={
          compact
            ? 'flex items-center gap-2 px-3 py-1.5 rounded-xl bg-gradient-to-b from-[#38BDF8] to-[#0284C7] hover:brightness-110 text-[#0F172A] font-display font-black text-xs shadow-lg cursor-pointer transition-transform active:scale-95 disabled:opacity-60'
            : 'w-full sm:w-auto px-4 py-2.5 rounded-xl bg-gradient-to-b from-[#38BDF8] to-[#0284C7] hover:brightness-110 text-[#0F172A] font-display font-black text-xs sm:text-sm flex items-center justify-center gap-2 shadow-lg cursor-pointer transition-all active:scale-95 disabled:opacity-60'
        }
      >
        {connecting ? (
          <Loader2 className="w-4 h-4 animate-spin shrink-0" />
        ) : (
          <ShieldCheck className="w-4 h-4 shrink-0" />
        )}
        <span>{connecting ? 'Menghubungkan...' : label}</span>
      </button>

      {error && (
        <div
          role="alert"
          className="text-xs font-bold text-rose-300 bg-rose-950/70 border border-rose-500/40 rounded-lg px-3 py-2 flex items-center gap-2"
        >
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}
    </div>
  );
}
