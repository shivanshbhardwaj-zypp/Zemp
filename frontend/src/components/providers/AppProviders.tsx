'use client';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState } from 'react';
import { Toaster } from 'sonner';
import { TooltipProvider } from '@/components/ui/Tooltip';
import { ApiError } from '@/lib/api/client';

const NO_RETRY_STATUSES = new Set([400, 401, 403, 404, 409, 422]);
// Unreachable / gateway errors while the free Render backend wakes from sleep (~50s+): keep retrying.
const WAKING_STATUSES = new Set([0, 502, 503, 504]);
const isWaking = (error: unknown) => error instanceof ApiError && WAKING_STATUSES.has(error.status);

function createQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        // Dashboards refresh on navigation and after mutations rather than on every tab focus (§168).
        refetchOnWindowFocus: false,
        retry: (failures, error) =>
          isWaking(error) ? failures < 8 : !(error instanceof ApiError && NO_RETRY_STATUSES.has(error.status)) && failures < 2,
        // 1s, 2s, 4s, 8s, then every 15s: ~90s total, enough for a cold start.
        retryDelay: (attempt) => Math.min(1000 * 2 ** attempt, 15_000),
      },
      mutations: { retry: false },
    },
  });
}

export function AppProviders({ children }: { children: React.ReactNode }) {
  const [queryClient] = useState(createQueryClient);
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider delayDuration={300} skipDelayDuration={400}>
        {children}
        <Toaster
          position="bottom-right"
          closeButton
          toastOptions={{
            classNames: {
              toast: '!rounded-md !border-border-subtle !bg-surface !text-ink !shadow-elevated !font-sans',
              description: '!text-ink-muted',
            },
          }}
        />
      </TooltipProvider>
    </QueryClientProvider>
  );
}
