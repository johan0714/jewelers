import type { AuthSession, AuthUserInfo, DeviceInfo, UserRole } from '../types/domain';

export class ApiClientError extends Error {
  status: number;
  code: string;
  details: unknown;

  constructor(status: number, code: string, message: string, details: unknown = null) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export interface ServerJewelryMaterial {
  id: string;
  jewelry_item_id: string;
  material_id: string;
  purity_id: string | null;
  finish_id: string;
  net_metal_weight_g: number;
}

export interface ServerJewelryStone {
  id: string;
  jewelry_item_id: string;
  stone_type_id: string;
  quantity: number;
  weight_entry_mode: 'PER_STONE' | 'GROUP_TOTAL';
  weight_ct_value: number;
  length_mm: number | null;
  width_mm: number | null;
  diameter_mm: number | null;
  depth_mm: number | null;
}

export interface ServerJewelryPhoto {
  id: string;
  jewelry_item_id: string;
  storage_key: string | null;
  thumbnail_key: string | null;
  file_hash: string;
  file_size: number;
  display_order: number;
  sync_status: 'PENDING' | 'THUMB_UPLOADED' | 'SYNCED' | 'ERROR';
  created_at: string;
}

export interface ServerJewelryItem {
  id: string;
  code: string;
  category_id: string;
  gross_weight_g: number;
  length_cm: number | null;
  width_mm: number | null;
  height_mm: number | null;
  diameter_mm: number | null;
  ring_size: number | null;
  ring_size_system: string | null;
  observations: string | null;
  status: 'AVAILABLE' | 'SOLD' | 'RESERVED' | 'ARCHIVED';
  version: number;
  created_by: string;
  device_id: string;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
  materials: ServerJewelryMaterial[];
  stones: ServerJewelryStone[];
  photos: ServerJewelryPhoto[];
}

export interface SyncPushOperationResult {
  operation_id: string;
  entity_id: string;
  entity_type: string;
  sync_status: 'ACCEPTED' | 'MERGED' | 'CONFLICT' | 'REJECTED';
  resulting_version: number | null;
  server_item: ServerJewelryItem | null;
  conflict_details: Record<string, unknown> | null;
  error_message: string | null;
  idempotent_replay: boolean;
}

export interface SyncPushResponse {
  results: SyncPushOperationResult[];
  server_time: string;
}

export interface SyncPullResponse {
  items: ServerJewelryItem[];
  catalogs: {
    categories: Array<Record<string, unknown>>;
    materials: Array<Record<string, unknown>>;
    purities: Array<Record<string, unknown>>;
    finishes: Array<Record<string, unknown>>;
    stone_types: Array<Record<string, unknown>>;
    server_time: string;
  };
  next_cursor: string;
  has_more: boolean;
}

function normalizeBaseUrl(url: string): string {
  return url.trim().replace(/\/+$/, '');
}

async function parseResponse<T>(resp: Response): Promise<T> {
  const text = await resp.text();
  let json: Record<string, unknown> | null = null;
  try {
    json = text ? (JSON.parse(text) as Record<string, unknown>) : null;
  } catch {
    json = null;
  }

  if (!resp.ok) {
    const errObj = (json?.error as Record<string, unknown> | undefined) ?? {};
    const code = typeof errObj.code === 'string' ? errObj.code : `HTTP_${resp.status}`;
    const message =
      typeof errObj.message === 'string'
        ? errObj.message
        : `Error HTTP ${resp.status} al comunicarse con el servidor.`;
    throw new ApiClientError(resp.status, code, message, errObj.details ?? null);
  }

  return json as T;
}

function authHeaders(session: AuthSession): HeadersInit {
  return {
    Authorization: `Bearer ${session.access_token}`,
    'X-Device-Id': session.device.id,
  };
}

export async function apiLogin(input: {
  apiBaseUrl: string;
  username: string;
  password: string;
  deviceId: string;
  deviceName: string;
  platform: string;
}): Promise<AuthSession> {
  const baseUrl = normalizeBaseUrl(input.apiBaseUrl);
  const resp = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      username: input.username,
      password: input.password,
      device_id: input.deviceId,
      device_name: input.deviceName,
      platform: input.platform,
      app_version: '0.2.0',
    }),
  });
  const data = await parseResponse<{
    access_token: string;
    expires_at: string;
    offline_session_expires_at: string;
    user: AuthSession['user'];
    device: AuthSession['device'];
  }>(resp);

  return {
    api_base_url: baseUrl,
    access_token: data.access_token,
    expires_at: data.expires_at,
    offline_session_expires_at: data.offline_session_expires_at,
    user: data.user,
    device: data.device,
    device_revoked: false,
  };
}

