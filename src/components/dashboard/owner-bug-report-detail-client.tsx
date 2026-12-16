'use client';

import React, { useState, useTransition } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  ArrowLeft,
  Building2,
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  ExternalLink,
  EyeOff,
  Image as ImageIcon,
  Lock,
  Mail,
  MessageSquare,
  RotateCcw,
  RotateCw,
  Send,
  XCircle,
} from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  BUG_CATEGORIES,
  type BugReportStatus,
} from '@/lib/validations/bug-reports';
import type { BugReportItem } from '@/lib/bug-reports/service';
import {
  creatorUpdateBugReportStatusAction,
  updateBugReportStatusAction,
} from '@/lib/bug-reports/actions';
import {
  canCloseBugReport,
  canReopenBugReport,
  extractBugReportOrigin,
  formatOriginSummary,
  INTERNAL_ORIGIN_METADATA_KEYS,
} from '@/lib/bug-reports/helpers';
import { cn } from '@/lib/utils';

interface OwnerBugReportDetailClientProps {
  report: BugReportItem;
  isOwner?: boolean;
  ownerName?: string;
  currentUserId?: string | null;
  rolePrefix?: string;
}

function formatIstTimestamp(isoDate: string): string {
  return `${new Date(isoDate).toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })} IST`;
}

