import { useEffect } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { refreshAccessToken } from '@/api/client';
import { useAuthStore } from '@/store/auth.store';
import { LiveMatchPage } from '@/pages/LiveMatchPage';
import { LoginPage, RegisterPage } from '@/pages/AuthPages';
import { LeaderboardPage } from '@/pages/LeaderboardPage';
import { PredictionsPage } from '@/pages/PredictionsPage';
import { ChatPage } from '@/pages/ChatPage';
import { AskPage } from '@/pages/AskPage';
import { AdminPage } from '@/pages/AdminPage';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 10_000,
      retry: 1,
    },
  },
});

function AuthBootstrap({ children }: { children: React.ReactNode }) {
  const initialized = useAuthStore((s) => s.initialized);
  const setInitialized = useAuthStore((s) => s.setInitialized);

  useEffect(() => {
    if (!initialized) {
      refreshAccessToken().finally(() => setInitialized(true));
    }
  }, [initialized, setInitialized]);

  return <>{children}</>;
}

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <AuthBootstrap>
          <Routes>
            <Route path="/" element={<Navigate to="/matches/demo" replace />} />
            <Route path="/matches/:matchId" element={<LiveMatchPage />} />
            <Route path="/predictions" element={<PredictionsPage />} />
            <Route path="/leaderboard" element={<LeaderboardPage />} />
            <Route path="/chat" element={<ChatPage />} />
            <Route path="/ask" element={<AskPage />} />
            <Route path="/login" element={<LoginPage />} />
            <Route path="/register" element={<RegisterPage />} />
            <Route path="/admin" element={<AdminPage />} />
            <Route path="*" element={<Navigate to="/matches/demo" replace />} />
          </Routes>
        </AuthBootstrap>
      </BrowserRouter>
    </QueryClientProvider>
  );
}

export default App;