export async function apiCheckSession(session: AuthSession): Promise<void> {
  const resp = await fetch(`${session.api_base_url}/api/auth/me`, {
    method: 'GET',
    headers: authHeaders(session),
  });
  await parseResponse(resp);
}

export async function apiSyncPush(
  session: AuthSession,
  operations: Array<{
    operation_id: string;
    entity_id: string;
    entity_type: string;
    operation_type: string;
    base_version: number | null;
    payload: Record<string, unknown>;
    created_at: string;
  }>,
): Promise<SyncPushResponse> {
  const resp = await fetch(`${session.api_base_url}/api/sync/push`, {
    method: 'POST',
    headers: {
      ...authHeaders(session),
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ operations }),
  });
  return parseResponse<SyncPushResponse>(resp);
}

export async function apiSyncPull(
  session: AuthSession,
  sinceCursor: string | null,
  limit = 100,
): Promise<SyncPullResponse> {
  const params = new URLSearchParams({ limit: String(limit) });
  if (sinceCursor) params.set('since', sinceCursor);
  const resp = await fetch(`${session.api_base_url}/api/sync/pull?${params.toString()}`, {
    method: 'GET',
    headers: authHeaders(session),
  });
  return parseResponse<SyncPullResponse>(resp);
}

export async function apiUploadPhotoVariant(
  session: AuthSession,
  input: {
    photoId: string;
    jewelryItemId: string;
    variant: 'thumb' | 'full';
    fileHash: string;
    displayOrder: number;
    blob: Blob;
  },
): Promise<{ photo: ServerJewelryPhoto; idempotent_replay: boolean }> {
  const form = new FormData();
  form.append('photo_id', input.photoId);
  form.append('jewelry_item_id', input.jewelryItemId);
  form.append('variant', input.variant);
  form.append('file_hash', input.fileHash);
  form.append('display_order', String(input.displayOrder));
  form.append('file', input.blob, `${input.photoId}_${input.variant}.webp`);

  const resp = await fetch(`${session.api_base_url}/api/photos/upload`, {
    method: 'POST',
    headers: authHeaders(session),
    body: form,
  });
  return parseResponse<{ photo: ServerJewelryPhoto; idempotent_replay: boolean }>(resp);
}

export async function apiListDevices(session: AuthSession): Promise<DeviceInfo[]> {
  const resp = await fetch(`${session.api_base_url}/api/devices`, {
    method: 'GET',
    headers: authHeaders(session),
  });
  return parseResponse<DeviceInfo[]>(resp);
}

export async function apiRevokeDevice(session: AuthSession, deviceId: string): Promise<DeviceInfo> {
  const resp = await fetch(`${session.api_base_url}/api/devices/${deviceId}/revoke`, {
    method: 'POST',
    headers: authHeaders(session),
  });
  return parseResponse<DeviceInfo>(resp);
}

export async function apiAuthorizeDevice(
  session: AuthSession,
  deviceId: string,
): Promise<DeviceInfo> {
  const resp = await fetch(`${session.api_base_url}/api/devices/${deviceId}/authorize`, {
    method: 'POST',
    headers: authHeaders(session),
  });
  return parseResponse<DeviceInfo>(resp);
}

export interface ImportPreviewResponse {
  file_hash: string;
  filename: string;
  already_imported: boolean;
  existing_batch_id: string | null;
  detected_columns: string[];
  column_mapping: Record<string, string>;
  total_rows: number;
  valid_rows: number;
  duplicate_rows: number;
  error_rows: number;
  rows: Array<{
    row_number: number;
    code: string;
    category: string;
    material: string;
    gross_weight_g: number | null;
    net_metal_weight_g: number | null;
    status: 'VALID' | 'DUPLICATE' | 'ERROR';
    errors: string[];
  }>;
}

export interface ImportCommitResponse {
  batch_id: string;
  file_hash: string;
  filename: string;
  total_rows: number;
  imported_rows: number;
  skipped_rows: number;
  error_rows: number;
  idempotent_replay: boolean;
  message: string;
}

export async function apiImportPreview(
  session: AuthSession,
  file: File,
  columnMapping?: Record<string, string>,
): Promise<ImportPreviewResponse> {
  const form = new FormData();
  form.append('file', file);
  if (columnMapping) form.append('column_mapping', JSON.stringify(columnMapping));
  const resp = await fetch(`${session.api_base_url}/api/import/preview`, {
    method: 'POST',
    headers: authHeaders(session),
    body: form,
  });
  return parseResponse<ImportPreviewResponse>(resp);
}