export function OwnerBugReportDetailClient({
  report: initialReport,
  isOwner = true,
  ownerName,
  currentUserId = null,
  rolePrefix,
}: OwnerBugReportDetailClientProps) {
  const resolvedOwnerName = ownerName?.trim() || 'Owner';
  const resolvedRolePrefix = rolePrefix || (isOwner ? 'owner' : 'staff');
  const [report, setReport] = useState<BugReportItem>(initialReport);
  const [selectedStatus, setSelectedStatus] = useState<BugReportStatus>(
    initialReport.status
  );
  const [replyMessage, setReplyMessage] = useState('');
  const [isPending, startTransition] = useTransition();
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);
  const [isImageModalOpen, setIsImageModalOpen] = useState(false);

  const actor = currentUserId
    ? { id: currentUserId, role: isOwner ? 'OWNER' : resolvedRolePrefix.toUpperCase() }
    : null;
  const isCreator = Boolean(
    currentUserId && report.userId && report.userId === currentUserId
  );
  const canClose = canCloseBugReport(actor, report);
  const canReopen = canReopenBugReport(actor, report);

  const origin = extractBugReportOrigin(
    report.deviceInfo,
    report.user,
    report.pageUrl
  );
  const originSummary = formatOriginSummary(origin);
  const rawDiagnostics = report.deviceInfo
    ? Object.entries(report.deviceInfo).filter(
        ([key]) => !INTERNAL_ORIGIN_METADATA_KEYS.has(key)
      )
    : [];

  const handleOwnerSubmitReply = (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);

    startTransition(async () => {
      const trimmed = replyMessage.trim();
      const res = await updateBugReportStatusAction(report.id, {
        status: selectedStatus,
        resolutionNote: trimmed || undefined,
      });

      if (res.success && res.data) {
        setReport(res.data);
        setSelectedStatus(res.data.status);
        setReplyMessage('');
        setFeedback({
          type: 'success',
          message: trimmed
            ? 'Reply sent and report status updated.'
            : `Report status updated to ${res.data.status}.`,
        });
      } else {
        setFeedback({
          type: 'error',
          message: res.error || 'Failed to update report.',
        });
      }
    });
  };

  const handleCloseReport = () => {
    setFeedback(null);
    startTransition(async () => {
      const res = isCreator
        ? await creatorUpdateBugReportStatusAction(report.id, { action: 'CLOSE' })
        : await updateBugReportStatusAction(report.id, {
            status: 'CLOSED',
            resolutionNote: replyMessage.trim() || undefined,
          });

      if (res.success && res.data) {
        setReport(res.data);
        setSelectedStatus(res.data.status);
        setReplyMessage('');
        setFeedback({
          type: 'success',
          message: 'Report closed.',
        });
      } else {
        setFeedback({
          type: 'error',
          message: res.error || 'Could not close report.',
        });
      }
    });
  };

  const handleReopenReport = () => {
    setFeedback(null);
    startTransition(async () => {
      const res = await creatorUpdateBugReportStatusAction(report.id, {
        action: 'REOPEN',
      });

      if (res.success && res.data) {
        setReport(res.data);
        setSelectedStatus(res.data.status);
        setFeedback({
          type: 'success',
          message: 'Report reopened and Owner notified.',
        });
      } else {
        setFeedback({
          type: 'error',
          message: res.error || 'Could not reopen report.',
        });
      }
    });
  };

  const getStatusBadge = (status: BugReportStatus) => {
    switch (status) {
      case 'OPEN':
        return (
          <Badge className="bg-amber-500/15 text-amber-700 dark:text-amber-400 border-amber-500/30 gap-1 font-semibold">
            <Clock className="w-3.5 h-3.5" /> Open
          </Badge>
        );
      case 'IN_PROGRESS':
        return (
          <Badge className="bg-blue-500/15 text-blue-700 dark:text-blue-400 border-blue-500/30 gap-1 font-semibold">
            <RotateCw className="w-3.5 h-3.5 animate-spin" /> In Progress
          </Badge>
        );
      case 'RESOLVED':
        return (
          <Badge className="bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/30 gap-1 font-semibold">
            <CheckCircle2 className="w-3.5 h-3.5" /> Resolved
          </Badge>
        );
      case 'CLOSED':
        return (
          <Badge className="bg-slate-500/15 text-slate-700 dark:text-slate-400 border-slate-500/30 gap-1 font-semibold">
            <XCircle className="w-3.5 h-3.5" /> Closed
          </Badge>
        );
    }
  };

  const categoryMeta = BUG_CATEGORIES.find((c) => c.value === report.category);
  const senderName = origin.actualReporterName || report.user?.name || report.reporterName || 'Staff Member';
  const senderEmail = origin.actualReporterEmail || report.user?.email || report.reporterEmail;

  return (
    <div className="space-y-5 max-w-4xl mx-auto">
      {/* Top Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          href={`/${resolvedRolePrefix}/bug-reports`}
          className="inline-flex items-center gap-2 text-xs sm:text-sm font-semibold text-muted-foreground hover:text-foreground transition-colors group"
        >
          <ArrowLeft className="w-4 h-4 transition-transform group-hover:-translate-x-1" />
          <span>{isOwner ? 'Back to Reports' : 'Back to My Reports'}</span>
        </Link>

        <div className="flex flex-wrap items-center gap-2.5">
          {getStatusBadge(report.status)}

          {canClose && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isPending}
              onClick={handleCloseReport}
              className="rounded-xl h-8 px-3 text-xs font-semibold border-destructive/40 text-destructive hover:bg-destructive/10 gap-1.5"
            >
              <Lock className="w-3.5 h-3.5" />
              <span>Close Report</span>
            </Button>
          )}

          {canReopen && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isPending}
              onClick={handleReopenReport}
              className="rounded-xl h-8 px-3 text-xs font-semibold border-primary/50 text-primary hover:bg-primary/10 gap-1.5"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reopen Report</span>
            </Button>
          )}
        </div>
      </div>

      {feedback && (
        <div
          className={cn(
            'p-3.5 rounded-2xl text-xs sm:text-sm font-medium flex items-center gap-2.5',
            feedback.type === 'success'
              ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border border-emerald-500/30'
              : 'bg-rose-500/15 text-rose-700 dark:text-rose-400 border border-rose-500/30'
          )}
        >
          {feedback.type === 'success' ? (
            <Check className="w-4 h-4 shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0" />
          )}
          <span>{feedback.message}</span>
        </div>
      )}

      {/* Email-Style Report Thread Card */}
      <Card className="rounded-2xl border border-border/80 shadow-xs overflow-hidden">
        {/* Email Subject Header */}
        <div className="p-5 sm:p-6 border-b border-border/50 space-y-3.5 bg-card">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-xs font-bold text-primary">
                {report.reportNumber}
              </span>
              <Badge
                variant="outline"
                className={cn(
                  'text-[11px] font-medium',
                  report.category === 'PERSONAL_ISSUE' &&
                    'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/30'
                )}
              >
                {categoryMeta?.label || report.category}
              </Badge>
              {origin.isAnonymous && (
                <Badge className="bg-violet-500/15 text-violet-700 dark:text-violet-300 border-violet-500/30 gap-1 text-[11px] font-semibold">
                  <EyeOff className="w-3 h-3" />
                  Sent as Anonymous
                </Badge>
              )}
            </div>

            <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <Calendar className="w-3.5 h-3.5" />
              <span>Posted {formatIstTimestamp(report.createdAt)}</span>
            </div>
          </div>

          <div className="space-y-1">
            <span className="block text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              Subject
            </span>
            <h1 className="text-lg sm:text-xl font-bold text-foreground leading-snug">
              {report.title}
            </h1>
          </div>

          {/* Email From / To Envelope Strip */}
          <div className="rounded-xl bg-muted/30 border border-border/60 p-3.5 space-y-1.5 text-xs">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span className="text-muted-foreground font-medium w-14 shrink-0">
                From:
              </span>
              {isCreator && !isOwner ? (
                <span className="font-semibold text-foreground">
                  You{origin.isAnonymous ? ' (Sent as Anonymous)' : ''}
                </span>
              ) : origin.isAnonymous ? (
                <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span className="font-semibold text-violet-700 dark:text-violet-300">
                    Sent as Anonymous
                  </span>
                  {isOwner && (
                    <span className="text-foreground font-medium">
                      • Sent by {senderName}
                      {senderEmail ? ` (${senderEmail})` : ''}
                    </span>
                  )}
                </span>
              ) : (
                <span className="font-semibold text-foreground">
                  {senderName}
                  {senderEmail && (
                    <span className="font-normal text-muted-foreground">
                      {' '}
                      &lt;{senderEmail}&gt;
                    </span>
                  )}
                </span>
              )}

              {originSummary && (
                <span className="inline-flex items-center gap-1 text-[11px] font-medium text-primary bg-primary/10 px-2 py-0.5 rounded-full">
                  <Building2 className="w-3 h-3" />
                  <span>{originSummary}</span>
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span className="text-muted-foreground font-medium w-14 shrink-0">
                To:
              </span>
              <span className="font-medium text-foreground flex items-center gap-1.5">
                <Mail className="w-3.5 h-3.5 text-primary" />
                <span>{resolvedOwnerName}</span>
                <span className="text-[11px] font-normal text-muted-foreground">
                  (Owner)
                </span>
              </span>
            </div>
          </div>
        </div>

        {/* Email Body */}
        <CardContent className="p-5 sm:p-6 space-y-6">
          <div className="space-y-1.5">
            <span className="block text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              Message
            </span>
            <div className="text-sm text-foreground leading-relaxed whitespace-pre-wrap">
              {report.description}
            </div>
          </div>

          {report.screenshotUrl && (
            <div className="pt-2 border-t border-border/40 space-y-2">
              <div className="inline-flex items-center gap-2 rounded-xl border border-border/70 bg-muted/20 p-2">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={report.screenshotUrl}
                  alt="Attached screenshot"
                  className="w-12 h-12 rounded-lg object-cover border border-border/50"
                />
                <div className="pr-2 space-y-0.5">
                  <p className="text-xs font-medium text-foreground flex items-center gap-1">
                    <ImageIcon className="w-3.5 h-3.5 text-primary" />
                    <span>Attached Screenshot</span>
                  </p>
                  <button
                    type="button"
                    onClick={() => setIsImageModalOpen(true)}
                    className="text-[11px] text-primary hover:underline inline-flex items-center gap-1 cursor-pointer"
                  >
                    <span>Open full image</span>
                    <ExternalLink className="w-3 h-3" />
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Replies & Responses Thread */}
          <div className="pt-4 border-t border-border/60 space-y-3">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
              <MessageSquare className="w-3.5 h-3.5 text-primary" />
              <span>Replies &amp; Updates</span>
            </h2>

            {report.replies.length === 0 ? (
              <div className="rounded-xl border border-dashed border-border/70 bg-muted/15 px-4 py-4 text-xs text-muted-foreground">
                No reply or response yet.
              </div>
            ) : (
              <div className="space-y-3">
                {report.replies.map((entry) => {
                  const isOwnerReply = entry.authorRole.toUpperCase() === 'OWNER';
                  const displayAuthor =
                    !isOwnerReply && origin.isAnonymous && !isOwner
                      ? 'You (Anonymous)'
                      : !isOwnerReply && origin.isAnonymous && isOwner
                        ? `Anonymous (${senderName})`
                        : isOwnerReply
                          ? `Owner • ${entry.authorName}`
                          : entry.authorName;

                  return (
                    <div
                      key={entry.id}
                      className={cn(
                        'rounded-xl border p-4 space-y-2 text-sm',
                        entry.kind === 'CLOSED'
                          ? 'bg-muted/30 border-border/70'
                          : entry.kind === 'REOPENED'
                            ? 'bg-amber-500/10 border-amber-500/25'
                            : 'bg-primary/5 border-primary/20'
                      )}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-foreground">
                            {displayAuthor}
                          </span>
                          <span
                            className={cn(
                              'px-2 py-0.5 rounded-full text-[10px] font-semibold border',
                              entry.kind === 'CLOSED'
                                ? 'bg-slate-500/15 text-slate-700 dark:text-slate-300 border-slate-500/30'
                                : entry.kind === 'REOPENED'
                                  ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30'
                                  : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                            )}
                          >
                            {entry.kind === 'CLOSED'
                              ? 'Closed'
                              : entry.kind === 'REOPENED'
                                ? 'Reopened'
                                : 'Reply'}
                          </span>
                        </div>
                        <span className="text-[11px] text-muted-foreground">
                          {formatIstTimestamp(entry.createdAt)}
                        </span>
                      </div>

                      <p className="text-sm text-foreground whitespace-pre-wrap leading-relaxed">
                        {entry.message}
                      </p>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Owner Reply Composer */}
          {isOwner && (
            <form
              onSubmit={handleOwnerSubmitReply}
              className="pt-4 border-t border-border/60 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Label
                  htmlFor="owner-reply-box"
                  className="text-xs sm:text-sm font-semibold text-foreground"
                >
                  Reply / Response
                </Label>
                <div className="flex items-center gap-2">
                  <span className="text-[11px] text-muted-foreground">Status:</span>
                  <Select
                    value={selectedStatus}
                    onValueChange={(val) => setSelectedStatus(val as BugReportStatus)}
                  >
                    <SelectTrigger className="h-8 w-36 rounded-xl text-xs">
                      <SelectValue placeholder="Select Status" />
                    </SelectTrigger>
                    <SelectContent className="rounded-xl">
                      <SelectItem value="OPEN">Open</SelectItem>
                      <SelectItem value="IN_PROGRESS">In Progress</SelectItem>
                      <SelectItem value="RESOLVED">Resolved</SelectItem>
                      <SelectItem value="CLOSED">Closed</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <Textarea
                id="owner-reply-box"
                placeholder="Write a reply or response to send back..."
                rows={3}
                maxLength={5000}
                value={replyMessage}
                onChange={(e) => setReplyMessage(e.target.value)}
                className="rounded-xl text-xs sm:text-sm resize-none"
              />

              <div className="flex justify-end">
                <Button
                  type="submit"
                  disabled={isPending}
                  size="sm"
                  className="rounded-xl h-9 px-4 text-xs font-semibold gap-1.5"
                >
                  {isPending ? (
                    <>
                      <RotateCw className="w-3.5 h-3.5 animate-spin" />
                      <span>Sending...</span>
                    </>
                  ) : (
                    <>
                      <Send className="w-3.5 h-3.5" />
                      <span>Send Reply</span>
                    </>
                  )}
                </Button>
              </div>
            </form>
          )}

          {/* Optional Technical Diagnostics (Owner-only, non-Personal technical bugs, collapsed) */}
          {isOwner &&
            report.category !== 'PERSONAL_ISSUE' &&
            (report.pageUrl || report.userAgent || rawDiagnostics.length > 0) && (
              <details className="pt-3 border-t border-border/40 text-xs text-muted-foreground">
                <summary className="cursor-pointer font-medium hover:text-foreground select-none">
                  Technical Diagnostics (URL &amp; Device Info)
                </summary>
                <div className="mt-3 space-y-2 rounded-xl bg-muted/20 border border-border/50 p-3">
                  {report.pageUrl && (
                    <p className="font-mono text-[11px] break-all">
                      <span className="font-semibold text-foreground">Page: </span>
                      {report.pageUrl}
                    </p>
                  )}
                  {report.userAgent && (
                    <p className="font-mono text-[11px] break-all">
                      <span className="font-semibold text-foreground">User Agent: </span>
                      {report.userAgent}
                    </p>
                  )}
                  {rawDiagnostics.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {rawDiagnostics.map(([key, val]) => (
                        <span
                          key={key}
                          className="px-2 py-0.5 rounded bg-card border border-border/60 font-mono text-[11px]"
                        >
                          {key}: {String(val)}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </details>
            )}
        </CardContent>
      </Card>

      {/* High-Resolution Screenshot Modal */}
      {isImageModalOpen && report.screenshotUrl && (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setIsImageModalOpen(false)}
        >
          <div
            className="relative bg-card rounded-2xl max-w-4xl max-h-[90vh] overflow-hidden border border-border shadow-2xl p-2"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between p-3 border-b border-border/40">
              <span className="font-mono text-xs font-bold text-foreground">
                {report.reportNumber} — Screenshot Attachment
              </span>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setIsImageModalOpen(false)}
                className="rounded-xl h-8 px-2.5 text-xs"
              >
                Close
              </Button>
            </div>
            <div className="p-2 overflow-auto max-h-[75vh] flex items-center justify-center bg-black/10">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={report.screenshotUrl}
                alt="Full resolution bug screenshot"
                className="max-w-full h-auto rounded-lg object-contain"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
