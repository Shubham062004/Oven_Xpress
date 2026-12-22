import {
  Building2,
  ChefHat,
  Banknote,
  CreditCard,
  LayoutDashboard,
  Package,
  Receipt,
  Shield,
  ShoppingBag,
  ShoppingCart,
  Truck,
  UserCheck,
  Users,
  UtensilsCrossed,
  TrendingUp,
  FileSpreadsheet,
  Star,
  MessageSquare,
  ScrollText,
  Bug,
  Tag,
  UserCircle,
  QrCode,
  ClipboardList,
} from 'lucide-react';

import { PERMISSIONS } from '@/lib/permissions/definitions';

export type NavGroup =
  | 'Overview'
  | 'Operations'
  | 'Inventory & Supply'
  | 'Family'
  | 'Customers & Growth'
  | 'Analytics & System';

export interface NavItem {
  label: string;
  href: string;
  icon: React.ComponentType<{ className?: string }>;
  requiredPermission?: string;
  group?: NavGroup;
}

export const mainNavItems: NavItem[] = [
  {
    label: 'Dashboard',
    href: '/',
    icon: LayoutDashboard,
    requiredPermission: PERMISSIONS.DASHBOARD_READ,
    group: 'Overview',
  },
  {
    label: 'Kitchen',
    href: '/kitchen',
    icon: ChefHat,
    requiredPermission: PERMISSIONS.KITCHEN_READ,
    group: 'Operations',
  },
  {
    label: 'Orders',
    href: '/orders',
    icon: ShoppingCart,
    requiredPermission: PERMISSIONS.ORDER_READ,
    group: 'Operations',
  },
  {
    label: 'Pickup Counter',
    href: '/orders/pickup',
    icon: QrCode,
    requiredPermission: PERMISSIONS.ORDER_STATUS,
    group: 'Operations',
  },
  {
    label: 'Menu',
    href: '/menu',
    icon: UtensilsCrossed,
    requiredPermission: PERMISSIONS.MENU_ITEM_READ,
    group: 'Operations',
  },
  {
    label: 'Payments',
    href: '/payments',
    icon: CreditCard,
    requiredPermission: PERMISSIONS.PAYMENT_READ,
    group: 'Operations',
  },
  {
    label: 'Branches',
    href: '/branches',
    icon: Building2,
    requiredPermission: PERMISSIONS.BRANCH_READ,
    group: 'Operations',
  },
  {
    label: 'Inventory',
    href: '/inventory',
    icon: Package,
    requiredPermission: PERMISSIONS.INVENTORY_READ,
    group: 'Inventory & Supply',
  },
  {
    label: 'Supplies & Requests',
    href: '/supplies',
    icon: Package,
    requiredPermission: PERMISSIONS.INVENTORY_READ,
    group: 'Inventory & Supply',
  },
  {
    label: 'Purchases',
    href: '/purchases',
    icon: ShoppingBag,
    requiredPermission: PERMISSIONS.PURCHASE_READ,
    group: 'Inventory & Supply',
  },
  {
    label: 'Suppliers',
    href: '/suppliers',
    icon: Truck,
    requiredPermission: PERMISSIONS.SUPPLIER_READ,
    group: 'Inventory & Supply',
  },
  {
    label: 'Expenses',
    href: '/expenses',
    icon: Receipt,
    requiredPermission: PERMISSIONS.EXPENSE_READ,
    group: 'Inventory & Supply',
  },
  {
    label: 'Branch Requests',
    href: '/requests',
    icon: ClipboardList,
    requiredPermission: PERMISSIONS.EXPENSE_READ,
    group: 'Inventory & Supply',
  },
  {
    label: 'Members',
    href: '/employees',
    icon: Users,
    requiredPermission: PERMISSIONS.EMPLOYEE_READ,
    group: 'Family',
  },
  {
    label: 'System Users',
    href: '/users',
    icon: Shield,
    requiredPermission: PERMISSIONS.USERS_READ,
    group: 'Family',
  },
  {
    label: 'Attendance',
    href: '/attendance',
    icon: UserCheck,
    requiredPermission: PERMISSIONS.ATTENDANCE_READ,
    group: 'Family',
  },
  {
    label: 'Salaries',
    href: '/salary',
    icon: Banknote,
    requiredPermission: PERMISSIONS.SALARY_READ,
    group: 'Family',
  },
  {
    label: 'Customers',
    href: '/customers',
    icon: Users,
    requiredPermission: PERMISSIONS.CUSTOMER_READ,
    group: 'Customers & Growth',
  },
  {
    label: 'Coupons & Offers',
    href: '/coupons',
    icon: Tag,
    requiredPermission: PERMISSIONS.COUPON_READ,
    group: 'Customers & Growth',
  },
  {
    label: 'QR Posters',
    href: '/marketing/qr-posters',
    icon: QrCode,
    requiredPermission: PERMISSIONS.REPORT_SALES_READ,
    group: 'Customers & Growth',
  },
  {
    label: 'Reviews',
    href: '/reviews',
    icon: Star,
    requiredPermission: PERMISSIONS.REVIEW_READ,
    group: 'Customers & Growth',
  },
  {
    label: 'Feedback',
    href: '/feedback',
    icon: MessageSquare,
    requiredPermission: PERMISSIONS.REVIEW_READ,
    group: 'Customers & Growth',
  },
  {
    label: 'Sales',
    href: '/sales',
    icon: TrendingUp,
    requiredPermission: PERMISSIONS.REPORT_SALES_READ,
    group: 'Analytics & System',
  },
  {
    label: 'Reports',
    href: '/reports',
    icon: FileSpreadsheet,
    requiredPermission: PERMISSIONS.REPORT_SALES_READ,
    group: 'Analytics & System',
  },
  {
    label: 'QR Attribution',
    href: '/reports/attribution',
    icon: TrendingUp,
    requiredPermission: PERMISSIONS.REPORT_SALES_READ,
    group: 'Analytics & System',
  },
  {
    label: 'Loyalty Liability',
    href: '/reports/loyalty',
    icon: Star,
    requiredPermission: PERMISSIONS.REPORT_FINANCE_READ,
    group: 'Analytics & System',
  },
  {
    label: 'Margins & Cohorts',
    href: '/reports/margins',
    icon: TrendingUp,
    requiredPermission: PERMISSIONS.REPORT_FINANCE_READ,
    group: 'Analytics & System',
  },
  {
    label: 'Audit Logs',
    href: '/audit-logs',
    icon: ScrollText,
    requiredPermission: PERMISSIONS.AUDIT_READ,
    group: 'Analytics & System',
  },
  {
    label: 'Role Permissions',
    href: '/permissions',
    icon: Shield,
    requiredPermission: PERMISSIONS.AUDIT_READ,
    group: 'Analytics & System',
  },
  {
    label: 'Bug Reports',
    href: '/bug-reports',
    icon: Bug,
    group: 'Analytics & System',
  },
  {
    label: 'Profile',
    href: '/profile',
    icon: UserCircle,
    group: 'Analytics & System',
  },
];

