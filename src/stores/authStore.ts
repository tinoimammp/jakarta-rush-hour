import { create } from 'zustand';
import { loadProfileFromDatabase } from '../services/cloudSync';
import { useProgressionStore } from './progressionStore';

export interface AuthUserProfile {
  id: string;
  email: string | null;
  emailVerified: boolean;
  fullName: string | null;
  avatar: string | null;
  playerKey: string;
}

interface AuthState {
  loading: boolean;
  configured: boolean;
  connected: boolean;
  user: AuthUserProfile | null;
  refreshAuthStatus: (opts?: { autoLoadCloudProfile?: boolean }) => Promise<void>;
  logout: () => Promise<void>;
}

export function getSafeAvatarUrl(raw: string | null | undefined): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (/^https:\/\//i.test(trimmed)) {
    return trimmed;
  }
  if (/^data:image\/(png|jpe?g|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(trimmed)) {
    return trimmed;
  }
  return null;
}

export const useAuthStore = create<AuthState>((set) => ({
  loading: true,
  configured: true,
  connected: false,
  user: null,

  refreshAuthStatus: async (opts) => {
    try {
      const res = await fetch('/api/auth/status', {
        credentials: 'include',
      });
      if (!res.ok) {
        set({ loading: false, connected: false, user: null });
        return;
      }

      const data = (await res.json()) as {
        configured?: boolean;
        connected?: boolean;
        user?: AuthUserProfile | null;
      };

      const connected = Boolean(data.connected && data.user);
      const user = connected ? data.user! : null;

      set({
        loading: false,
        configured: data.configured !== false,
        connected,
        user,
      });

      if (connected && user) {
        const prog = useProgressionStore.getState();
        const fallbackDisplayName =
          user.fullName || user.email?.split('@')[0] || 'Pembalap Jakarta';

        if (!prog.playerName || prog.playerName === 'Warga Jakarta') {
          prog.setPlayerIdentity(fallbackDisplayName);
        }

        if (opts?.autoLoadCloudProfile) {
          await loadProfileFromDatabase();
        }
      }
    } catch {
      set({ loading: false, connected: false, user: null });
    }
  },

  logout: async () => {
    try {
      await fetch('/api/auth/logout', {
        method: 'POST',
        credentials: 'include',
      });
    } catch {
      // Ignore network errors on logout
    }
    set({ connected: false, user: null });
  },
}));
