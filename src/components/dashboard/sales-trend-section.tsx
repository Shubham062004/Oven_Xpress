'use client';

import React, { useSyncExternalStore } from 'react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { CHART_AXIS_STROKE, CHART_GRID_STROKE } from '@/components/ui/status-badge';
import type { SalesTrendPoint } from '@/lib/reports/dashboard-types';
import { formatCurrency, formatNumber } from '@/lib/reports/constants';

interface SalesTrendSectionProps {
  data: SalesTrendPoint[];
  grouping: 'hourly' | 'daily';
  canViewFinancials: boolean;
  isPending?: boolean;
}

const emptySubscribe = () => () => {};
function useMounted() {
  return useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false
  );
}

export function SalesTrendSection({
  data,
  grouping,
  canViewFinancials,
  isPending,
}: SalesTrendSectionProps) {
  const mounted = useMounted();

  const totalSales = data.reduce((acc, d) => acc + d.netSales, 0);
  const totalOrders = data.reduce((acc, d) => acc + d.orderCount, 0);

  if (!mounted) {
    return (
      <Card className="border border-border/60">
        <CardHeader className="pb-2">
          <CardTitle className="text-base font-semibold">Sales Trend</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="h-70 w-full animate-pulse bg-muted/20 rounded-xl" />
        </CardContent>
      </Card>
    );
  }

  const hasData = totalOrders > 0;

  return (
    <Card className="border-border bg-card min-w-0 w-full overflow-hidden">
      <CardHeader className="pb-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <CardTitle className="text-sm sm:text-base font-semibold text-foreground">
              Sales & Order Velocity
            </CardTitle>
            <Badge variant="outline" className="text-[10px] uppercase font-mono">
              {grouping === 'hourly' ? 'Hourly View (8 AM - 11 PM)' : 'Daily Trend'}
            </Badge>
          </div>
          <p className="text-xs text-muted-foreground mt-0.5">
            {canViewFinancials
              ? `Total Net Sales: ${formatCurrency(totalSales)} across ${formatNumber(totalOrders)} orders`
              : `Total Volume: ${formatNumber(totalOrders)} orders completed`}
          </p>
        </div>
      </CardHeader>

      <CardContent className="min-w-0">
        {!hasData ? (
          <div className="h-60 sm:h-72 w-full flex flex-col items-center justify-center text-center p-6 text-muted-foreground">
            <p className="text-sm font-medium">No sales activity in this period</p>
            <p className="text-xs mt-1">Orders placed will reflect in this trend chart.</p>
          </div>
        ) : (
          <div className={`h-60 sm:h-72 w-full min-w-0 relative ${isPending ? 'opacity-50' : ''}`}>
            <div className="absolute inset-0 w-full h-full min-w-0">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={data} margin={{ top: 10, right: 8, left: -20, bottom: 0 }}>
                <defs>
                  <linearGradient id="dashboardSalesGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#f4511e" stopOpacity={0.35} />
                    <stop offset="95%" stopColor="#f4511e" stopOpacity={0.0} />
                  </linearGradient>
                </defs>
                <CartesianGrid
                  strokeDasharray="3 3"
                  vertical={false}
                  stroke={CHART_GRID_STROKE}
                />
                <XAxis
                  dataKey="label"
                  tick={{ fontSize: 11, fill: CHART_AXIS_STROKE }}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis
                  yAxisId="sales"
                  orientation="left"
                  hide={!canViewFinancials}
                  tick={{ fontSize: 11, fill: CHART_AXIS_STROKE }}
                  axisLine={false}
                  tickLine={false}
                  tickFormatter={(v) => `₹${v >= 1000 ? `${(v / 1000).toFixed(0)}k` : v}`}
                />
                <YAxis
                  yAxisId="orders"
                  orientation={canViewFinancials ? 'right' : 'left'}
                  tick={{ fontSize: 11, fill: CHART_AXIS_STROKE }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  content={({ active, payload }) => {
                    if (active && payload && payload.length) {
                      const item = payload[0].payload as SalesTrendPoint;
                      return (
                        <div className="bg-popover/95 backdrop-blur-sm border border-border shadow-lg rounded-xl p-3 text-xs space-y-1">
                          <div className="font-semibold text-foreground">{item.label}</div>
                          {canViewFinancials && (
                            <div className="text-primary font-bold text-sm">
                              {formatCurrency(item.netSales)}
                            </div>
                          )}
                          <div className="text-muted-foreground">
                            {formatNumber(item.orderCount)} completed orders
                          </div>
                        </div>
                      );
                    }
                    return null;
                  }}
                />
                {canViewFinancials && (
                  <Area
                    yAxisId="sales"
                    type="monotone"
                    dataKey="netSales"
                    name="Net Sales"
                    stroke="#f4511e"
                    strokeWidth={2.5}
                    fillOpacity={1}
                    fill="url(#dashboardSalesGrad)"
                  />
                )}
                <Bar
                  yAxisId="orders"
                  dataKey="orderCount"
                  name="Orders"
                  fill="#a8a29e"
                  opacity={0.35}
                  radius={[4, 4, 0, 0]}
                  barSize={12}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}
      </CardContent>
    </Card>
  );
}
