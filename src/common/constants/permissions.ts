/**
 * RBAC permission + role catalog — the single source of truth shared by the
 * permission decorators (`@RequireProjectPermission`/`@RequireOrgPermission`)
 * and the Prisma seed (`prisma/seed.ts`).
 *
 * `permissions.id` in the DB IS the permission code (there is no separate code
 * column), so the string values here are written verbatim to `permissions.id`
 * and referenced by `role_permissions.permission_id`.
 */

export const PERMISSIONS = {
  PROJECT_CREATE: 'project:create',
  PROJECT_VIEW: 'project:view',
  PROJECT_EDIT: 'project:edit',
  PROJECT_DELETE: 'project:delete',
  BOQ_VIEW: 'boq:view',
  BOQ_CREATE_ESTIMATE: 'boq:create_estimate',
  ESTIMATE_GENERATE: 'estimate:generate',
  DRAWING_VIEW: 'drawing:view',
  DRAWING_REQUEST_REVISION: 'drawing:request_revision',
  DRAWING_REVIEW_REVISION: 'drawing:review_revision',
  DRAWING_UPLOAD_REVISION: 'drawing:upload_revision',
  PAYMENT_VIEW: 'payment:view',
  PAYMENT_TRIGGER_REQUEST: 'payment:trigger_request',
  PAYMENT_MARK_PAID: 'payment:mark_paid',
  PAYMENT_MILESTONE_MANAGE: 'payment_milestone:manage',
  DASHBOARD_VIEW: 'dashboard:view',
  CAMERA_VIEW: 'camera:view',
  INVITATIONS_SEND: 'invitations:send',
  LOG_CREATE: 'log:create',
  MILESTONE_EDIT: 'milestone:edit',
  ESTIMATE_APPROVE: 'estimate:approve',
  DOCUMENT_APPROVE: 'document:approve',
  AUDIT_VIEW: 'audit:view',
  USER_MANAGE: 'user:manage',
  MATERIAL_MANAGE: 'material:manage',
} as const;

export type PermissionCode = (typeof PERMISSIONS)[keyof typeof PERMISSIONS];

export interface PermissionDef {
  code: PermissionCode;
  description: string;
  category: string;
}

export const PERMISSION_CATALOG: PermissionDef[] = [
  {
    code: PERMISSIONS.PROJECT_CREATE,
    description: 'Create a project within the organization',
    category: 'project',
  },
  {
    code: PERMISSIONS.PROJECT_VIEW,
    description: 'View a project',
    category: 'project',
  },
  {
    code: PERMISSIONS.PROJECT_EDIT,
    description: 'Edit a project',
    category: 'project',
  },
  {
    code: PERMISSIONS.PROJECT_DELETE,
    description: 'Delete a project',
    category: 'project',
  },
  {
    code: PERMISSIONS.BOQ_VIEW,
    description: 'View the BOQ estimate',
    category: 'boq',
  },
  {
    code: PERMISSIONS.BOQ_CREATE_ESTIMATE,
    description: 'Create/update BOQ estimate lines',
    category: 'boq',
  },
  {
    code: PERMISSIONS.ESTIMATE_GENERATE,
    description: 'Generate a preliminary estimate from a project plan',
    category: 'estimate',
  },
  {
    code: PERMISSIONS.DRAWING_VIEW,
    description: 'View design documents/drawings',
    category: 'drawing',
  },
  {
    code: PERMISSIONS.DRAWING_REQUEST_REVISION,
    description: 'Request an included design revision',
    category: 'drawing',
  },
  {
    code: PERMISSIONS.DRAWING_REVIEW_REVISION,
    description: 'Review design revision requests and share feedback',
    category: 'drawing',
  },
  {
    code: PERMISSIONS.DRAWING_UPLOAD_REVISION,
    description: 'Upload a drawing revision',
    category: 'drawing',
  },
  {
    code: PERMISSIONS.PAYMENT_VIEW,
    description: 'View payment milestones',
    category: 'payment',
  },
  {
    code: PERMISSIONS.PAYMENT_TRIGGER_REQUEST,
    description: 'Trigger a payment request',
    category: 'payment',
  },
  {
    code: PERMISSIONS.PAYMENT_MARK_PAID,
    description: 'Mark a payment paid manually',
    category: 'payment',
  },
  {
    code: PERMISSIONS.PAYMENT_MILESTONE_MANAGE,
    description: "Create and update a project's payment milestone schedule",
    category: 'payment',
  },
  {
    code: PERMISSIONS.DASHBOARD_VIEW,
    description: 'View the project dashboard',
    category: 'dashboard',
  },
  {
    code: PERMISSIONS.CAMERA_VIEW,
    description: 'View live site cameras',
    category: 'camera',
  },
  {
    code: PERMISSIONS.INVITATIONS_SEND,
    description: 'Invite a user to an organization',
    category: 'invitations',
  },
  {
    code: PERMISSIONS.LOG_CREATE,
    description: 'Create a daily site log',
    category: 'log',
  },
  {
    code: PERMISSIONS.MILESTONE_EDIT,
    description: 'Edit milestone progress',
    category: 'milestone',
  },
  {
    code: PERMISSIONS.ESTIMATE_APPROVE,
    description: 'Approve a BOQ estimate',
    category: 'estimate',
  },
  {
    code: PERMISSIONS.DOCUMENT_APPROVE,
    description: 'Approve a document/drawing',
    category: 'document',
  },
  {
    code: PERMISSIONS.AUDIT_VIEW,
    description: 'View the audit log',
    category: 'audit',
  },
  {
    code: PERMISSIONS.USER_MANAGE,
    description: 'Manage users and role assignments',
    category: 'user',
  },
  {
    code: PERMISSIONS.MATERIAL_MANAGE,
    description: 'Manage the organization material catalog',
    category: 'material',
  },
];

