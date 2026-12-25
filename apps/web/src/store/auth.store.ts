import { create } from 'zustand';
import type { UserRole } from '@krikbuzz/shared';

export interface AuthUserDTO {
  id: string;
  email: string;
  username: string;
  role: UserRole;
  isMuted?: boolean;
  mutedUntil?: string | null;
}

interface AuthState {
  user: AuthUserDTO | null;
  accessToken: string | null;
  initialized: boolean;
  setSession: (user: AuthUserDTO, accessToken: string) => void;
  clearSession: () => void;
  setInitialized: (v: boolean) => void;
}

// Access token kept strictly in memory (refresh token rides in HttpOnly cookie)
export const useAuthStore = create<AuthState>((set) => ({
  user: null,
  accessToken: null,
  initialized: false,
  setSession: (user, accessToken) => set({ user, accessToken, initialized: true }),
  clearSession: () => set({ user: null, accessToken: null, initialized: true }),
  setInitialized: (initialized) => set({ initialized }),
}));

