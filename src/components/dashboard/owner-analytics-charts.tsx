'use client';

import React, { useSyncExternalStore } from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Flame, Clock } from 'lucide-react';
import type { SalesTrendPoint, TopProductItem } from '@/lib/reports/dashboard-types';
import { formatCurrency } from '@/lib/utils/currency';

interface OwnerAnalyticsChartsProps {
  salesTrend: SalesTrendPoint[];
  topProducts: TopProductItem[];
  grouping: 'hourly' | 'daily';
  canViewFinancials: boolean;
}

const emptySubscribe = () => () => {};
function useMounted() {
  return useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false
  );
}

export function OwnerAnalyticsCharts({
  salesTrend,
  topProducts,
  grouping,
  canViewFinancials,
}: OwnerAnalyticsChartsProps) {
  const mounted = useMounted();

  if (!mounted) {
    return (
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="h-72 rounded-2xl border bg-muted/20 animate-pulse" />
        <div className="h-72 rounded-2xl border bg-muted/20 animate-pulse" />
      </div>
    );
  }

  const topItemsChartData = topProducts.slice(0, 6).map((item) => ({
    name:
      item.menuItemName.length > 18
        ? `${item.menuItemName.slice(0, 16)}…`
        : item.menuItemName,
    sold: item.quantitySold,
    revenue: Math.round(item.netSales),
  }));

  const volumeChartData = salesTrend.map((point) => ({
    label: point.label,
    orders: point.orderCount,
    sales: Math.round(point.netSales),
  }));

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 min-w-0 w-full">
      {/* Top Selling Dishes Recharts Bar Chart */}
      <Card className="border border-border/60 shadow-xs min-w-0">
        <CardHeader className="pb-2">
          <CardTitle className="text-sm sm:text-base font-semibold flex items-center gap-2">
            <Flame className="size-4 text-primary" />
            <span>Top Selling Dishes</span>
          </CardTitle>
          <p className="text-xs text-muted-foreground">
            Units sold {canViewFinancials ? 'and net revenue ' : ''}across active menu items
          </p>
        </CardHeader>
        <CardContent>
          {topItemsChartData.length === 0 ? (
            <div className="h-56 flex items-center justify-center text-xs text-muted-foreground">
              No completed item sales recorded yet for this range.
            </div>
          ) : (
            <div className="h-60 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={topItemsChartData}
                  margin={{ top: 10, right: 12, left: -16, bottom: 20 }}
                >
                  <CartesianGrid strokeDasharray="3 3" opacity={0.2} />
                  <XAxis
                    dataKey="name"
                    tick={{ fontSize: 11 }}
                    interval={0}
                    angle={-15}
                    textAnchor="end"
                  />
                  <YAxis tick={{ fontSize: 11 }} allowDecimals={false} />
                  <Tooltip
                    formatter={(value, name) =>
                      name === 'revenue'
                        ? [formatCurrency(Number(value)), 'Revenue']
                        : [`${value} sold`, 'Units']
                    }
                  />
                  <Bar dataKey="sold" fill="#e15227" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Peak Hours / Order Volume Recharts Bar Chart */}
      <Card className="border border-border/60 shadow-xs min-w-0">
        <CardHeader className="pb-2">
          <CardTitle className="text-sm sm:text-base font-semibold flex items-center gap-2">
            <Clock className="size-4 text-amber-500" />
            <span>
              {grouping === 'hourly' ? 'Peak Campus Hours' : 'Daily Order Volume'}
            </span>
          </CardTitle>
          <p className="text-xs text-muted-foreground">
            {grouping === 'hourly'
              ? 'Order concentration across operating hours (IST)'
              : 'Daily order count distribution'}
          </p>
        </CardHeader>
        <CardContent>
          {volumeChartData.every((d) => d.orders === 0) ? (
            <div className="h-56 flex items-center justify-center text-xs text-muted-foreground">
              No orders logged yet for peak-hour distribution.
            </div>
          ) : (
            <div className="h-60 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={volumeChartData}
                  margin={{ top: 10, right: 12, left: -16, bottom: 10 }}
                >
                  <CartesianGrid strokeDasharray="3 3" opacity={0.2} />
                  <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 11 }} allowDecimals={false} />
                  <Tooltip
                    formatter={(value, name) =>
                      name === 'sales'
                        ? [formatCurrency(Number(value)), 'Sales']
                        : [`${value} orders`, 'Orders']
                    }
                  />
                  <Bar dataKey="orders" fill="#f59e0b" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
