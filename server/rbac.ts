import type { StaffRole } from '../src/types/hotel';

export interface PermissionCatalogItem {
  key: string;
  label: string;
  group: 'Front Office' | 'Rooms & Housekeeping' | 'Dining & Inventory' | 'Finance & Billing' | 'Admin & Governance';
  description: string;
}

export const PERMISSION_CATALOG: readonly PermissionCatalogItem[] = [
  // Front Office
  { key: 'manage_bookings', label: 'Manage Reservations', group: 'Front Office', description: 'Create, update, confirm, and cancel bookings' },
  { key: 'process_checkin', label: 'Process Check-in / Check-out', group: 'Front Office', description: 'Assign GRC, PIN passcodes, keycards, check-ins/outs' },
  { key: 'assign_rooms', label: 'Assign Room Units', group: 'Front Office', description: 'Assign/move physical rooms and manage floors' },
  { key: 'view_availability', label: 'View Room Availability', group: 'Front Office', description: 'Read live occupancy and unit statuses' },
  { key: 'manage_coupons', label: 'Manage Promo Coupons', group: 'Front Office', description: 'Create/edit/toggle discount vouchers' },
  { key: 'view_guest_preferences', label: 'View VIP & Guest Preferences', group: 'Front Office', description: 'Access VIP profiles & guest preferences' },

  // Rooms & Housekeeping
  { key: 'manage_rooms', label: 'Manage Room Categories', group: 'Rooms & Housekeeping', description: 'Create/edit/upload room types & capacities' },
  { key: 'manage_rooms_cleanliness', label: 'Housekeeping & Turnovers', group: 'Rooms & Housekeeping', description: 'Update clean status, inspections, maintenance & lost/found' },
  { key: 'modify_rates', label: 'Override & Modify Rates', group: 'Rooms & Housekeeping', description: 'Change room tariffs and seasonal surge pricing' },
  { key: 'override_rates', label: 'Spot Tariff Override', group: 'Rooms & Housekeeping', description: 'Apply manual rate overrides on check-in/folios' },

  // Dining & Inventory
  { key: 'manage_restaurant_pos', label: 'Operate Restaurant POS', group: 'Dining & Inventory', description: 'Manage dine-in tables, waiter POS orders, settle KOTs' },
  { key: 'view_dining_orders', label: 'Kitchen Display (KDS) & Orders', group: 'Dining & Inventory', description: 'View and update KOT kitchen queue statuses' },
  { key: 'view_kot', label: 'Print & View KOT Tickets', group: 'Dining & Inventory', description: 'Inspect KOT prep tickets' },
  { key: 'manage_menu_specials', label: 'Edit Menu & Chef Specials', group: 'Dining & Inventory', description: 'Add/edit menu items & availability' },
  { key: 'view_breakfast_counts', label: 'Breakfast & Meal Counts', group: 'Dining & Inventory', description: 'View in-house meal counts' },
  { key: 'room_service_dispatch', label: 'Dispatch Room Service', group: 'Dining & Inventory', description: 'Assign & deliver room service & amenity requests' },
  { key: 'manage_inventory', label: 'Stock & Storekeeper Inventory', group: 'Dining & Inventory', description: 'Manage stock levels, restocks, and floor supplies' },

  // Finance & Billing
  { key: 'print_bills', label: 'Print & Issue Bills', group: 'Finance & Billing', description: 'Generate invoices, record payments, print/export PDFs' },
  { key: 'view_finances', label: 'View Accounting, P&L & Expenses', group: 'Finance & Billing', description: 'Access P&L reports, OPEX expenses & IRD CBMS logs' },
  { key: 'view_dining_revenue', label: 'View Dining & F&B Revenue', group: 'Finance & Billing', description: 'View restaurant revenue summaries' },
  { key: 'approve_discounts', label: 'Approve Folio Discounts', group: 'Finance & Billing', description: 'Authorize manual discounts on master invoices' },
  { key: 'void_invoices', label: 'Void / Refund Invoices', group: 'Finance & Billing', description: 'Mark bills voided or process payment refunds' },
  { key: 'run_night_audit', label: 'Run Night Audit & Day Close', group: 'Finance & Billing', description: 'Close daily revenue & reconcile cash drawer' },
  { key: 'export_reports', label: 'Export Financial CSV / Reports', group: 'Finance & Billing', description: 'Download accounting, P&L, and tax reports' },
  { key: 'manage_billing_templates', label: 'Customize Bill Templates', group: 'Finance & Billing', description: 'Configure bill sections, headers, printer presets' },

  // Admin & Governance
  { key: 'edit_cms', label: 'Edit Hotel Website CMS', group: 'Admin & Governance', description: 'Modify hero, copy, FAQs, amenities & theme' },
  { key: 'manage_staff', label: 'Manage Staff & Permissions', group: 'Admin & Governance', description: 'Create/edit staff accounts, credentials & RBAC grants' },
  { key: 'view_audit_logs', label: 'View Audit Trail Logs', group: 'Admin & Governance', description: 'Inspect immutable staff/system security logs' },
  { key: 'manage_smtp', label: 'Configure Email / SMTP', group: 'Admin & Governance', description: 'Edit encrypted SMTP credentials & notification jobs' },
  { key: 'supabase_sync', label: 'Database Sync & Storage', group: 'Admin & Governance', description: 'Manage Supabase sync & DB diagnostics' },
  { key: 'all_access', label: 'Full Super Admin Access', group: 'Admin & Governance', description: 'Unrestricted access across all endpoints & modules' },
];