export async function apiImportCommit(
  session: AuthSession,
  file: File,
  columnMapping?: Record<string, string>,
): Promise<ImportCommitResponse> {
  const form = new FormData();
  form.append('file', file);
  if (columnMapping) form.append('column_mapping', JSON.stringify(columnMapping));
  const resp = await fetch(`${session.api_base_url}/api/import/commit`, {
    method: 'POST',
    headers: authHeaders(session),
    body: form,
  });
  return parseResponse<ImportCommitResponse>(resp);
}

export interface ServerReportSummary {
  generated_at: string;
  total_items: number;
  total_net_metal_g: number;
  total_stones_ct: number;
  total_stones_g: number;
  by_status: Array<{ status: string; label: string; count: number; net_metal_g: number; stones_ct: number; stones_g: number }>;
  by_category: Array<{ category_id: string; category_name: string; count: number; net_metal_g: number; stones_ct: number; stones_g: number }>;
  by_material: Array<{ material_id: string; material_name: string; count: number; net_metal_g: number }>;
  by_purity: Array<{ material_name: string; purity_label: string; count: number; net_metal_g: number }>;
  by_finish: Array<{ material_name: string; finish_name: string; count: number; net_metal_g: number }>;
}

export async function apiGetReportSummary(session: AuthSession): Promise<ServerReportSummary> {
  const resp = await fetch(`${session.api_base_url}/api/reports/summary`, {
    method: 'GET',
    headers: authHeaders(session),
  });
  return parseResponse<ServerReportSummary>(resp);
}

export async function apiDownloadReportXlsx(session: AuthSession): Promise<Blob> {
  const resp = await fetch(`${session.api_base_url}/api/reports/export.xlsx`, {
    method: 'GET',
    headers: authHeaders(session),
  });
  if (!resp.ok) {
    throw new ApiClientError(resp.status, `HTTP_${resp.status}`, 'No se pudo descargar el archivo Excel.');
  }
  return resp.blob();
}

export async function apiListUsers(session: AuthSession): Promise<AuthUserInfo[]> {
  const resp = await fetch(`${session.api_base_url}/api/users`, {
    method: 'GET',
    headers: authHeaders(session),
  });
  return parseResponse<AuthUserInfo[]>(resp);
}