export const bottomNavItems: NavItem[] = [];

/**
 * Authoritative mapping of permitted subpaths for each role workspace.
 * Prevents unauthorized links from being displayed and enforces strict workspace boundaries.
 */
export const ROLE_ALLOWED_SUBPATHS: Record<string, string[]> = {
  owner: [
    '',
    'dashboard',
    'branches',
    'employees',
    'users',
    'attendance',
    'menu',
    'orders',
    'payments',
    'kitchen',
    'inventory',
    'purchases',
    'suppliers',
    'expenses',
    'requests',
    'salary',
    'salaries',
    'customers',
    'coupons',
    'reviews',
    'feedback',
    'sales',
    'reports',
    'audit-logs',
    'bug-reports',
    'settings',
    'notifications',
    'profile',
  ],
  manager: [
    '',
    'dashboard',
    'orders',
    'kitchen',
    'supplies',
    'employees',
    'attendance',
    'menu',
    'payments',
    'customers',
    'feedback',
    'reviews',
    'bug-reports',
    'notifications',
    'profile',
  ],
  staff: [
    '',
    'dashboard',
    'kitchen',
    'bug-reports',
    'notifications',
    'profile',
  ],
};

/**
 * Returns navigation items strictly filtered and URL-prefixed for the user's role workspace.
 * e.g. Owner gets /owner/branches, Staff gets /staff/kitchen.
 */
export function getRoleNavItems(role: string, items: NavItem[]): NavItem[] {
  const normalizedRole = (role || 'staff').toLowerCase();
  const allowed =
    ROLE_ALLOWED_SUBPATHS[normalizedRole] || ROLE_ALLOWED_SUBPATHS.staff;

  return items
    .filter((item) => {
      const subpath = item.href === '/' ? '' : item.href.replace(/^\//, '');
      const rootSegment = subpath.split('/')[0];
      return allowed.includes(rootSegment);
    })
    .map((item) => ({
      ...item,
      href:
        item.href === '/'
          ? `/${normalizedRole}`
          : `/${normalizedRole}${item.href}`,
    }));
}

/**
 * Resolves the workspace prefix ('/owner' | '/manager' | '/staff' | '') from URL or role.
 */
export function getRolePrefix(pathname?: string | null, role?: string | null): string {
  if (pathname?.startsWith('/owner')) return '/owner';
  if (pathname?.startsWith('/manager')) return '/manager';
  if (pathname?.startsWith('/staff')) return '/staff';
  const normalized = role?.trim().toLowerCase();
  if (normalized === 'owner' || normalized === 'manager' || normalized === 'staff') {
    return `/${normalized}`;
  }
  return '';
}