export interface RbacRolePreset {
  id: string;
  label: string;
  baseRole: StaffRole;
  department: string;
  description: string;
  permissions: string[];
}

export const RBAC_ROLE_PRESETS: readonly RbacRolePreset[] = [
  {
    id: 'accountant_cashier',
    label: 'Accountant / Cashier',
    baseRole: 'hotel_manager',
    department: 'Accounts & Billing',
    description: 'Full billing, P&L, OPEX, refunds, discount approvals, IRD CBMS & exports without CMS/staff deletion.',
    permissions: [
      'view_finances',
      'view_dining_revenue',
      'print_bills',
      'approve_discounts',
      'void_invoices',
      'export_reports',
      'run_night_audit',
      'manage_billing_templates',
      'view_audit_logs',
      'view_availability',
    ],
  },
  {
    id: 'storekeeper_inventory',
    label: 'Storekeeper / Inventory Controller',
    baseRole: 'chef',
    department: 'Stores & Purchasing',
    description: 'Dedicated stock/inventory & floor supplies control without room tariff or financial override.',
    permissions: ['manage_inventory', 'manage_rooms_cleanliness', 'view_dining_orders', 'view_availability'],
  },
  {
    id: 'night_auditor',
    label: 'Night Auditor / Shift Close Officer',
    baseRole: 'hotel_manager',
    department: 'Night Audit & Front Office',
    description: 'End-of-day Night Audit closing, front desk check-ins, cash drawer verification & folio audit.',
    permissions: [
      'run_night_audit',
      'view_finances',
      'print_bills',
      'process_checkin',
      'manage_bookings',
      'view_availability',
      'view_audit_logs',
      'export_reports',
    ],
  },
  {
    id: 'front_desk_lead',
    label: 'Front Desk Supervisor',
    baseRole: 'receptionist',
    department: 'Front Office & Concierge',
    description: 'Receptionist powers plus folio discount approval, rate overrides & digital keycards.',
    permissions: [
      'process_checkin',
      'manage_bookings',
      'view_availability',
      'assign_rooms',
      'print_bills',
      'manage_coupons',
      'approve_discounts',
      'override_rates',
      'view_guest_preferences',
      'room_service_dispatch',
    ],
  },
];

export const ALL_STAFF_ROLES: readonly StaffRole[] = [
  'super_admin',
  'admin',
  'hotel_manager',
  'restaurant_owner',
  'receptionist',
  'chef',
  'waiter',
  'housekeeping',
] as const;

