import React from 'react';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowLeft, Bug, CheckCircle2, Clock, MessageSquare } from 'lucide-react';
import { requireAuthentication } from '@/lib/auth/guards';
import { getBugReportDetails } from '@/lib/bug-reports/service';
import type { Metadata } from 'next';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export const metadata: Metadata = {
  title: 'Issue Report Details',
  description: 'View details and resolution updates for your submitted Oven Xpress report.',
};

interface CustomerReportDetailPageProps {
  params: Promise<{ id: string }>;
}

export default async function CustomerReportDetailPage({
  params,
}: CustomerReportDetailPageProps) {
  const { id } = await params;
  const user = await requireAuthentication(`/account/reports/${id}`);
  const report = await getBugReportDetails(id, user);

  if (!report) {
    notFound();
  }

  const isResolved = report.status === 'RESOLVED' || report.status === 'CLOSED';

  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
      <div className="flex items-center justify-between border-b border-border/60 pb-4">
        <Link
          href="/account/reports"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="size-3.5" />
          <span>Back to My Reports</span>
        </Link>

        <span
          className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold ${
            isResolved
              ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400'
              : 'bg-amber-500/15 text-amber-700 dark:text-amber-400'
          }`}
        >
          {isResolved ? <CheckCircle2 className="size-3.5" /> : <Clock className="size-3.5" />}
          <span>{report.status}</span>
        </span>
      </div>

      <div className="rounded-2xl border border-border/70 bg-card p-5 sm:p-6 space-y-5 shadow-xs">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <Bug className="size-3.5 text-primary" />
            <span className="font-mono font-bold text-foreground">{report.reportNumber}</span>
            <span>•</span>
            <span className="uppercase font-semibold">{report.category}</span>
            <span>•</span>
            <span>
              {new Date(report.createdAt).toLocaleString('en-IN', {
                timeZone: 'Asia/Kolkata',
                dateStyle: 'medium',
                timeStyle: 'short',
              })}{' '}
              IST
            </span>
          </div>
          <h1 className="text-xl font-black text-foreground">{report.title}</h1>
        </div>

        <div className="rounded-xl bg-muted/40 border border-border/60 p-4 space-y-1.5">
          <h2 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
            Description
          </h2>
          <p className="text-sm text-foreground whitespace-pre-wrap leading-relaxed">
            {report.description}
          </p>
        </div>

        {report.resolutionNote && (
          <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/30 p-4 space-y-1.5">
            <h2 className="text-xs font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400 flex items-center gap-1.5">
              <MessageSquare className="size-3.5" />
              <span>Support Team Update</span>
            </h2>
            <p className="text-sm text-foreground whitespace-pre-wrap">{report.resolutionNote}</p>
            {report.resolvedAt && (
              <p className="text-[11px] text-muted-foreground">
                Updated{' '}
                {new Date(report.resolvedAt).toLocaleString('en-IN', {
                  timeZone: 'Asia/Kolkata',
                  dateStyle: 'medium',
                  timeStyle: 'short',
                })}{' '}
                IST
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
