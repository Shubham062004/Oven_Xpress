'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  Bug,
  Check,
  CheckCircle2,
  Loader2,
  Lock,
  Mail,
  Paperclip,
  ShieldAlert,
  X,
} from 'lucide-react';
import type { BugReportCategory } from '@prisma/client';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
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
  ownerName?: string;
  reporterContext?: {
    name: string;
    role: string;
    branchName: string | null;
    branchCode: string | null;
    designation: string | null;
  };
}

export function StaffBugReportForm({ rolePrefix, ownerName }: StaffBugReportFormProps) {
  const resolvedOwnerName = ownerName?.trim() || 'Owner';
  const [category, setCategory] = useState<BugReportCategory | ''>('');
  const [description, setDescription] = useState('');
  const [title, setTitle] = useState('');
  const [isAnonymous, setIsAnonymous] = useState(false);

  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const activeReaderRef = useRef<FileReader | null>(null);
  const submitLockRef = useRef(false);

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

  useEffect(() => {
    return () => {
      if (activeReaderRef.current && activeReaderRef.current.readyState === FileReader.LOADING) {
        activeReaderRef.current.abort();
      }
      activeReaderRef.current = null;
    };
  }, []);

  const clearFile = () => {
    if (activeReaderRef.current && activeReaderRef.current.readyState === FileReader.LOADING) {
      activeReaderRef.current.abort();
    }
    activeReaderRef.current = null;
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
      clearFile();
    } else {
      setIsAnonymous(false);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setFileError(null);
    const selected = e.target.files?.[0];
    if (!selected) return;

    const allowedTypes = new Set(['image/png', 'image/jpeg', 'image/jpg', 'image/webp']);
    const hasAllowedExt = /\.(png|jpe?g|webp)$/i.test(selected.name);
    if (!allowedTypes.has(selected.type) && !(selected.type === '' && hasAllowedExt)) {
      clearFile();
      setFileError('Please select a PNG, JPG, or WEBP image.');
      return;
    }

    if (selected.size > 5 * 1024 * 1024) {
      clearFile();
      setFileError('Screenshot size must be under 5MB.');
      return;
    }

    if (activeReaderRef.current && activeReaderRef.current.readyState === FileReader.LOADING) {
      activeReaderRef.current.abort();
    }

    setFile(selected);
    const reader = new FileReader();
    activeReaderRef.current = reader;

    reader.onloadend = () => {
      if (activeReaderRef.current !== reader) return;
      activeReaderRef.current = null;
      if (typeof reader.result === 'string') {
        setPreviewUrl(reader.result);
      }
    };

    reader.onerror = () => {
      if (activeReaderRef.current !== reader) return;
      activeReaderRef.current = null;
      clearFile();
      setFileError('Could not read the selected image file.');
    };

    reader.readAsDataURL(selected);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitLockRef.current || isSubmitting) return;
    setError(null);

    if (!category) {
      setError('Please select an issue category first.');
      return;
    }

    const trimmedSubject = title.trim();
    if (trimmedSubject.length < 3) {
      setError('Please enter a subject (at least 3 characters).');
      return;
    }

    const trimmedDesc = description.trim();
    if (trimmedDesc.length < 10) {
      setError('Please write at least 10 characters in the message body.');
      return;
    }

    submitLockRef.current = true;
    setIsSubmitting(true);
    try {
      const formData = new FormData();
      formData.append('category', category);
      formData.append('title', trimmedSubject);
      formData.append('description', trimmedDesc);
      if (typeof window !== 'undefined') {
        formData.append('originPath', window.location.pathname);
        formData.append('pageUrl', window.location.href);
      }
      formData.append(HONEYPOT_FIELD_NAME, honeypot);

      if (isPersonalIssue) {
        formData.append('isAnonymous', isAnonymous ? 'true' : 'false');
      } else {
        if (file) {
          formData.append('screenshot', file);
        }
        if (typeof window !== 'undefined') {
          const clientDiag = {
            viewport: `${window.innerWidth}x${window.innerHeight}`,
            screen: `${window.screen.width}x${window.screen.height}`,
            platform: navigator.platform || 'unknown',
          };
          formData.append('deviceInfo', JSON.stringify(clientDiag));
        }
      }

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
      submitLockRef.current = false;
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
                  ? `Personal Issue Sent to ${resolvedOwnerName}`
                  : 'Bug Report Submitted'}
              </h2>
              <p className="text-xs sm:text-sm text-muted-foreground max-w-md mx-auto">
                {submitted.wasAnonymous
                  ? `Your report has been marked as Anonymous and routed to ${resolvedOwnerName} (Owner) with your branch origin details.`
                  : `Your report has been sent to ${resolvedOwnerName} (Owner) with your branch origin details.`}
              </p>
            </div>

            <div className="flex items-center justify-center pt-2">
              <Link
                href={`/${rolePrefix}/bug-reports/${submitted.id}`}
                className={buttonVariants({
                  variant: 'default',
                  size: 'sm',
                  className: 'rounded-xl h-10 px-5 text-xs font-semibold',
                })}
              >
                View Report
              </Link>
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="max-w-2xl mx-auto space-y-5 py-4">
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
            </div>
          </div>
        </CardHeader>

        <CardContent className="pt-5">
          <form onSubmit={handleSubmit} className="space-y-5">
            {error && (
              <div
                role="alert"
                className="rounded-xl border border-destructive/30 bg-destructive/10 px-3.5 py-2.5 text-xs text-destructive font-medium flex items-center gap-2"
              >
                <ShieldAlert className="w-4 h-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            {/* Step 1: Category Selection */}
            <div className="space-y-2">
              <Label htmlFor="staff-bug-category" className="text-xs sm:text-sm font-semibold">
                Select Category <span className="text-destructive">*</span>
              </Label>
              <Select value={category || null} onValueChange={handleCategoryChange}>
                <SelectTrigger
                  id="staff-bug-category"
                  aria-label="Issue Category"
                  className="h-11 rounded-xl w-full"
                >
                  <SelectValue placeholder="Choose a category..." />
                </SelectTrigger>
                <SelectContent className="rounded-xl">
                  {STAFF_BUG_CATEGORIES.map((cat) => (
                    <SelectItem
                      key={cat.value}
                      value={cat.value}
                      label={cat.label}
                      className="py-2 text-xs sm:text-sm font-medium"
                    >
                      {cat.label}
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

            {/* Step 2: Email-Style Subject on Top + Main Content Below */}
            {category && (
              <>
                {/* Email Recipient Bar */}
                <div className="flex items-center justify-between gap-2 rounded-xl border border-border/70 bg-muted/20 px-3.5 py-2 text-xs">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="text-muted-foreground font-medium shrink-0">To:</span>
                    <span className="font-semibold text-foreground inline-flex items-center gap-1.5 truncate">
                      <Mail className="w-3.5 h-3.5 text-primary shrink-0" />
                      <span className="truncate">{resolvedOwnerName}</span>
                    </span>
                  </div>
                  <span className="text-[11px] text-muted-foreground shrink-0">
                    Owner • Direct Email
                  </span>
                </div>

                {/* Top Field: Subject */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <Label htmlFor="staff-bug-subject" className="text-xs sm:text-sm font-semibold">
                      Subject <span className="text-destructive">*</span>
                    </Label>
                    <span className="text-[11px] text-muted-foreground">
                      {title.length}/120
                    </span>
                  </div>
                  <Input
                    id="staff-bug-subject"
                    value={title}
                    onChange={(e) => {
                      setTitle(e.target.value);
                      if (error) setError(null);
                    }}
                    placeholder={
                      isPersonalIssue
                        ? 'Short subject (e.g. Shift schedule concern, Leave request)...'
                        : 'Short subject (e.g. KDS order card not updating)...'
                    }
                    maxLength={120}
                    required
                    className="h-11 rounded-xl text-xs sm:text-sm font-medium"
                  />
                </div>

                {/* Below Subject: Main Email Content */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <Label
                      htmlFor="staff-bug-message"
                      className="text-xs sm:text-sm font-semibold"
                    >
                      {isPersonalIssue ? 'Message' : 'Main Content / What went wrong?'}{' '}
                      <span className="text-destructive">*</span>
                    </Label>
                    <span className="text-[11px] text-muted-foreground">
                      {description.length}/5000
                    </span>
                  </div>
                  <Textarea
                    id="staff-bug-message"
                    value={description}
                    onChange={(e) => {
                      setDescription(e.target.value);
                      if (error) setError(null);
                    }}
                    placeholder={
                      isPersonalIssue
                        ? 'Write your message clearly in detail for the Owner...'
                        : 'Describe what happened, steps to reproduce, or what needs fixing...'
                    }
                    rows={isPersonalIssue ? 7 : 6}
                    maxLength={5000}
                    required
                    className="rounded-xl text-xs sm:text-sm leading-relaxed"
                  />
                </div>

                {isPersonalIssue ? (
                  /* Anonymous toggle row below message */
                  <div className="flex items-center justify-between gap-3 rounded-xl border border-border/80 bg-muted/20 px-4 py-3">
                    <Label
                      htmlFor="personal-issue-anonymous"
                      className="flex-1 text-xs sm:text-sm font-medium text-foreground cursor-pointer select-none py-0.5"
                    >
                      Send as Anonymous
                    </Label>
                    <button
                      id="personal-issue-anonymous"
                      type="button"
                      role="switch"
                      aria-checked={isAnonymous}
                      aria-label="Send as Anonymous"
                      onClick={() => setIsAnonymous((prev) => !prev)}
                      className={cn(
                        'relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border-2 border-transparent transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background',
                        isAnonymous ? 'bg-primary' : 'bg-muted-foreground/30'
                      )}
                    >
                      <span
                        className={cn(
                          'pointer-events-none flex h-5 w-5 items-center justify-center rounded-full bg-background shadow-sm transition-transform',
                          isAnonymous ? 'translate-x-5 text-primary' : 'translate-x-0 text-transparent'
                        )}
                      >
                        <Check className="h-3 w-3 stroke-[3]" />
                      </span>
                    </button>
                  </div>
                ) : (
                  /* Compact Screenshot Attachment for technical bugs */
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
                )}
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