export const ROLE_PERMISSIONS: Record<StaffRole, readonly string[]> = {
  super_admin: [
    'all_access',
    'manage_staff',
    'edit_cms',
    'modify_rates',
    'override_rates',
    'manage_bookings',
    'manage_rooms',
    'view_finances',
    'view_dining_revenue',
    'approve_discounts',
    'void_invoices',
    'run_night_audit',
    'export_reports',
    'manage_billing_templates',
    'view_audit_logs',
    'supabase_sync',
    'manage_smtp',
    'print_bills',
    'process_checkin',
    'assign_rooms',
    'manage_coupons',
    'manage_restaurant_pos',
    'manage_menu_specials',
    'manage_inventory',
    'manage_rooms_cleanliness',
    'room_service_dispatch',
  ],
  admin: [
    'edit_cms',
    'modify_rates',
    'override_rates',
    'manage_bookings',
    'manage_rooms',
    'view_finances',
    'view_audit_logs',
    'manage_coupons',
    'process_checkin',
    'assign_rooms',
    'print_bills',
    'approve_discounts',
    'void_invoices',
    'run_night_audit',
    'export_reports',
    'manage_billing_templates',
    'manage_restaurant_pos',
    'manage_menu_specials',
    'manage_inventory',
    'manage_rooms_cleanliness',
    'room_service_dispatch',
    'manage_smtp',
  ],
  hotel_manager: [
    'manage_bookings',
    'manage_rooms',
    'modify_rates',
    'override_rates',
    'process_checkin',
    'assign_rooms',
    'print_bills',
    'approve_discounts',
    'void_invoices',
    'run_night_audit',
    'export_reports',
    'manage_billing_templates',
    'manage_coupons',
    'manage_restaurant_pos',
    'manage_menu_specials',
    'manage_inventory',
    'manage_rooms_cleanliness',
    'room_service_dispatch',
    'view_finances',
    'view_audit_logs',
  ],
  restaurant_owner: [
    'manage_restaurant_pos',
    'view_dining_revenue',
    'manage_menu_specials',
    'view_kot',
    'manage_inventory',
    'view_dining_orders',
    'room_service_dispatch',
    'export_reports',
  ],
  receptionist: [
    'process_checkin',
    'manage_bookings',
    'view_availability',
    'assign_rooms',
    'print_bills',
    'manage_coupons',
  ],
  chef: [
    'view_dining_orders',
    'manage_menu_specials',
    'view_breakfast_counts',
    'manage_inventory',
  ],
  waiter: [
    'view_dining_orders',
    'room_service_dispatch',
    'view_guest_preferences',
  ],
  housekeeping: [
    'manage_rooms_cleanliness',
    'view_availability',
  ],
};

export function isValidStaffRole(value: unknown): value is StaffRole {
  return typeof value === 'string' && (ALL_STAFF_ROLES as readonly string[]).includes(value);
}

export function getPermissionsForRole(role: StaffRole): string[] {
  return [...(ROLE_PERMISSIONS[role] || ['view_availability'])];
}

export function sanitizePermissionsList(input: unknown, fallbackRole: StaffRole): string[] {
  if (Array.isArray(input)) {
    const cleaned = Array.from(
      new Set(
        input
          .filter((p): p is string => typeof p === 'string')
          .map((p) => p.trim())
          .filter(Boolean)
      )
    );
    if (cleaned.length > 0) return cleaned;
  }
  return getPermissionsForRole(fallbackRole);
}

export function userHasPermission(
  user: { role?: StaffRole | 'guest' | null; permissions?: readonly string[] } | null | undefined,
  permission: string
): boolean {
  if (!user || !user.role || user.role === 'guest') return false;
  if (user.role === 'super_admin') return true;
  const perms = Array.isArray(user.permissions) && user.permissions.length > 0
    ? user.permissions
    : ROLE_PERMISSIONS[user.role] || [];
  return perms.includes('all_access') || perms.includes(permission);
}

export function userHasAnyPermission(
  user: { role?: StaffRole | 'guest' | null; permissions?: readonly string[] } | null | undefined,
  permissions: readonly string[]
): boolean {
  return permissions.some((p) => userHasPermission(user, p));
}

export function hasRolePermission(role: StaffRole | 'guest' | null | undefined, permission: string): boolean {
  if (!role || role === 'guest') return false;
  if (role === 'super_admin') return true;
  const perms = ROLE_PERMISSIONS[role];
  if (!perms) return false;
  return perms.includes('all_access') || perms.includes(permission);
}
