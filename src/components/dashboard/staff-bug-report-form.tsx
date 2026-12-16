'use client';

import React, { useRef, useState } from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  Bug,
  Building2,
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  Paperclip,
  RotateCw,
  ShieldAlert,
  X,
} from 'lucide-react';
import type { BugReportCategory } from '@prisma/client';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { STAFF_BUG_CATEGORIES } from '@/lib/validations/bug-reports';
import { HONEYPOT_FIELD_NAME } from '@/lib/security/constants';
import { submitBugReportAction } from '@/lib/bug-reports/actions';
import { cn } from '@/lib/utils';

interface StaffBugReportFormProps {
  rolePrefix: string;
  reporterContext: {
    name: string;
    role: string;
    branchName: string | null;
    branchCode: string | null;
    designation: string | null;
  };
}

export function StaffBugReportForm({
  rolePrefix,
  reporterContext,
}: StaffBugReportFormProps) {
  const [category, setCategory] = useState<BugReportCategory | ''>('');
  const [description, setDescription] = useState('');
  const [title, setTitle] = useState('');
  const [isAnonymous, setIsAnonymous] = useState(false);

  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [honeypot, setHoneypot] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState<{
    id: string;
    reportNumber: string;
    wasAnonymous: boolean;
    category: BugReportCategory;
  } | null>(null);

  const isPersonalIssue = category === 'PERSONAL_ISSUE';
  const backHref = `/${rolePrefix}/bug-reports`;

  const resetForm = () => {
    setSubmitted(null);
    setCategory('');
    setDescription('');
    setTitle('');
    setIsAnonymous(false);
    setError(null);
    setFile(null);
    setPreviewUrl(null);
    setFileError(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handleCategoryChange = (value: string | null) => {
    if (!value) return;
    const nextCategory = value as BugReportCategory;
    setCategory(nextCategory);
    setError(null);

    if (nextCategory === 'PERSONAL_ISSUE') {
      setTitle('');
      setFile(null);
      setPreviewUrl(null);
      setFileError(null);
    } else {
      setIsAnonymous(false);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setFileError(null);
    const selected = e.target.files?.[0];
    if (!selected) return;

    const allowedTypes = ['image/png', 'image/jpeg', 'image/jpg', 'image/webp'];
    if (!allowedTypes.includes(selected.type)) {
      setFileError('Please select a PNG, JPG, or WEBP image.');
      return;
    }

    if (selected.size > 5 * 1024 * 1024) {
      setFileError('Screenshot size must be under 5MB.');
      return;
    }

    setFile(selected);
    const reader = new FileReader();
    reader.onloadend = () => {
      setPreviewUrl(reader.result as string);
    };
    reader.readAsDataURL(selected);
  };

  const clearFile = () => {
    setFile(null);
    setPreviewUrl(null);
    setFileError(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!category) {
      setError('Please select an issue category first.');
      return;
    }

    const trimmedDesc = description.trim();
    if (trimmedDesc.length < 10) {
      setError('Please write at least 10 characters explaining the issue.');
      return;
    }

    setIsSubmitting(true);
    try {
      const formData = new FormData();
      formData.append('category', category);
      formData.append('description', trimmedDesc);
      formData.append('originPath', window.location.pathname);
      formData.append('pageUrl', window.location.href);
      formData.append(HONEYPOT_FIELD_NAME, honeypot);

      if (isPersonalIssue) {
        formData.append('isAnonymous', isAnonymous ? 'true' : 'false');
      } else {
        if (title.trim()) {
          formData.append('title', title.trim());
        }
        if (file) {
          formData.append('screenshot', file);
        }
      }

      const clientDiag = {
        viewport: `${window.innerWidth}x${window.innerHeight}`,
        screen: `${window.screen.width}x${window.screen.height}`,
        platform: navigator.platform || 'unknown',
      };
      formData.append('deviceInfo', JSON.stringify(clientDiag));

      const res = await submitBugReportAction(formData);
      if (res.success && res.data) {
        setSubmitted({
          id: res.data.id,
          reportNumber: res.data.reportNumber || res.reportNumber || 'Submitted',
          wasAnonymous: isPersonalIssue && isAnonymous,
          category,
        });
      } else {
        setError(res.error || 'Could not submit your report. Please try again.');
      }
    } catch {
      setError('Something went wrong while submitting. Please try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  if (submitted) {
    return (
      <div className="max-w-2xl mx-auto space-y-6 py-4">
        <Card className="rounded-2xl border border-border/80 shadow-xs">
          <CardContent className="p-6 sm:p-8 text-center space-y-5">
            <div className="w-14 h-14 mx-auto rounded-2xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center border border-emerald-500/25">
              <CheckCircle2 className="w-7 h-7" />
            </div>

            <div className="space-y-1.5">
              <p className="text-xs font-mono font-bold text-primary">
                {submitted.reportNumber}
              </p>
              <h2 className="text-xl font-bold text-foreground">
                {submitted.category === 'PERSONAL_ISSUE'
                  ? 'Personal Issue Sent to Owner'
                  : 'Bug Report Submitted'}
              </h2>
              <p className="text-xs sm:text-sm text-muted-foreground max-w-md mx-auto">
                {submitted.wasAnonymous
                  ? 'Your report has been marked as Anonymous and routed to the Owner with your branch origin details.'
                  : 'Your report has been sent to the Owner with your branch origin details.'}
              </p>
            </div>

            <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
              <Link
                href={`/${rolePrefix}/bug-reports/${submitted.id}`}
                className={buttonVariants({
                  variant: 'default',
                  size: 'sm',
                  className: 'rounded-xl h-10 px-4 text-xs font-semibold',
                })}
              >
                View Report Details
              </Link>
              <Link
                href={backHref}
                className={buttonVariants({
                  variant: 'outline',
                  size: 'sm',
                  className: 'rounded-xl h-10 px-4 text-xs font-semibold',
                })}
              >
                Back to Reports
              </Link>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={resetForm}
                className="rounded-xl h-10 px-3 text-xs gap-1.5"
              >
                <RotateCw className="w-3.5 h-3.5" />
                Submit Another
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  const originLabel = [
    reporterContext.branchName
      ? reporterContext.branchCode
        ? `${reporterContext.branchName} (${reporterContext.branchCode})`
        : reporterContext.branchName
      : 'Central Portal',
    reporterContext.role.toUpperCase(),
  ].join(' • ');

  return (
    <div className="max-w-2xl mx-auto space-y-5 py-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          href={backHref}
          className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-medium text-muted-foreground hover:text-foreground transition-colors group"
        >
          <ArrowLeft className="w-4 h-4 transition-transform group-hover:-translate-x-0.5" />
          <span>Back to Reports</span>
        </Link>

        <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground bg-card px-3 py-1.5 rounded-full border border-border/70">
          <Building2 className="w-3.5 h-3.5 text-primary" />
          <span>{originLabel}</span>
        </span>
      </div>

      <Card className="rounded-2xl border border-border/80 shadow-xs">
        <CardHeader className="pb-4 border-b border-border/40">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-primary/10 text-primary border border-primary/20">
              <Bug className="w-4 h-4" />
            </div>
            <div>
              <CardTitle className="text-lg font-bold text-foreground">
                Report an Issue
              </CardTitle>
              <CardDescription className="text-xs">
                First pick a category, then write your message.
              </CardDescription>
            </div>
          </div>
        </CardHeader>

        <CardContent className="pt-5">
          <form onSubmit={handleSubmit} className="space-y-5">
            {error && (
              <div className="rounded-xl border border-destructive/30 bg-destructive/10 px-3.5 py-2.5 text-xs text-destructive font-medium flex items-center gap-2">
                <ShieldAlert className="w-4 h-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            {/* Step 1: Category Selection */}
            <div className="space-y-2">
              <Label htmlFor="staff-bug-category" className="text-xs sm:text-sm font-semibold">
                Select Category <span className="text-destructive">*</span>
              </Label>
              <Select value={category} onValueChange={handleCategoryChange}>
                <SelectTrigger id="staff-bug-category" className="h-11 rounded-xl w-full">
                  <SelectValue placeholder="Choose a category..." />
                </SelectTrigger>
                <SelectContent className="rounded-xl">
                  {STAFF_BUG_CATEGORIES.map((cat) => (
                    <SelectItem
                      key={cat.value}
                      value={cat.value}
                      label={cat.label}
                      className="py-2.5"
                    >
                      <div className="flex flex-col text-left">
                        <span className="font-medium text-xs sm:text-sm">{cat.label}</span>
                        <span className="text-[11px] text-muted-foreground font-normal">
                          {cat.description}
                        </span>
                      </div>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {!category && (
              <p className="text-xs text-muted-foreground rounded-xl border border-dashed border-border/70 bg-muted/20 px-4 py-5 text-center">
                Select a category above to continue. Choose{' '}
                <span className="font-semibold text-foreground">Personal Issue</span> to send a
                direct message to the Owner.
              </p>
            )}

            {/* Step 2A: Personal Issue — strictly Long Paragraph + Anonymous Button */}
            {category === 'PERSONAL_ISSUE' && (
              <>
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <Label
                      htmlFor="personal-issue-paragraph"
                      className="text-xs sm:text-sm font-semibold"
                    >
                      Your Message <span className="text-destructive">*</span>
                    </Label>
                    <span className="text-[11px] text-muted-foreground">
                      {description.length}/5000
                    </span>
                  </div>
                  <Textarea
                    id="personal-issue-paragraph"
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Write clearly about your personal, shift, workplace, or team concern..."
                    rows={7}
                    maxLength={5000}
                    required
                    className="rounded-xl text-xs sm:text-sm leading-relaxed"
                  />
                </div>

                {/* Anonymous Button directly below the paragraph */}
                <button
                  type="button"
                  onClick={() => setIsAnonymous((prev) => !prev)}
                  aria-pressed={isAnonymous}
                  className={cn(
                    'w-full rounded-xl border px-4 py-3 text-left transition-all flex items-center justify-between gap-3 cursor-pointer',
                    isAnonymous
                      ? 'border-amber-500/60 bg-amber-500/10 text-foreground shadow-xs'
                      : 'border-border/80 bg-muted/20 text-muted-foreground hover:bg-muted/40 hover:text-foreground'
                  )}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className={cn(
                        'w-9 h-9 rounded-lg flex items-center justify-center shrink-0 border',
                        isAnonymous
                          ? 'bg-amber-500/20 text-amber-600 dark:text-amber-400 border-amber-500/40'
                          : 'bg-background text-muted-foreground border-border/60'
                      )}
                    >
                      {isAnonymous ? (
                        <EyeOff className="w-4 h-4" />
                      ) : (
                        <Eye className="w-4 h-4" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs sm:text-sm font-semibold text-foreground flex items-center gap-1.5">
                        <span>Send as Anonymous</span>
                        {isAnonymous && (
                          <span className="text-[10px] font-bold uppercase tracking-wide px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-700 dark:text-amber-300">
                            Enabled
                          </span>
                        )}
                      </p>
                      <p className="text-[11px] text-muted-foreground mt-0.5">
                        {isAnonymous
                          ? 'Marked as Anonymous for privacy, while branch origin & internal submission record are preserved for the Owner.'
                          : 'Click to mark this report as Anonymous before sending.'}
                      </p>
                    </div>
                  </div>

                  <span
                    className={cn(
                      'text-xs font-semibold px-3 py-1.5 rounded-lg shrink-0 border',
                      isAnonymous
                        ? 'bg-amber-500 text-white border-amber-600'
                        : 'bg-background text-foreground border-border'
                    )}
                  >
                    {isAnonymous ? 'Anonymous On' : 'Off'}
                  </span>
                </button>
              </>
            )}

            {/* Step 2B: Simplified Technical Bug Report */}
            {category && category !== 'PERSONAL_ISSUE' && (
              <>
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <Label
                      htmlFor="staff-bug-description"
                      className="text-xs sm:text-sm font-semibold"
                    >
                      What went wrong? <span className="text-destructive">*</span>
                    </Label>
                    <span className="text-[11px] text-muted-foreground">
                      {description.length}/5000
                    </span>
                  </div>
                  <Textarea
                    id="staff-bug-description"
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Briefly describe what happened and how we can reproduce it..."
                    rows={5}
                    maxLength={5000}
                    required
                    className="rounded-xl text-xs sm:text-sm leading-relaxed"
                  />
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <Label htmlFor="staff-bug-title" className="text-xs font-medium text-muted-foreground">
                      Short Title (Optional)
                    </Label>
                    <span className="text-[11px] text-muted-foreground">
                      {title.length}/120
                    </span>
                  </div>
                  <Input
                    id="staff-bug-title"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="Optional short headline (auto-generated if empty)"
                    maxLength={120}
                    className="h-10 rounded-xl text-xs sm:text-sm"
                  />
                </div>

                {/* Compact Screenshot Attachment */}
                <div className="space-y-2">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/jpg,image/webp"
                    onChange={handleFileChange}
                    className="hidden"
                  />
                  {previewUrl ? (
                    <div className="rounded-xl border border-border/80 bg-muted/20 p-2.5 flex items-center gap-3">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={previewUrl}
                        alt="Screenshot preview"
                        className="w-12 h-12 rounded-lg object-cover border border-border/50 shrink-0"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-medium truncate">{file?.name}</p>
                        <p className="text-[11px] text-muted-foreground">
                          {file ? `${Math.round(file.size / 1024)} KB` : ''}
                        </p>
                      </div>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        onClick={clearFile}
                        className="h-8 w-8 rounded-lg text-muted-foreground hover:text-destructive"
                        aria-label="Remove screenshot"
                      >
                        <X className="w-4 h-4" />
                      </Button>
                    </div>
                  ) : (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => fileInputRef.current?.click()}
                      className="rounded-xl h-9 text-xs gap-1.5"
                    >
                      <Paperclip className="w-3.5 h-3.5" />
                      <span>Attach Screenshot (Optional)</span>
                    </Button>
                  )}
                  {fileError && (
                    <p className="text-[11px] text-destructive font-medium">{fileError}</p>
                  )}
                </div>
              </>
            )}

            {/* Anti-bot honeypot */}
            <input
              type="text"
              name={HONEYPOT_FIELD_NAME}
              value={honeypot}
              onChange={(e) => setHoneypot(e.target.value)}
              tabIndex={-1}
              autoComplete="off"
              aria-hidden="true"
              className="sr-only"
            />

            {category && (
              <div className="pt-2 space-y-2">
                <Button
                  type="submit"
                  disabled={isSubmitting}
                  className="w-full h-11 rounded-xl text-xs sm:text-sm font-semibold shadow-xs gap-2"
                >
                  {isSubmitting ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Sending Report...</span>
                    </>
                  ) : (
                    <>
                      {isPersonalIssue && isAnonymous ? (
                        <Lock className="w-4 h-4" />
                      ) : (
                        <Bug className="w-4 h-4" />
                      )}
                      <span>
                        {isPersonalIssue
                          ? isAnonymous
                            ? 'Send Anonymous Personal Issue'
                            : 'Send Personal Issue'
                          : 'Submit Bug Report'}
                      </span>
                    </>
                  )}
                </Button>
              </div>
            )}
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