// Prisma's generated RoleScope enum type is a union of these string literals,
// so a literal here is assignable to `roles.scope` without importing the client.
type RoleScope = 'ORGANIZATION' | 'PROJECT';

export const ROLES = {
  ORG_ADMIN: 'role_org_admin',
  PROJECT_MANAGER: 'role_project_manager',
  SITE_SUPERVISOR: 'role_site_supervisor',
  ARCHITECT_DESIGNER: 'role_architect_designer',
  ENGINEER_CONSULTANT: 'role_engineer_consultant',
  FINANCE_USER: 'role_finance_user',
  CLIENT_HOMEOWNER: 'role_client_homeowner',
  READONLY_AUDITOR: 'role_readonly_auditor',
} as const;

export interface RoleDef {
  id: string;
  name: string;
  description: string;
  scope: RoleScope;
  permissions: PermissionCode[];
}

const P = PERMISSIONS;

export const ROLE_CATALOG: RoleDef[] = [
  {
    id: ROLES.ORG_ADMIN,
    name: 'Organization Admin',
    description: 'Manage company users, projects, catalogs, and settings',
    scope: 'ORGANIZATION',
    permissions: [
      P.PROJECT_CREATE,
      P.PROJECT_VIEW,
      P.PROJECT_EDIT,
      P.PROJECT_DELETE,
      P.DASHBOARD_VIEW,
      P.MILESTONE_EDIT,
      P.LOG_CREATE,
      P.CAMERA_VIEW,
      P.DRAWING_VIEW,
      P.DRAWING_UPLOAD_REVISION,
      P.DRAWING_REQUEST_REVISION,
      P.DOCUMENT_APPROVE,
      P.BOQ_VIEW,
      P.BOQ_CREATE_ESTIMATE,
      P.ESTIMATE_GENERATE,
      P.ESTIMATE_APPROVE,
      P.PAYMENT_VIEW,
      P.PAYMENT_TRIGGER_REQUEST,
      P.PAYMENT_MARK_PAID,
      P.PAYMENT_MILESTONE_MANAGE,
      P.INVITATIONS_SEND,
      P.USER_MANAGE,
      P.AUDIT_VIEW,
      P.MATERIAL_MANAGE,
    ],
  },
  {
    id: ROLES.PROJECT_MANAGER,
    name: 'Project Manager',
    description: 'Own project execution and client communication',
    scope: 'PROJECT',
    permissions: [
      P.PROJECT_VIEW,
      P.PROJECT_EDIT,
      P.PROJECT_DELETE,
      P.DASHBOARD_VIEW,
      P.MILESTONE_EDIT,
      P.LOG_CREATE,
      P.CAMERA_VIEW,
      P.DRAWING_VIEW,
      P.DRAWING_UPLOAD_REVISION,
      P.DRAWING_REQUEST_REVISION,
      P.DOCUMENT_APPROVE,
      P.BOQ_VIEW,
      P.BOQ_CREATE_ESTIMATE,
      P.ESTIMATE_GENERATE,
      P.ESTIMATE_APPROVE,
      P.PAYMENT_VIEW,
      P.PAYMENT_TRIGGER_REQUEST,
      P.USER_MANAGE,
    ],
  },
  {
    id: ROLES.SITE_SUPERVISOR,
    name: 'Site Supervisor',
    description: 'Daily site updates and worker reporting',
    scope: 'PROJECT',
    permissions: [
      P.PROJECT_VIEW,
      P.DASHBOARD_VIEW,
      P.MILESTONE_EDIT,
      P.LOG_CREATE,
      P.CAMERA_VIEW,
      P.DRAWING_VIEW,
      P.DRAWING_UPLOAD_REVISION,
      P.DRAWING_REQUEST_REVISION,
      P.BOQ_VIEW,
      P.BOQ_CREATE_ESTIMATE,
      P.ESTIMATE_GENERATE,
    ],
  },
  {
    id: ROLES.ARCHITECT_DESIGNER,
    name: 'Architect/Designer',
    description: 'Upload and revise drawings/design documents',
    scope: 'PROJECT',
    permissions: [
      P.PROJECT_VIEW,
      P.DASHBOARD_VIEW,
      P.DRAWING_VIEW,
      P.DRAWING_REVIEW_REVISION,
      P.DRAWING_UPLOAD_REVISION,
      P.DRAWING_REQUEST_REVISION,
    ],
  },
  {
    id: ROLES.ENGINEER_CONSULTANT,
    name: 'Engineer/Consultant',
    description: 'Review structural/design files and technical notes',
    scope: 'PROJECT',
    permissions: [
      P.PROJECT_VIEW,
      P.DASHBOARD_VIEW,
      P.DRAWING_VIEW,
      P.BOQ_VIEW,
      P.DOCUMENT_APPROVE,
      P.ESTIMATE_APPROVE,
    ],
  },
  {
    id: ROLES.FINANCE_USER,
    name: 'Finance User',
    description: 'Manage payment milestones, receipts, reconciliation',
    scope: 'PROJECT',
    permissions: [
      P.PROJECT_VIEW,
      P.DASHBOARD_VIEW,
      P.CAMERA_VIEW,
      P.BOQ_VIEW,
      P.PAYMENT_VIEW,
      P.PAYMENT_TRIGGER_REQUEST,
      P.PAYMENT_MARK_PAID,
      P.PAYMENT_MILESTONE_MANAGE,
    ],
  },
  {
    id: ROLES.CLIENT_HOMEOWNER,
    name: 'Client/Homeowner',
    description:
      'Track progress, view files, make payments, chat with AI planner',
    scope: 'PROJECT',
    permissions: [
      P.PROJECT_VIEW,
      P.DASHBOARD_VIEW,
      P.CAMERA_VIEW,
      P.BOQ_VIEW,
      P.ESTIMATE_GENERATE,
      P.DRAWING_VIEW,
      P.DRAWING_REQUEST_REVISION,
      P.PAYMENT_VIEW,
      // Product spec 4.3 row 6: "Client or project manager can approve
      // estimate." Added here (Phase 6) — previously only Org
      // Admin/PM/Engineer-Consultant held this, a known gap tracked since
      // the BOQ roadmap review.
      P.ESTIMATE_APPROVE,
    ],
  },
  {
    id: ROLES.READONLY_AUDITOR,
    name: 'Read-only Auditor',
    description: 'Read-only access across the project plus audit log',
    scope: 'PROJECT',
    permissions: [
      P.PROJECT_VIEW,
      P.DASHBOARD_VIEW,
      P.CAMERA_VIEW,
      P.BOQ_VIEW,
      P.DRAWING_VIEW,
      P.PAYMENT_VIEW,
      P.AUDIT_VIEW,
    ],
  },
];

// Client onboarding only ever happens through project creation (see
// ProjectsService.create) — role_client_homeowner is deliberately excluded
// here so the project-members API can't be used to add a second "client" on
// the side. role_org_admin is excluded because it's an organization-scoped
// role, not something assignable per-project.
export const PROJECT_ASSIGNABLE_ROLE_IDS: string[] = [
  ROLES.PROJECT_MANAGER,
  ROLES.SITE_SUPERVISOR,
  ROLES.ARCHITECT_DESIGNER,
  ROLES.ENGINEER_CONSULTANT,
  ROLES.FINANCE_USER,
  ROLES.READONLY_AUDITOR,
];
