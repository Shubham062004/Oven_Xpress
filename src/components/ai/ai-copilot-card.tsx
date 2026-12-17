'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { Sparkles, Copy, Check, AlertTriangle, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import type { AiCopilotTaskType } from '@/lib/ai/gemini-copilot';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

interface AiCopilotCardProps {
  branches: Array<{ id: string; name: string; code: string }>;
}

interface CopilotQuotaStatus {
  enabled: boolean;
  keyConfigured: boolean;
  model: string;
  dailyLimit: number;
  usedToday: number;
  remainingToday: number;
}

export function AiCopilotCard({ branches }: AiCopilotCardProps) {
  const [branchId, setBranchId] = useState<string>(branches[0]?.id || '');
  const [task, setTask] = useState<AiCopilotTaskType>('MENU_DESCRIPTION');
  const [dishOrOfferName, setDishOrOfferName] = useState('');
  const [detailsNote, setDetailsNote] = useState('');
  const [status, setStatus] = useState<CopilotQuotaStatus | null>(null);
  const [draft, setDraft] = useState<string>('');
  const [lastUsage, setLastUsage] = useState<{ totalTokens: number; model: string } | null>(null);
  const [generating, setGenerating] = useState(false);
  const [copied, setCopied] = useState(false);

  const loadStatus = useCallback(async (targetBranchId: string) => {
    try {
      const params = targetBranchId ? `?branchId=${encodeURIComponent(targetBranchId)}` : '';
      const res = await fetch(`/api/ai/generate${params}`);
      const json = await res.json();
      if (json?.success && json.data) {
        setStatus(json.data);
      }
    } catch {
      // Ignore silent status load failures
    }
  }, []);

  useEffect(() => {
    let active = true;
    const params = branchId ? `?branchId=${encodeURIComponent(branchId)}` : '';
    fetch(`/api/ai/generate${params}`)
      .then((r) => r.json())
      .then((json) => {
        if (active && json?.success && json.data) {
          setStatus(json.data);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [branchId]);

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    setGenerating(true);
    setDraft('');
    try {
      const context: Record<string, unknown> =
        task === 'MENU_DESCRIPTION'
          ? { name: dishOrOfferName, notes: detailsNote }
          : task === 'PROMOTION_COPY'
            ? { offerHeadline: dishOrOfferName, discountDetails: detailsNote }
            : { managerFocusNote: detailsNote || dishOrOfferName };

      const res = await fetch('/api/ai/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          task,
          branchId: branchId || undefined,
          context,
        }),
      });
      const json = await res.json();
      if (json?.success && json.result) {
        setDraft(json.result);
        setLastUsage({
          totalTokens: json.usage?.totalTokens ?? 0,
          model: json.model || 'gemini-2.5-flash',
        });
        void loadStatus(branchId);
        toast.success('AI draft ready — please review before saving.');
      } else {
        toast.error(json?.error || 'Could not generate draft');
      }
    } catch {
      toast.error('Network error contacting AI Copilot');
    } finally {
      setGenerating(false);
    }
  };

  const handleCopy = async () => {
    if (!draft) return;
    await navigator.clipboard.writeText(draft);
    setCopied(true);
    toast.success('Copied draft to clipboard');
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle className="text-base flex items-center gap-2">
              <Sparkles className="size-4 text-primary" />
              <span>Manager AI Copilot (Gemini Flash Draft Assistant)</span>
            </CardTitle>
            <CardDescription className="text-xs mt-1">
              Draft-only assistant for menu descriptions, promo copy, anonymized review themes, and combo ideas. Never modifies live data or pricing automatically.
            </CardDescription>
          </div>
          {status && (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <Badge variant={status.enabled ? 'default' : 'outline'}>
                {status.enabled ? 'AI_COPILOT_ENABLED: ON' : 'Disabled in Settings'}
              </Badge>
              <Badge variant="outline" className="font-mono">
                {status.remainingToday}/{status.dailyLimit} left today
              </Badge>
            </div>
          )}
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {status && (!status.enabled || !status.keyConfigured) && (
          <div className="rounded-lg border border-amber-500/35 bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-300 flex items-center gap-2">
            <AlertTriangle className="size-4 shrink-0" />
            <span>
              {!status.enabled
                ? 'Enable AI_COPILOT_ENABLED under Owner Settings -> Feature Flags to activate drafts.'
                : 'Configure GEMINI_API_KEY in server environment variables to generate Gemini Flash drafts.'}
            </span>
          </div>
        )}

        <form onSubmit={handleGenerate} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {branches.length > 1 && (
              <Select value={branchId} onValueChange={(v) => v && setBranchId(v)}>
                <SelectTrigger className="h-9 text-xs">
                  <SelectValue placeholder="Branch" />
                </SelectTrigger>
                <SelectContent>
                  {branches.map((b) => (
                    <SelectItem key={b.id} value={b.id}>
                      {b.name} ({b.code})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
            <Select value={task} onValueChange={(v) => v && setTask(v as AiCopilotTaskType)}>
              <SelectTrigger className="h-9 text-xs">
                <SelectValue placeholder="Select AI Task" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="MENU_DESCRIPTION">Draft Menu Item Description</SelectItem>
                <SelectItem value="PROMOTION_COPY">Draft Coupon / Happy Hour Copy</SelectItem>
                <SelectItem value="REVIEW_THEMES">Summarize Published Reviews</SelectItem>
                <SelectItem value="COMBO_SUGGESTIONS">Suggest Campus Meal Combos</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {(task === 'MENU_DESCRIPTION' || task === 'PROMOTION_COPY') && (
            <Input
              required
              placeholder={
                task === 'MENU_DESCRIPTION'
                  ? 'Dish name (e.g. Peri-Peri Paneer Pizza)'
                  : 'Offer name (e.g. Late Night 20% Off Breads)'
              }
              value={dishOrOfferName}
              onChange={(e) => setDishOrOfferName(e.target.value)}
              className="h-9 text-xs"
            />
          )}

          <textarea
            rows={3}
            placeholder={
              task === 'MENU_DESCRIPTION'
                ? 'Key ingredients / prep style (zero customer info)...'
                : task === 'PROMOTION_COPY'
                  ? 'Discount rules, timing, valid categories...'
                  : 'Optional focus area (server automatically attaches aggregate anonymized branch stats)...'
            }
            value={detailsNote}
            onChange={(e) => setDetailsNote(e.target.value)}
            className="w-full rounded-md border border-input bg-background px-3 py-2 text-xs focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
          />

          <Button
            type="submit"
            size="sm"
            disabled={generating || Boolean(status && (!status.enabled || !status.keyConfigured))}
            className="h-9 text-xs gap-1.5"
          >
            {generating ? (
              <>
                <Loader2 className="size-3.5 animate-spin" />
                Generating Draft...
              </>
            ) : (
              <>
                <Sparkles className="size-3.5" />
                Generate AI Draft
              </>
            )}
          </Button>
        </form>

        {draft && (
          <div className="rounded-xl border border-primary/35 bg-primary/[0.03] p-4 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Badge className="bg-amber-500/15 text-amber-800 dark:text-amber-300 border-amber-500/30 text-[10px]">
                  AI Draft — Review Before Publishing
                </Badge>
                {lastUsage && (
                  <span className="text-[10px] font-mono text-muted-foreground">
                    {lastUsage.model} • {lastUsage.totalTokens} tokens
                  </span>
                )}
              </div>
              <Button type="button" size="sm" variant="outline" onClick={() => void handleCopy()} className="h-7 text-xs gap-1">
                {copied ? <Check className="size-3 text-emerald-500" /> : <Copy className="size-3" />}
                {copied ? 'Copied' : 'Copy Draft'}
              </Button>
            </div>
            <pre className="whitespace-pre-wrap font-sans text-xs text-foreground leading-relaxed">
              {draft}
            </pre>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
