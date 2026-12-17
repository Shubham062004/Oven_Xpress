'use client';

import { useEffect } from 'react';
import * as Sentry from '@sentry/nextjs';

export default function RootGlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    Sentry.captureException(error);
  }, [error]);

  return (
    <html lang="en">
      <body className="min-h-screen flex items-center justify-center bg-[#090707] text-[#F5F5F5] p-6">
        <div className="max-w-md w-full rounded-2xl border border-[#29211D] bg-[#130D0B] p-6 text-center space-y-4">
          <h1 className="text-xl font-bold">Something went wrong</h1>
          <p className="text-sm text-[#A8A29E]">
            We hit an unexpected error. Our team has been notified cleanly without sharing personal info.
          </p>
          <button
            type="button"
            onClick={() => reset()}
            className="px-4 py-2 rounded-xl bg-[#F4511E] text-white text-sm font-semibold cursor-pointer"
          >
            Reload Application
          </button>
        </div>
      </body>
    </html>
  );
}
