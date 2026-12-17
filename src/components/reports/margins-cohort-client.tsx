'use client';

import React, { useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  TrendingUp,
  AlertTriangle,
  Download,
  Users,
  Repeat,
  ChefHat,
  HelpCircle,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import {
  formatCohortsCsv,
  formatMarginsCsv,
  LOW_MARGIN_THRESHOLD_PCT,
  type CategoryMarginRow,
  type CohortGranularity,
  type CohortRetentionSummary,
  type DishMarginRow,
  type MarginSortOption,
} from '@/lib/reports/margin-cohort-core';
import { formatCurrency } from '@/lib/utils/currency';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';

interface MarginsCohortClientProps {
  dishes: DishMarginRow[];
  allDishesForExport: DishMarginRow[];
  categories: CategoryMarginRow[];
  lowMarginBestsellers: DishMarginRow[];
  cohorts: CohortRetentionSummary;
  branches: Array<{ id: string; name: string; code: string }>;
  selectedBranchId: string;
  isBranchRestricted: boolean;
  selectedPreset: string;
  startDate?: string;
  endDate?: string;
  orderType: string;
  sortBy: MarginSortOption;
  granularity: CohortGranularity;
  pagination: {
    page: number;
    limit: number;
    totalCount: number;
    totalPages: number;
  };
  costPolicyNote: string;
}

function downloadCsvFile(filename: string, csvContent: string) {
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

function getHeatmapCellColor(pct: number, offset: number): string {
  if (offset === 0) return 'bg-primary/20 text-foreground font-bold';
  if (pct >= 40) return 'bg-emerald-500/30 text-emerald-800 dark:text-emerald-200 font-bold';
  if (pct >= 20) return 'bg-emerald-500/20 text-emerald-800 dark:text-emerald-300 font-semibold';
  if (pct >= 10) return 'bg-amber-500/15 text-amber-800 dark:text-amber-300';
  if (pct > 0) return 'bg-muted/60 text-foreground';
  return 'bg-muted/20 text-muted-foreground';
}

export function MarginsCohortClient({
  dishes,
  allDishesForExport,
  categories,
  lowMarginBestsellers,
  cohorts,
  branches,
  selectedBranchId,
  isBranchRestricted,
  selectedPreset,
  startDate,
  endDate,
  orderType,
  sortBy,
  granularity,
  pagination,
  costPolicyNote,
}: MarginsCohortClientProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [activeTab, setActiveTab] = useState<'margins' | 'cohorts'>('margins');

  const updateParams = (updates: Record<string, string | undefined>) => {
    const next = new URLSearchParams(searchParams.toString());
    for (const [k, v] of Object.entries(updates)) {
      if (!v || v === '') next.delete(k);
      else next.set(k, v);
    }
    router.push(`?${next.toString()}`);
  };

  const knownMarginDishes = allDishesForExport.filter((d) => d.costKnown);
  const totalRevenue = allDishesForExport.reduce((sum, d) => sum + d.revenue, 0);
  const knownRevenue = knownMarginDishes.reduce((sum, d) => sum + d.revenue, 0);
  const knownCost = knownMarginDishes.reduce((sum, d) => sum + (d.estimatedCost ?? 0), 0);
  const knownProfit = Math.round((knownRevenue - knownCost) * 100) / 100;
  const weightedMarginPct =
    knownRevenue > 0 ? Math.round((knownProfit / knownRevenue) * 1000) / 10 : null;

  return (
    <div className="space-y-6">
      {/* Header & Exports */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-black tracking-tight text-foreground flex items-center gap-2">
            <TrendingUp className="size-6 text-primary" />
            <span>Profit Margin &amp; Cohort Retention</span>
          </h1>
          <p className="text-xs text-muted-foreground mt-1 max-w-2xl">
            {costPolicyNote}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() =>
              downloadCsvFile(
                `oven-xpress-dish-margins-${selectedBranchId}.csv`,
                formatMarginsCsv(allDishesForExport)
              )
            }
            className="h-8 gap-1.5 text-xs"
          >
            <Download className="size-3.5" />
            Export Margins CSV
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() =>
              downloadCsvFile(
                `oven-xpress-cohort-retention-${granularity}-${selectedBranchId}.csv`,
                formatCohortsCsv(cohorts, granularity)
              )
            }
            className="h-8 gap-1.5 text-xs"
          >
            <Download className="size-3.5" />
            Export Cohorts CSV
          </Button>
        </div>
      </div>

      {/* Filter Bar */}
      <Card>
        <CardContent className="pt-4 pb-4 flex flex-wrap items-center gap-3">
          {!isBranchRestricted && branches.length > 0 && (
            <Select
              value={selectedBranchId}
              onValueChange={(val) => updateParams({ branchId: val || 'ALL', page: '1' })}
            >
              <SelectTrigger className="w-[190px] h-9 text-xs">
                <SelectValue placeholder="Branch Scope" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">All Branches</SelectItem>
                {branches.map((b) => (
                  <SelectItem key={b.id} value={b.id}>
                    {b.name} ({b.code})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}

          <Select
            value={selectedPreset}
            onValueChange={(val) =>
              updateParams({ preset: val || '30d', startDate: undefined, endDate: undefined, page: '1' })
            }
          >
            <SelectTrigger className="w-[155px] h-9 text-xs">
              <SelectValue placeholder="Date Range" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="today">Today</SelectItem>
              <SelectItem value="yesterday">Yesterday</SelectItem>
              <SelectItem value="week">Last 7 Days</SelectItem>
              <SelectItem value="month">This Month</SelectItem>
              <SelectItem value="30d">Last 30 Days</SelectItem>
              <SelectItem value="90d">Last 90 Days</SelectItem>
              <SelectItem value="custom">Custom Range</SelectItem>
            </SelectContent>
          </Select>

          {selectedPreset === 'custom' && (
            <div className="flex items-center gap-2">
              <input
                type="date"
                aria-label="Start Date"
                defaultValue={startDate || ''}
                onChange={(e) => updateParams({ preset: 'custom', startDate: e.target.value, page: '1' })}
                className="h-9 rounded-md border border-input bg-background px-2 text-xs"
              />
              <span className="text-xs text-muted-foreground">to</span>
              <input
                type="date"
                aria-label="End Date"
                defaultValue={endDate || ''}
                onChange={(e) => updateParams({ preset: 'custom', endDate: e.target.value, page: '1' })}
                className="h-9 rounded-md border border-input bg-background px-2 text-xs"
              />
            </div>
          )}

          <Select
            value={orderType}
            onValueChange={(val) => updateParams({ orderType: val || 'ALL', page: '1' })}
          >
            <SelectTrigger className="w-[155px] h-9 text-xs">
              <SelectValue placeholder="Order Type" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="ALL">All Order Types</SelectItem>
              <SelectItem value="TAKEAWAY">Pickup / Takeaway</SelectItem>
              <SelectItem value="DELIVERY">Campus Delivery</SelectItem>
              <SelectItem value="DINE_IN">Dine-In</SelectItem>
            </SelectContent>
          </Select>

          <Select
            value={sortBy}
            onValueChange={(val) => updateParams({ sortBy: val || 'profit_desc', page: '1' })}
          >
            <SelectTrigger className="w-[180px] h-9 text-xs">
              <SelectValue placeholder="Rank Dishes By" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="profit_desc">Highest Gross Profit</SelectItem>
              <SelectItem value="margin_desc">Highest Margin %</SelectItem>
              <SelectItem value="margin_asc">Lowest Margin % First</SelectItem>
              <SelectItem value="units_desc">Most Units Sold</SelectItem>
            </SelectContent>
          </Select>

          <div className="ml-auto flex items-center rounded-lg border border-border p-0.5 bg-muted/40">
            <button
              type="button"
              onClick={() => setActiveTab('margins')}
              className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                activeTab === 'margins'
                  ? 'bg-background text-foreground shadow-xs'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              Dish &amp; Category Margins
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('cohorts')}
              className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                activeTab === 'cohorts'
                  ? 'bg-background text-foreground shadow-xs'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              Cohort Retention ({cohorts.totalCustomers})
            </button>
          </div>
        </CardContent>
      </Card>

      {/* Executive Summary KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card>
          <CardContent className="pt-4 pb-4">
            <div className="text-xs text-muted-foreground">Stored Order Revenue</div>
            <div className="text-2xl font-black text-foreground mt-1">
              {formatCurrency(Math.round(totalRevenue))}
            </div>
            <div className="text-[11px] text-muted-foreground mt-0.5">
              Computed from OrderItem.totalPrice
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-4 pb-4">
            <div className="text-xs text-muted-foreground">Weighted Gross Margin</div>
            <div className="text-2xl font-black text-emerald-600 dark:text-emerald-400 mt-1">
              {weightedMarginPct !== null ? `${weightedMarginPct.toFixed(1)}%` : 'Cost unknown'}
            </div>
            <div className="text-[11px] text-muted-foreground mt-0.5">
              Across {knownMarginDishes.length} recipe-costed dishes
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-4 pb-4">
            <div className="text-xs text-muted-foreground flex items-center gap-1">
              <Repeat className="size-3.5 text-primary" />
              Repeat Customer Rate
            </div>
            <div className="text-2xl font-black text-foreground mt-1">
              {cohorts.repeatRatePct.toFixed(1)}%
            </div>
            <div className="text-[11px] text-muted-foreground mt-0.5">
              {cohorts.repeatCustomers} / {cohorts.totalCustomers} returning patrons
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-4 pb-4">
            <div className="text-xs text-muted-foreground flex items-center gap-1">
              <Users className="size-3.5 text-primary" />
              Avg Orders / Customer
            </div>
            <div className="text-2xl font-black text-foreground mt-1">
              {cohorts.avgOrdersPerCustomer.toFixed(2)}
            </div>
            <div className="text-[11px] text-muted-foreground mt-0.5">
              {cohorts.totalOrders} identified orders in window
            </div>
          </CardContent>
        </Card>
      </div>

      {activeTab === 'margins' ? (
        <div className="space-y-6">
          {/* Low-Margin Bestseller Warning */}
          {lowMarginBestsellers.length > 0 && (
            <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 space-y-2">
              <div className="flex items-center gap-2 text-amber-800 dark:text-amber-300 font-bold text-sm">
                <AlertTriangle className="size-4 shrink-0" />
                <span>
                  Low-Margin Bestsellers (&lt;{LOW_MARGIN_THRESHOLD_PCT}% gross margin)
                </span>
              </div>
              <p className="text-xs text-amber-800/90 dark:text-amber-200/90">
                High-demand dishes costing disproportionately more relative to menu selling price:
              </p>
              <div className="flex flex-wrap gap-2 pt-1">
                {lowMarginBestsellers.map((item) => (
                  <Badge
                    key={item.menuItemId}
                    variant="outline"
                    className="bg-background/80 border-amber-500/40 text-xs font-semibold py-1"
                  >
                    {item.itemName} • {item.unitsSold} sold •{' '}
                    <span className="text-red-600 dark:text-red-400 font-bold ml-1">
                      {item.grossMarginPct?.toFixed(1)}% margin
                    </span>
                  </Badge>
                ))}
              </div>
            </div>
          )}

          {/* Category Rollup */}
          {categories.length > 0 && (
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-base flex items-center gap-2">
                  <ChefHat className="size-4 text-primary" />
                  Category Gross Margin Breakdown
                </CardTitle>
              </CardHeader>
              <CardContent className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {categories.map((cat) => (
                  <div
                    key={cat.categoryId}
                    className="rounded-lg border border-border/80 bg-muted/20 p-3 space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-sm text-foreground">{cat.categoryName}</span>
                      <Badge variant="outline" className="text-[11px] font-mono">
                        {cat.grossMarginPct !== null
                          ? `${cat.grossMarginPct.toFixed(1)}% margin`
                          : 'Cost unknown'}
                      </Badge>
                    </div>
                    <div className="text-xs text-muted-foreground flex justify-between">
                      <span>{cat.unitsSold} units sold</span>
                      <span>Rev: {formatCurrency(Math.round(cat.revenue))}</span>
                    </div>
                    {cat.unknownCostDishCount > 0 && (
                      <div className="text-[11px] text-amber-600 dark:text-amber-400">
                        {cat.unknownCostDishCount} dish(es) missing recipe/PO cost
                      </div>
                    )}
                  </div>
                ))}
              </CardContent>
            </Card>
          )}

          {/* Dish Margins Table */}
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base">Per-Dish Unit Economics</CardTitle>
              <CardDescription className="text-xs">
                Dishes without a Recipe BOM or purchase cost never fall back to zero — they appear explicitly as Cost unknown.
              </CardDescription>
            </CardHeader>
            <CardContent className="p-0 overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Dish</TableHead>
                    <TableHead>Category</TableHead>
                    <TableHead className="text-right">Units</TableHead>
                    <TableHead className="text-right">Stored Revenue</TableHead>
                    <TableHead className="text-right">Est. BOM Cost</TableHead>
                    <TableHead className="text-right">Gross Profit</TableHead>
                    <TableHead className="text-right">Margin %</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {dishes.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={7} className="text-center py-8 text-xs text-muted-foreground">
                        No completed or active item sales found for the selected filters.
                      </TableCell>
                    </TableRow>
                  ) : (
                    dishes.map((row) => (
                      <TableRow key={row.menuItemId}>
                        <TableCell>
                          <div className="font-semibold text-sm text-foreground flex flex-wrap items-center gap-1.5">
                            <span>{row.itemName}</span>
                            {row.isLowMarginBestseller && (
                              <Badge className="bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30 text-[10px]">
                                Low-Margin Bestseller
                              </Badge>
                            )}
                          </div>
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                          {row.categoryName}
                        </TableCell>
                        <TableCell className="text-right font-mono text-xs">{row.unitsSold}</TableCell>
                        <TableCell className="text-right font-mono text-xs font-semibold">
                          {formatCurrency(Math.round(row.revenue))}
                        </TableCell>
                        <TableCell className="text-right font-mono text-xs">
                          {row.costKnown && row.estimatedCost !== null ? (
                            <span>
                              {formatCurrency(Math.round(row.estimatedCost))}
                              <span className="block text-[10px] text-muted-foreground">
                                ({formatCurrency(Math.round(row.unitCost ?? 0))}/unit)
                              </span>
                            </span>
                          ) : (
                            <span
                              className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-300 font-sans"
                              title={row.costUnknownReason || 'No recipe BOM configured'}
                            >
                              <HelpCircle className="size-3" />
                              Cost unknown
                            </span>
                          )}
                        </TableCell>
                        <TableCell className="text-right font-mono text-xs font-bold">
                          {row.costKnown && row.grossProfit !== null
                            ? formatCurrency(Math.round(row.grossProfit))
                            : '—'}
                        </TableCell>
                        <TableCell className="text-right font-mono text-xs font-bold">
                          {row.costKnown && row.grossMarginPct !== null ? (
                            <span
                              className={
                                row.grossMarginPct < LOW_MARGIN_THRESHOLD_PCT
                                  ? 'text-red-600 dark:text-red-400'
                                  : 'text-emerald-600 dark:text-emerald-400'
                              }
                            >
                              {row.grossMarginPct.toFixed(1)}%
                            </span>
                          ) : (
                            <span className="text-muted-foreground font-normal">Cost unknown</span>
                          )}
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>

              {/* Pagination */}
              {pagination.totalPages > 1 && (
                <div className="flex items-center justify-between px-4 py-3 border-t border-border text-xs text-muted-foreground">
                  <span>
                    Page {pagination.page} of {pagination.totalPages} ({pagination.totalCount} dishes)
                  </span>
                  <div className="flex items-center gap-1.5">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={pagination.page <= 1}
                      onClick={() => updateParams({ page: String(pagination.page - 1) })}
                      className="h-7 px-2"
                    >
                      <ChevronLeft className="size-3.5" />
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={pagination.page >= pagination.totalPages}
                      onClick={() => updateParams({ page: String(pagination.page + 1) })}
                      className="h-7 px-2"
                    >
                      <ChevronRight className="size-3.5" />
                    </Button>
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      ) : (
        /* Cohort Retention Matrix */
        <Card>
          <CardHeader className="pb-3 flex flex-wrap flex-row items-center justify-between gap-2">
            <div>
              <CardTitle className="text-base">Customer Cohort Retention Heatmap</CardTitle>
              <CardDescription className="text-xs">
                Groups identified customers by their first order {granularity} (IST) and tracks repeat visits across following {granularity}s.
              </CardDescription>
            </div>
            <Select
              value={granularity}
              onValueChange={(val) => updateParams({ granularity: val || 'week' })}
            >
              <SelectTrigger className="w-[140px] h-8 text-xs">
                <SelectValue placeholder="Cohort Grain" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="week">Weekly Cohorts</SelectItem>
                <SelectItem value="month">Monthly Cohorts</SelectItem>
              </SelectContent>
            </Select>
          </CardHeader>
          <CardContent className="p-0 overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Cohort ({granularity})</TableHead>
                  <TableHead className="text-right">Customers</TableHead>
                  {Array.from({ length: cohorts.maxOffsets + 1 }, (_, idx) => (
                    <TableHead key={idx} className="text-center font-mono text-xs">
                      {granularity === 'month' ? `M+${idx}` : `W+${idx}`}
                    </TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {cohorts.rows.length === 0 ? (
                  <TableRow>
                    <TableCell
                      colSpan={cohorts.maxOffsets + 3}
                      className="text-center py-8 text-xs text-muted-foreground"
                    >
                      No customer order history found in this date range.
                    </TableCell>
                  </TableRow>
                ) : (
                  cohorts.rows.map((row) => (
                    <TableRow key={row.cohortKey}>
                      <TableCell className="font-semibold text-xs whitespace-nowrap">
                        {row.cohortLabel}
                      </TableCell>
                      <TableCell className="text-right font-mono text-xs font-bold">
                        {row.cohortSize}
                      </TableCell>
                      {row.cells.map((cell) => (
                        <TableCell
                          key={cell.periodOffset}
                          className={`text-center font-mono text-xs border-l border-border/40 ${getHeatmapCellColor(
                            cell.retentionPct,
                            cell.periodOffset
                          )}`}
                        >
                          {cell.retentionPct.toFixed(0)}%
                          <span className="block text-[10px] opacity-75">
                            ({cell.activeCustomers})
                          </span>
                        </TableCell>
                      ))}
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
