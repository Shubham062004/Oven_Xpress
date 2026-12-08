import React from 'react';
import Link from 'next/link';
import { ArrowLeft, Bug, CheckCircle2, Clock, ExternalLink, PlusCircle } from 'lucide-react';
import { requireAuthentication } from '@/lib/auth/guards';
import { getBugReports } from '@/lib/bug-reports/service';
import type { Metadata } from 'next';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export const metadata: Metadata = {
  title: 'My Bug Reports',
  description: 'Track issue reports submitted from your Oven Xpress account.',
};

export default async function CustomerReportsListPage() {
  const user = await requireAuthentication('/account/reports');
  const { reports } = await getBugReports({ userId: user.id, page: 1, limit: 25 });

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-border/60 pb-4">
        <div className="space-y-1">
          <Link
            href="/account"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft className="size-3.5" />
            <span>Back to Account</span>
          </Link>
          <h1 className="text-2xl font-black tracking-tight text-foreground">My Issue Reports</h1>
          <p className="text-xs text-muted-foreground">
            Track status and technical team updates for reports submitted from your account.
          </p>
        </div>

        <Link
          href="/report-bug"
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-primary text-primary-foreground font-bold text-xs shadow-xs"
        >
          <PlusCircle className="size-3.5" />
          <span>New Report</span>
        </Link>
      </div>

      {reports.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border/80 bg-card/50 p-10 text-center space-y-3">
          <Bug className="size-8 mx-auto text-muted-foreground/50" />
          <div className="space-y-1">
            <p className="font-bold text-sm text-foreground">No submitted reports yet</p>
            <p className="text-xs text-muted-foreground">
              Spotted a bug or checkout issue? Let our engineering team know.
            </p>
          </div>
          <Link
            href="/report-bug"
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-primary text-primary-foreground text-xs font-bold"
          >
            Report an Issue
          </Link>
        </div>
      ) : (
        <div className="space-y-3">
          {reports.map((rep) => {
            const isResolved = rep.status === 'RESOLVED' || rep.status === 'CLOSED';
            return (
              <Link
                key={rep.id}
                href={`/account/reports/${rep.id}`}
                className="block rounded-2xl border border-border/70 bg-card p-4 hover:border-primary/40 transition-all shadow-xs"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-mono text-xs font-bold text-primary">
                        {rep.reportNumber}
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          isResolved
                            ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400'
                            : 'bg-amber-500/15 text-amber-700 dark:text-amber-400'
                        }`}
                      >
                        {isResolved ? (
                          <CheckCircle2 className="size-2.5" />
                        ) : (
                          <Clock className="size-2.5" />
                        )}
                        {rep.status}
                      </span>
                      <span className="text-[10px] font-semibold uppercase bg-muted px-2 py-0.5 rounded">
                        {rep.category}
                      </span>
                    </div>
                    <h2 className="text-sm font-bold text-foreground truncate">{rep.title}</h2>
                    <p className="text-xs text-muted-foreground line-clamp-2">{rep.description}</p>
                  </div>
                  <ExternalLink className="size-4 text-muted-foreground shrink-0 mt-1" />
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