export async function apiCreateUser(
  session: AuthSession,
  data: { username: string; email?: string; full_name: string; password: string; role: UserRole },
): Promise<AuthUserInfo> {
  const resp = await fetch(`${session.api_base_url}/api/users`, {
    method: 'POST',
    headers: { ...authHeaders(session), 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  return parseResponse<AuthUserInfo>(resp);
}

export async function apiPatchUser(
  session: AuthSession,
  userId: string,
  patch: Partial<{ full_name: string; role: UserRole; is_active: boolean }>,
): Promise<AuthUserInfo> {
  const resp = await fetch(`${session.api_base_url}/api/users/${userId}`, {
    method: 'PATCH',
    headers: { ...authHeaders(session), 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  });
  return parseResponse<AuthUserInfo>(resp);
}

export async function apiChangeOwnPassword(
  session: AuthSession,
  currentPassword: string,
  newPassword: string,
): Promise<{ status: string; message: string }> {
  const resp = await fetch(`${session.api_base_url}/api/auth/change-password`, {
    method: 'POST',
    headers: { ...authHeaders(session), 'Content-Type': 'application/json' },
    body: JSON.stringify({ current_password: currentPassword, new_password: newPassword }),
  });
  return parseResponse<{ status: string; message: string }>(resp);
}

export async function apiAdminResetUserPassword(
  session: AuthSession,
  userId: string,
  newPassword: string,
): Promise<{ status: string; message: string }> {
  const resp = await fetch(`${session.api_base_url}/api/users/${userId}/reset-password`, {
    method: 'POST',
    headers: { ...authHeaders(session), 'Content-Type': 'application/json' },
    body: JSON.stringify({ new_password: newPassword }),
  });
  return parseResponse<{ status: string; message: string }>(resp);
}

export interface ServerAuditEntry {
  id: string;
  entity_type: string;
  entity_id: string;
  action: string;
  field_name: string | null;
  old_value: unknown;
  new_value: unknown;
  user_id: string;
  device_id: string | null;
  operation_id: string | null;
  sync_result: string;
  client_timestamp: string | null;
  server_timestamp: string;
}

export async function apiListAudit(
  session: AuthSession,
  entityType?: string,
): Promise<ServerAuditEntry[]> {
  const params = new URLSearchParams({ limit: '150' });
  if (entityType) params.set('entity_type', entityType);
  const resp = await fetch(`${session.api_base_url}/api/audit?${params.toString()}`, {
    method: 'GET',
    headers: authHeaders(session),
  });
  return parseResponse<ServerAuditEntry[]>(resp);
}

export interface BackupSuggestedDir {
  label: string;
  path: string;
  kind: 'cloud' | 'local' | 'default' | string;
}

export interface BackupDirectoryHealth {
  exists: boolean;
  writable: boolean;
  error: string | null;
  disk_free_bytes: number | null;
  disk_total_bytes: number | null;
}

export interface BackupEffectiveConfig {
  target_dir: string;
  retention_days: number;
  source: 'env' | 'ui_config' | string;
  updated_at: string | null;
  encryption_configured: boolean;
  database_dialect: 'sqlite' | 'postgresql' | string;
  directory_health: BackupDirectoryHealth;
  suggested_dirs: BackupSuggestedDir[];
}

export interface BackupManifestEntry {
  type: 'database_backup' | 'photos_backup' | string;
  dialect?: string;
  created_at: string;
  encrypted_filename: string;
  meta_filename?: string;
  plaintext_bytes: number;
  encrypted_bytes: number;
  photo_records?: number;
  objects_archived?: number;
  cipher: string;
  retention_days: number;
  duration_ms: number;
  status: string;
  file_present?: boolean;
}

export interface BackupLogEvent {
  type: string;
  created_at: string;
  status: string;
  error?: string;
  encrypted_filename?: string;
  restored_items_count?: number;
  restored_photos_count?: number;
  verified_photo_hashes?: number;
  duration_ms?: number;
}

export interface BackupHistoryPayload {
  database_backups: BackupManifestEntry[];
  photos_backups: BackupManifestEntry[];
  recent_events: BackupLogEvent[];
}

export interface BackupStatusResponse {
  config: BackupEffectiveConfig;
  history: BackupHistoryPayload;
}

export interface BackupRunResponse {
  database: BackupManifestEntry;
  photos: BackupManifestEntry;
  config: BackupEffectiveConfig;
  history: BackupHistoryPayload;
}

export interface BackupVerifyResponse {
  verification: {
    verified: boolean;
    verified_at: string;
    restored_items_count: number;
    restored_categories_count: number;
    restored_audit_count: number;
    restored_photos_count: number;
    verified_photo_hashes: number;
    duration_ms: number;
    db_backup: string;
    photos_backup: string;
  };
  history: BackupHistoryPayload;
}

export async function apiGetBackupStatus(session: AuthSession): Promise<BackupStatusResponse> {
  const resp = await fetch(`${session.api_base_url}/api/backups/status`, {
    method: 'GET',
    headers: authHeaders(session),
  });
  return parseResponse<BackupStatusResponse>(resp);
}

export async function apiUpdateBackupConfig(
  session: AuthSession,
  payload: { target_dir: string; retention_days: number },
): Promise<BackupStatusResponse> {
  const resp = await fetch(`${session.api_base_url}/api/backups/config`, {
    method: 'PUT',
    headers: { ...authHeaders(session), 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return parseResponse<BackupStatusResponse>(resp);
}

export async function apiRunBackupNow(session: AuthSession): Promise<BackupRunResponse> {
  const resp = await fetch(`${session.api_base_url}/api/backups/run`, {
    method: 'POST',
    headers: authHeaders(session),
  });
  return parseResponse<BackupRunResponse>(resp);
}

export async function apiVerifyLatestBackup(session: AuthSession): Promise<BackupVerifyResponse> {
  const resp = await fetch(`${session.api_base_url}/api/backups/verify-latest`, {
    method: 'POST',
    headers: authHeaders(session),
  });
  return parseResponse<BackupVerifyResponse>(resp);
}

export interface BackupPickFolderResponse {
  supported: boolean;
  selected_path: string | null;
  cancelled: boolean;
  reason?: string;
}

export interface BackupBrowseResponse {
  current_path: string;
  parent_path: string | null;
  folders: Array<{ name: string; path: string }>;
  quick_roots: Array<{ label: string; path: string }>;
}

export async function apiPickBackupFolder(
  session: AuthSession,
  initialDir?: string,
): Promise<BackupPickFolderResponse> {
  const resp = await fetch(`${session.api_base_url}/api/backups/pick-folder`, {
    method: 'POST',
    headers: { ...authHeaders(session), 'Content-Type': 'application/json' },
    body: JSON.stringify({ initial_dir: initialDir || null }),
  });
  return parseResponse<BackupPickFolderResponse>(resp);
}

export async function apiBrowseBackupFolders(
  session: AuthSession,
  path?: string,
): Promise<BackupBrowseResponse> {
  const params = new URLSearchParams();
  if (path) params.set('path', path);
  const qs = params.toString() ? `?${params.toString()}` : '';
  const resp = await fetch(`${session.api_base_url}/api/backups/browse${qs}`, {
    method: 'GET',
    headers: authHeaders(session),
  });
  return parseResponse<BackupBrowseResponse>(resp);
}
