import React, { useState } from 'react';
import { useHotel } from '../../context/HotelContext';
import { StaffUser, StaffRole } from '../../types/hotel';
import { STATIC_ROLE_PERMISSIONS, StaticStaffRole, PERMISSION_CATALOG, RBAC_ROLE_PRESETS } from '../../services/supabase';
import { 
  Users, 
  ShieldCheck, 
  Key, 
  Edit3, 
  Trash2, 
  Plus, 
  RotateCcw,
  CheckCircle,
  AlertTriangle,
  Lock
} from 'lucide-react';
import { useModalDismiss, ModalDismissButton } from '../Common/ModalDismissHandler';

export const AdminUserManager: React.FC = () => {
  const { 
    staff, 
    activeUser,
    addStaff, 
    deleteStaff, 
    updateStaffCredentials, 
    resetAllHotelDataToDefault,
    showToast,
    addAuditLog 
  } = useHotel();

  const [isAddUserOpen, setIsAddUserOpen] = useState(false);
  const [editingStaff, setEditingStaff] = useState<StaffUser | null>(null);
  const [confirmResetPending, setConfirmResetPending] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Add User Form State
  const [name, setName] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('+977 98');
  const [role, setRole] = useState<StaffRole>('receptionist');
  const [permissions, setPermissions] = useState<string[]>([...STATIC_ROLE_PERMISSIONS.receptionist]);
  const [department, setDepartment] = useState('Front Office & Concierge');

  // Edit Modal State
  const [editUsername, setEditUsername] = useState('');
  const [editPassword, setEditPassword] = useState('');
  const [editName, setEditName] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [editRole, setEditRole] = useState<StaffRole>('receptionist');
  const [editPermissions, setEditPermissions] = useState<string[]>([]);
  const [editDepartment, setEditDepartment] = useState('');
  const [editStatus, setEditStatus] = useState<'active' | 'on-leave' | 'inactive'>('active');

  useModalDismiss(isAddUserOpen, () => setIsAddUserOpen(false));
  useModalDismiss(Boolean(editingStaff), () => setEditingStaff(null));

  const togglePermKey = (list: string[], key: string): string[] =>
    list.includes(key) ? list.filter((p) => p !== key) : [...list, key];

  const handleStartEdit = (member: StaffUser) => {
    setEditingStaff(member);
    setEditUsername(member.username || '');
    setEditPassword('');
    setEditName(member.name);
    setEditEmail(member.email || '');
    setEditRole(member.role);
    setEditPermissions(
      Array.isArray(member.permissions) && member.permissions.length > 0
        ? [...member.permissions]
        : [...(STATIC_ROLE_PERMISSIONS[member.role as StaticStaffRole] || ['view_availability'])]
    );
    setEditDepartment(member.department);
    setEditStatus(member.status);
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingStaff) return;

    if (editPassword.trim() && editPassword.trim().length < 8) {
      showToast('Weak Password', 'New password must be at least 8 characters.', 'warning');
      return;
    }

    await updateStaffCredentials(editingStaff.id, {
      username: editUsername.trim().toLowerCase(),
      password: editPassword.trim() || undefined,
      name: editName,
      email: editEmail.trim().toLowerCase() || undefined,
      role: editRole,
      permissions: editPermissions,
      department: editDepartment,
      status: editStatus,
    });

    setEditingStaff(null);
  };

  const handleAddSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!username.trim() || !name.trim()) return;
    if (password.trim().length < 8) {
      showToast('Weak Password', 'Initial password must be at least 8 characters.', 'warning');
      return;
    }

    const effectivePermissions =
      permissions.length > 0
        ? [...permissions]
        : [...(STATIC_ROLE_PERMISSIONS[role as StaticStaffRole] || ['view_availability'])];

    await addStaff({
      name,
      username: username.trim().toLowerCase(),
      password: password.trim(),
      email: email || `${username.trim().toLowerCase()}@kamalhotel.np`,
      phone,
      role,
      permissions: effectivePermissions,
      status: 'active',
      lastActive: 'Just created',
      department,
    });

    setName('');
    setUsername('');
    setPassword('');
    setEmail('');
    setPermissions([...STATIC_ROLE_PERMISSIONS.receptionist]);
    setIsAddUserOpen(false);
  };

  const handleResetAll = () => {
    if (!confirmResetPending) {
      setConfirmResetPending(true);
      setTimeout(() => setConfirmResetPending(false), 5000);
      return;
    }
    setConfirmResetPending(false);
    resetAllHotelDataToDefault();
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="bg-white dark:bg-stone-900 rounded-xl border border-stone-200 dark:border-stone-800 p-5 shadow-sm flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-amber-700 dark:text-amber-400" />
            <h2 className="text-lg font-serif font-bold text-stone-900 dark:text-stone-100">
              Admin Governance & Credential Balancer
            </h2>
          </div>
          <p className="text-xs text-stone-500 mt-1">
            Super Admin master controls: balances all hotel staff usernames, passwords, access privileges, and system parameters to ensure frictionless operation.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => setIsAddUserOpen(true)}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-amber-700 hover:bg-amber-800 text-white transition shadow-sm cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Create Staff User</span>
          </button>

          <button
            type="button"
            onClick={handleResetAll}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
              confirmResetPending
                ? 'bg-red-700 hover:bg-red-800 text-white'
                : 'bg-red-100 dark:bg-red-950/60 text-red-700 dark:text-red-300 hover:bg-red-200'
            }`}
            title="Reset system to clean demo slate"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>{confirmResetPending ? 'Confirm Factory Reset?' : 'Reset Demo Data'}</span>
          </button>
        </div>
      </div>

      {/* Staff User Directory Table */}
      <div className="bg-white dark:bg-stone-900 rounded-xl border border-stone-200 dark:border-stone-800 p-5 shadow-sm space-y-4">
        <h3 className="font-serif font-bold text-stone-900 dark:text-stone-100 text-base">
          Master Staff Credentials & Access Directory ({staff.length})
        </h3>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-stone-100 dark:bg-stone-800 text-stone-600 dark:text-stone-300 font-semibold border-b border-stone-200 dark:border-stone-700">
              <tr>
                <th className="py-2.5 px-3">Name & Department</th>
                <th className="py-2.5 px-3">Username</th>
                <th className="py-2.5 px-3">Password</th>
                <th className="py-2.5 px-3">Role</th>
                <th className="py-2.5 px-3">Status</th>
                <th className="py-2.5 px-3">Contact Email / Phone</th>
                <th className="py-2.5 px-3 text-center">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-200 dark:divide-stone-800">
              {staff.map((member) => (
                <tr key={member.id} className="hover:bg-stone-50 dark:hover:bg-stone-800/50">
                  <td className="py-3 px-3">
                    <div className="font-bold text-stone-900 dark:text-stone-100">{member.name}</div>
                    <div className="text-[11px] text-stone-500">{member.department}</div>
                  </td>
                  <td className="py-3 px-3 font-mono font-semibold text-amber-700 dark:text-amber-400">
                    {member.username}
                  </td>
                  <td className="py-3 px-3 font-mono">
                    <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 px-2 py-0.5 rounded border border-emerald-200 dark:border-emerald-800">
                      <Lock className="w-2.5 h-2.5" />
                      <span>Hashed / Encrypted</span>
                    </span>
                  </td>
                  <td className="py-3 px-3">
                    <span className="font-mono text-[10px] font-bold uppercase px-2 py-0.5 rounded bg-stone-200 dark:bg-stone-800 text-stone-800 dark:text-stone-200">
                      {member.role.replace('_', ' ')}
                    </span>
                    <div className="text-[10px] font-mono text-stone-500 mt-0.5">
                      {member.permissions?.length || 0} permissions
                    </div>
                  </td>
                  <td className="py-3 px-3">
                    <span
                      className={`text-[10px] font-mono font-bold uppercase px-2 py-0.5 rounded ${
                        member.status === 'active'
                          ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                          : 'bg-stone-200 text-stone-600'
                      }`}
                    >
                      {member.status}
                    </span>
                  </td>
                  <td className="py-3 px-3 font-mono text-[11px] text-stone-500">
                    <div>{member.email}</div>
                    <div>{member.phone}</div>
                  </td>
                  <td className="py-3 px-3 text-center">
                    <div className="flex items-center justify-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleStartEdit(member)}
                        className="px-2.5 py-1 rounded bg-stone-100 dark:bg-stone-800 hover:bg-stone-200 text-stone-700 dark:text-stone-300 text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
                        title="Edit credentials or reset password"
                      >
                        <Key className="w-3 h-3 text-amber-600" />
                        <span>Edit</span>
                      </button>

                      {staff.length > 1 && member.role !== 'super_admin' && member.id !== activeUser?.id && (
                        confirmDeleteId === member.id ? (
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={async () => {
                                await deleteStaff(member.id);
                                setConfirmDeleteId(null);
                              }}
                              className="px-2 py-1 rounded bg-rose-600 hover:bg-rose-700 text-white text-[10px] font-bold cursor-pointer"
                            >
                              Confirm Delete
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="px-1.5 py-1 rounded bg-stone-200 dark:bg-stone-700 text-stone-700 dark:text-stone-200 text-[10px] cursor-pointer"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(member.id)}
                            className="p-1 rounded text-stone-400 hover:text-red-500 cursor-pointer"
                            title="Delete staff account"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modal: Edit Credentials */}
      {editingStaff && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setEditingStaff(null)}
        >
          <div
            className="bg-white dark:bg-stone-900 rounded-2xl border border-stone-200 dark:border-stone-800 max-w-2xl w-full max-h-[88vh] flex flex-col overflow-hidden shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-3.5 border-b border-stone-200 dark:border-stone-800 flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <Key className="w-5 h-5 text-amber-600 shrink-0" />
                <h3 className="font-serif font-bold text-base text-stone-900 dark:text-stone-100 truncate">
                  Edit Staff Credentials &amp; Permissions ({editingStaff.name})
                </h3>
              </div>
              <ModalDismissButton onClose={() => setEditingStaff(null)} ariaLabel="Close Edit Staff Modal" />
            </div>

            <form onSubmit={handleSaveEdit} className="p-5 space-y-3 overflow-y-auto flex-1">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-stone-700 dark:text-stone-300 mb-1">
                    Full Staff Name
                  </label>
                  <input
                    type="text"
                    required
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    className="w-full text-xs px-3 py-2 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-950 text-stone-900 dark:text-stone-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-stone-700 dark:text-stone-300 mb-1">
                    Username (Used for Login)
                  </label>
                  <input
                    type="text"
                    required
                    value={editUsername}
                    onChange={(e) => setEditUsername(e.target.value)}
                    className="w-full text-xs px-3 py-2 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-950 text-stone-900 dark:text-stone-100 font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-stone-700 dark:text-stone-300 mb-1">
                    Official Email
                  </label>
                  <input
                    type="email"
                    value={editEmail}
                    onChange={(e) => setEditEmail(e.target.value)}
                    className="w-full text-xs px-3 py-2 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-950 text-stone-900 dark:text-stone-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-stone-700 dark:text-stone-300 mb-1">
                    Rotate Password (Optional — min 8 chars)
                  </label>
                  <input
                    type="password"
                    minLength={8}
                    placeholder="Leave blank to keep existing password"
                    value={editPassword}
                    onChange={(e) => setEditPassword(e.target.value)}
                    className="w-full text-xs px-3 py-2 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-950 text-stone-900 dark:text-stone-100 font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-stone-700 dark:text-stone-300 mb-1">
                    Role
                  </label>
                  <select
                    value={editRole}
                    onChange={(e) => {
                      const nextRole = e.target.value as StaffRole;
                      setEditRole(nextRole);
                      setEditPermissions([...(STATIC_ROLE_PERMISSIONS[nextRole as StaticStaffRole] || ['view_availability'])]);
                    }}
                    className="w-full text-xs px-3 py-2 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-950 text-stone-900 dark:text-stone-100"
                  >
                    <option value="super_admin">Super Admin (All Privileges)</option>
                    <option value="admin">Hotel Admin (CMS, Rates &amp; Rooms)</option>
                    <option value="hotel_manager">Hotel Manager</option>
                    <option value="restaurant_owner">Restaurant Owner (Dining POS &amp; P&amp;L)</option>
                    <option value="receptionist">Receptionist / Front Desk</option>
                    <option value="waiter">Waiter (POS &amp; Dining)</option>
                    <option value="chef">Head Chef (KDS)</option>
                    <option value="housekeeping">Housekeeping Supervisor</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-stone-700 dark:text-stone-300 mb-1">
                    Status
                  </label>
                  <select
                    value={editStatus}
                    onChange={(e) => setEditStatus(e.target.value as any)}
                    className="w-full text-xs px-3 py-2 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-950 text-stone-900 dark:text-stone-100"
                  >
                    <option value="active">Active</option>
                    <option value="on-leave">On Leave</option>
                    <option value="inactive">Inactive</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-stone-700 dark:text-stone-300 mb-1">
                  Department
                </label>
                <input
                  type="text"
                  value={editDepartment}
                  onChange={(e) => setEditDepartment(e.target.value)}
                  className="w-full text-xs px-3 py-2 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-950 text-stone-900 dark:text-stone-100"
                />
              </div>

              <div className="pt-2 border-t border-stone-200 dark:border-stone-800 space-y-2">
                <div className="text-xs font-semibold text-stone-700 dark:text-stone-300">
                  Apply Operational Preset ({editPermissions.length} active permissions)
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {RBAC_ROLE_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => {
                        setEditRole(preset.baseRole);
                        setEditDepartment(preset.department);
                        setEditPermissions([...preset.permissions]);
                      }}
                      className="px-2 py-1 rounded border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 text-[11px] font-semibold cursor-pointer"
                    >
                      + {preset.label}
                    </button>
                  ))}
                </div>
                <div className="max-h-48 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-1.5 p-2 rounded-lg border border-stone-200 dark:border-stone-800 bg-stone-50 dark:bg-stone-950/50">
                  {PERMISSION_CATALOG.map((perm) => {
                    const checked = editPermissions.includes(perm.key);
                    return (
                      <label
                        key={perm.key}
                        className="flex items-start gap-2 text-[11px] p-1 rounded hover:bg-white dark:hover:bg-stone-900 cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => setEditPermissions((prev) => togglePermKey(prev, perm.key))}
                          className="mt-0.5 accent-amber-600"
                        />
                        <span>
                          <span className="font-semibold block">{perm.label}</span>
                          <span className="text-[10px] font-mono text-stone-400">{perm.key}</span>
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>

              <div className="pt-3 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditingStaff(null)}
                  className="px-3 py-1.5 rounded-lg text-xs font-semibold text-stone-600 dark:text-stone-400"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg text-xs font-semibold bg-amber-700 hover:bg-amber-800 text-white transition cursor-pointer"
                >
                  Save Credentials &amp; Permissions
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Add User */}
      {isAddUserOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setIsAddUserOpen(false)}
        >
          <div
            className="bg-white dark:bg-stone-900 rounded-2xl border border-stone-200 dark:border-stone-800 max-w-2xl w-full max-h-[88vh] flex flex-col overflow-hidden shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-3.5 border-b border-stone-200 dark:border-stone-800 flex items-center justify-between gap-2 shrink-0">
              <h3 className="font-serif font-bold text-base text-stone-900 dark:text-stone-100">
                Create New Staff Account &amp; Access Profile
              </h3>
              <ModalDismissButton onClose={() => setIsAddUserOpen(false)} ariaLabel="Close Create Staff Modal" />
            </div>
            <form onSubmit={handleAddSubmit} className="p-5 space-y-3 overflow-y-auto flex-1">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-stone-700 dark:text-stone-300 mb-1">
                    Full Staff Name *
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Maya Tamang"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className="w-full text-xs px-3 py-2 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-950 text-stone-900 dark:text-stone-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-stone-700 dark:text-stone-300 mb-1">
                    Official Email
                  </label>
                  <input
                    type="email"
                    placeholder="e.g. maya@kamalhotel.np"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full text-xs px-3 py-2 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-950 text-stone-900 dark:text-stone-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-stone-700 dark:text-stone-300 mb-1">
                    Login Username *
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. maya"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    className="w-full text-xs px-3 py-2 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-950 text-stone-900 dark:text-stone-100 font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-stone-700 dark:text-stone-300 mb-1">
                    Initial Password * (Minimum 8 characters)
                  </label>
                  <input
                    type="password"
                    required
                    minLength={8}
                    placeholder="Enter strong password (min 8 chars)"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full text-xs px-3 py-2 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-950 text-stone-900 dark:text-stone-100 font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-stone-700 dark:text-stone-300 mb-1">
                    Role
                  </label>
                  <select
                    value={role}
                    onChange={(e) => {
                      const r = e.target.value as StaffRole;
                      setRole(r);
                      setPermissions([...(STATIC_ROLE_PERMISSIONS[r as StaticStaffRole] || ['view_availability'])]);
                      if (r === 'receptionist') setDepartment('Front Office & Concierge');
                      else if (r === 'waiter') setDepartment('Restaurant & Banquet Service');
                      else if (r === 'chef') setDepartment('Culinary & Ground-Floor Restaurant');
                      else if (r === 'housekeeping') setDepartment('Housekeeping & Laundry');
                      else if (r === 'hotel_manager') setDepartment('Operations & Guest Relations');
                      else if (r === 'restaurant_owner') setDepartment('Ground-Floor Dining & Bar Ownership');
                      else if (r === 'admin') setDepartment('Hotel Administration & Customization');
                      else if (r === 'super_admin') setDepartment('Platform Ownership & IT');
                    }}
                    className="w-full text-xs px-3 py-2 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-950 text-stone-900 dark:text-stone-100"
                  >
                    <option value="receptionist">Receptionist / Front Desk</option>
                    <option value="waiter">Waiter (POS &amp; Dining)</option>
                    <option value="chef">Head Chef (KDS)</option>
                    <option value="housekeeping">Housekeeping Supervisor</option>
                    <option value="restaurant_owner">Restaurant Owner</option>
                    <option value="hotel_manager">Hotel Manager</option>
                    <option value="admin">Hotel Admin</option>
                    <option value="super_admin">Super Admin</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-stone-700 dark:text-stone-300 mb-1">
                    Department
                  </label>
                  <input
                    type="text"
                    value={department}
                    onChange={(e) => setDepartment(e.target.value)}
                    className="w-full text-xs px-3 py-2 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-950 text-stone-900 dark:text-stone-100"
                  />
                </div>
              </div>

              <div className="pt-2 border-t border-stone-200 dark:border-stone-800 space-y-2">
                <div className="text-xs font-semibold text-stone-700 dark:text-stone-300">
                  Quick Operational Presets ({permissions.length} selected permissions)
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {RBAC_ROLE_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => {
                        setRole(preset.baseRole);
                        setDepartment(preset.department);
                        setPermissions([...preset.permissions]);
                      }}
                      className="px-2 py-1 rounded border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 text-[11px] font-semibold cursor-pointer"
                    >
                      + {preset.label}
                    </button>
                  ))}
                </div>
                <div className="max-h-44 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-1.5 p-2 rounded-lg border border-stone-200 dark:border-stone-800 bg-stone-50 dark:bg-stone-950/50">
                  {PERMISSION_CATALOG.map((perm) => {
                    const checked = permissions.includes(perm.key);
                    return (
                      <label
                        key={perm.key}
                        className="flex items-start gap-2 text-[11px] p-1 rounded hover:bg-white dark:hover:bg-stone-900 cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => setPermissions((prev) => togglePermKey(prev, perm.key))}
                          className="mt-0.5 accent-amber-600"
                        />
                        <span>
                          <span className="font-semibold block">{perm.label}</span>
                          <span className="text-[10px] font-mono text-stone-400">{perm.key}</span>
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>

              <div className="pt-3 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsAddUserOpen(false)}
                  className="px-3 py-1.5 rounded-lg text-xs font-semibold text-stone-600 dark:text-stone-400"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg text-xs font-semibold bg-amber-700 hover:bg-amber-800 text-white transition cursor-pointer"
                >
                  Create User
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
