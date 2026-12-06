// Cliente HTTP tipado del backend local (backend/openapi.yaml v1.1.0).
// Solo habla con este equipo: la URL base debe apuntar a localhost o 127.0.0.1.
// Las mutaciones llevan Idempotency-Key y los errores llegan como ApiError con
// el ErrorResponse del contrato ({ code, message, details }).

// ---------- Tipos del contrato ----------

export type Uuid = string
/** YYYY-MM-DD */
export type IsoDate = string
/** ISO 8601 con zona horaria (America/Santiago). */
export type IsoDateTime = string

export type ErrorCode =
  | 'VALIDATION_ERROR'
  | 'NOT_FOUND'
  | 'VERSION_CONFLICT'
  | 'IDEMPOTENCY_KEY_REUSED'
  | 'INVALID_STATE_TRANSITION'
  | 'CANDIDATE_NOT_ELIGIBLE'
  | 'SLOT_ALREADY_ASSIGNED'
  | 'CANDIDATE_COMMITMENT_CONFLICT'
  | 'IMPORT_VALIDATION_ERROR'
  | 'PROVIDER_UNAVAILABLE'
  | 'OVERLAPPING_SLOT'
  | 'SYNTHETIC_PHONE_NOT_CALLABLE'
  | 'UNKNOWN_ERROR'

/** Códigos propios del cliente, cuando no hubo respuesta del backend. */
export type ClientErrorCode = 'NETWORK_ERROR' | 'TIMEOUT' | 'INVALID_RESPONSE' | 'INVALID_BASE_URL'

export interface ErrorResponse {
  code: ErrorCode
  message: string
  details: Record<string, unknown> | unknown[] | null
}

export interface HealthResponse {
  status: 'ok' | 'degraded'
  service: string
  version: string
  checked_at: IsoDateTime
}

export interface AuthorizedRepresentative {
  full_name: string
  phone_e164: string
  relationship: string
}

export interface PatientSummary {
  id: Uuid
  full_name: string
  phone_e164: string
  birth_date: IsoDate
  identity_code: string
}

export interface PatientInput {
  full_name: string
  phone_e164: string
  birth_date: IsoDate
  identity_code: string
  authorized_representative?: AuthorizedRepresentative | null
}

export interface ReportedPreparation {
  attendance_confirmed: boolean | null
  fasting_understood: boolean | null
  medications_reported: string | null
  labs_ready: boolean | null
  key_instruction_repeated: boolean | null
  notes: string | null
}

export interface RetryPolicy {
  window_start_at: IsoDateTime
  cutoff_at: IsoDateTime
  interval_minutes: number
  max_attempts: number
  citation_timeout_minutes: number
  auto_probe_on_at_risk: boolean
}

export type TableStatus = 'draft' | 'reviewed' | 'active' | 'closed'
export type TableAllowedAction = 'add_slot' | 'edit' | 'review' | 'close' | 'contact_batch' | 'view_history'

export interface SurgicalTable {
  id: Uuid
  service_date: IsoDate
  title: string
  status: TableStatus
  reviewed_revision: number
  reviewed_at: IsoDateTime | null
  closed_at: IsoDateTime | null
  script_guidance: string
  retry_policy: RetryPolicy
  version: number
  allowed_actions: TableAllowedAction[]
  created_at: IsoDateTime
  updated_at: IsoDateTime
}

export type SlotStatus = 'scheduled' | 'confirmed' | 'at_risk' | 'reassignment_pending' | 'reassigned' | 'completed' | 'suspended'
export type AssignmentOrigin = 'original' | 'replacement' | 'reserve'
export type SlotAllowedAction =
  | 'edit'
  | 'delete'
  | 'contact'
  | 'close'
  | 'manual_outcome'
  | 'view_candidates'
  | 'probe_candidates'
  | 'approve_replacement'
  | 'view_offers'
  | 'notify_change'
  | 'revert_postponement'

export interface SlotRequirements {
  requires_bed: boolean
  bed_type: string | null
  bed_available: boolean
  required_supplies: string[]
  supplies_available: boolean
}

export interface SurgicalSlot {
  id: Uuid
  table_id: Uuid
  external_row_id: string | null
  service_date: IsoDate
  operating_room: string
  block_code: string
  start_time: string
  scheduled_start_at: IsoDateTime
  scheduled_end_at: IsoDateTime
  duration_minutes: number
  specialty: string
  procedure_name: string
  preop_instructions: string
  requirements: SlotRequirements
  status: SlotStatus
  assignment_origin: AssignmentOrigin
  active_case_id: Uuid | null
  original_case_id: Uuid | null
  backups_exhausted: boolean
  version: number
  allowed_actions: SlotAllowedAction[]
  created_at: IsoDateTime
  updated_at: IsoDateTime
}

export type CaseRole = 'original' | 'replacement' | 'reserve'
export type CaseStatus =
  | 'pending_contact'
  | 'contact_in_progress'
  | 'confirmed'
  | 'postponed'
  | 'rejected'
  | 'unconfirmed'
  | 'alert_review'
  | 'pending_reschedule'
  | 'reschedule_notified'
  | 'completed'
  | 'suspended'
  | 'cancelled'
export type CaseAllowedAction = 'contact' | 'manual_outcome' | 'notify_change' | 'revert_postponement' | 'resolve_alert' | 'view_history'

export interface SurgicalCase {
  id: Uuid
  slot_id: Uuid
  patient_id: Uuid
  patient: PatientSummary
  candidate_id: Uuid | null
  role: CaseRole
  is_active_assignment: boolean
  status: CaseStatus
  identity_verified: boolean | null
  reported_preparation: ReportedPreparation
  alternative_availability: string | null
  late_reappearance: boolean
  version: number
  allowed_actions: CaseAllowedAction[]
  created_at: IsoDateTime
  updated_at: IsoDateTime
}

export interface SurgicalSlotDetail extends SurgicalSlot {
  original_case: SurgicalCase | null
  active_case: SurgicalCase | null
  cases: SurgicalCase[]
  polled_at: IsoDateTime
}

export type CandidateStatus = 'available' | 'probing' | 'committed' | 'cited' | 'assigned' | 'unavailable' | 'expired'
export type CandidateAllowedAction = 'edit' | 'probe' | 'approve' | 'view_history'

export interface Candidate {
  id: Uuid
  external_candidate_id: string | null
  patient_id: Uuid
  patient: PatientSummary
  specialty: string
  compatible_blocks: string[]
  estimated_duration_minutes: number
  preparation_valid_until: IsoDateTime
  required_notice_margin_minutes: number
  requires_bed: boolean
  bed_type: string | null
  required_supplies: string[]
  priority: number
  list_order: number
  is_reserve: boolean
  active_commitment_slot_id: Uuid | null
  status: CandidateStatus
  version: number
  allowed_actions: CandidateAllowedAction[]
  created_at: IsoDateTime
  updated_at: IsoDateTime
}

export interface CandidateSummary {
  id: Uuid
  patient: PatientSummary
  specialty: string
  priority: number
  list_order: number
  is_reserve: boolean
  status: CandidateStatus
  version: number
}

export type ContactPurpose = 'notice' | 'confirmation' | 'notice_and_confirmation' | 'availability_probe' | 'citation' | 'change_notice'
export type ContactRequestPurpose = 'notice' | 'confirmation' | 'notice_and_confirmation'
export type ContactChannel = 'voice_outbound' | 'manual_callback' | 'human_record'
export type AttemptTechnicalStatus =
  | 'scheduled'
  | 'dispatching'
  | 'dispatch_uncertain'
  | 'initiated'
  | 'in_progress'
  | 'completed'
  | 'busy'
  | 'no_answer'
  | 'voicemail_or_no_conversation'
  | 'call_dropped'
  | 'provider_failed'
  | 'cancelled'
  | 'recorded_manually'
export type ConversationalOutcome = 'confirmed' | 'postponed' | 'rejected' | 'no_contact' | 'alert' | 'critical_risk'
export type ExtractionStatus = 'not_applicable' | 'pending' | 'valid' | 'invalid_schema' | 'stale_ignored'
export type AttemptAllowedAction = 'retry_now' | 'cancel' | 'resolve_uncertain' | 'record_manual_outcome' | 'view_transcript'

export interface ProviderRefs {
  elevenlabs_conversation_id: string | null
  twilio_call_sid: string | null
}

export interface ExtractedPayload {
  identity_verified: boolean | null
  answered_by_type: 'patient' | 'authorized_representative' | 'unauthorized_third_party' | 'unknown' | null
  reported_preparation: ReportedPreparation | null
  alternative_availability: string | null
  conditional_availability_notes: string | null
  alert_reason: string | null
  verbatim_quote: string | null
  is_ambiguous: boolean
}

export interface ContactAttempt {
  id: Uuid
  case_id: Uuid | null
  slot_id: Uuid
  patient_id: Uuid
  offer_id: Uuid | null
  candidate_id: Uuid | null
  purpose: ContactPurpose
  channel: ContactChannel
  technical_status: AttemptTechnicalStatus
  conversational_outcome: ConversationalOutcome | null
  extraction_status: ExtractionStatus
  attempt_number: number
  scheduled_for: IsoDateTime
  cutoff_at: IsoDateTime
  next_retry_at: IsoDateTime | null
  started_at: IsoDateTime | null
  ended_at: IsoDateTime | null
  destination_phone_e164: string
  provider_refs: ProviderRefs
  transcript_summary: string | null
  transcript: string | null
  extracted_payload: ExtractedPayload | null
  error_detail: string | null
  allowed_actions: AttemptAllowedAction[]
  created_at: IsoDateTime
  updated_at: IsoDateTime
}

export type OfferStage = 'probe' | 'citation'
export type OfferStatus =
  | 'probe_pending'
  | 'probe_in_progress'
  | 'probe_available'
  | 'probe_declined'
  | 'probe_no_contact'
  | 'approved_queued_backup'
  | 'citation_in_progress'
  | 'citation_confirmed'
  | 'citation_declined'
  | 'citation_expired'
  | 'closed_obsolete'
export type OfferAllowedAction = 'manual_outcome' | 'view_attempts'

export interface ReplacementOffer {
  id: Uuid
  slot_id: Uuid
  candidate_id: Uuid
  candidate: CandidateSummary
  case_id: Uuid | null
  stage: OfferStage
  status: OfferStatus
  approval_batch_id: Uuid | null
  rank_order: number | null
  is_reserve_authorized: boolean
  conditional_availability_notes: string | null
  citation_deadline_at: IsoDateTime | null
  approved_by: string | null
  approved_at: IsoDateTime | null
  closed_at: IsoDateTime | null
  closed_reason: string | null
  version: number
  allowed_actions: OfferAllowedAction[]
  created_at: IsoDateTime
  updated_at: IsoDateTime
}

export type AlertSeverity = 'critical' | 'high' | 'medium'
export type AlertCategory =
  | 'critical_risk'
  | 'clinical_question'
  | 'identity_unverified'
  | 'communication_barrier'
  | 'refusal_to_continue'
  | 'unauthorized_third_party'
  | 'ambiguous_outcome'
  | 'late_original_reappearance'
  | 'uncertain_provider_dispatch'
  | 'provider_or_extraction_failure'
  | 'cutoff_unconfirmed'
export type AlertStatus = 'open' | 'in_review' | 'resolved' | 'dismissed'
export type AlertResolutionAction =
  | 'keep_original'
  | 'mark_at_risk'
  | 'suspend_slot'
  | 'resume_contact'
  | 'manual_confirm'
  | 'reschedule_original'
  | 'acknowledge_only'
export type AlertAllowedAction = 'resolve' | 'dismiss' | 'view_evidence' | 'open_slot' | 'open_case'

export interface Alert {
  id: Uuid
  slot_id: Uuid
  case_id: Uuid | null
  offer_id: Uuid | null
  attempt_id: Uuid | null
  severity: AlertSeverity
  category: AlertCategory
  status: AlertStatus
  reason: string
  verbatim_quote: string | null
  resolution_action: AlertResolutionAction | null
  resolution_notes: string | null
  resolved_at: IsoDateTime | null
  version: number
  allowed_actions: AlertAllowedAction[]
  created_at: IsoDateTime
  updated_at: IsoDateTime
}

export type SlotDecisionType = 'keep_original' | 'mark_slot_at_risk' | 'suspend_slot' | 'revert_postponement'
export type DecisionType =
  | 'review_table'
  | 'keep_original'
  | 'mark_slot_at_risk'
  | 'suspend_slot'
  | 'approve_replacement'
  | 'authorize_reserve'
  | 'revert_postponement'
  | 'record_manual_outcome'
  | 'resolve_alert'
  | 'resolve_uncertain_attempt'
  | 'close_slot'
  | 'close_table'

export interface Decision {
  id: Uuid
  table_id: Uuid
  slot_id: Uuid | null
  case_id: Uuid | null
  offer_id: Uuid | null
  alert_id: Uuid | null
  decision_type: DecisionType
  actor: string
  reason: string
  payload: Record<string, unknown>
  idempotency_key: Uuid
  created_at: IsoDateTime
}

export type ActorType = 'human' | 'system' | 'voice_agent' | 'provider'

export interface ApiEvent {
  id: Uuid
  table_id: Uuid | null
  slot_id: Uuid | null
  case_id: Uuid | null
  patient_id: Uuid | null
  candidate_id: Uuid | null
  attempt_id: Uuid | null
  offer_id: Uuid | null
  alert_id: Uuid | null
  decision_id: Uuid | null
  event_type: string
  actor_type: ActorType
  summary: string
  metadata: Record<string, unknown>
  occurred_at: IsoDateTime
}

export type DiscardReason =
  | 'specialty_mismatch'
  | 'block_incompatible'
  | 'duration_exceeds_slot'
  | 'preparation_expired'
  | 'insufficient_notice_margin'
  | 'bed_unavailable'
  | 'supplies_unavailable'
  | 'active_commitment_conflict'
  | 'candidate_unavailable'

export interface CandidateEligibilityItem {
  candidate_id: Uuid
  patient: PatientSummary
  specialty: string
  compatible_blocks: string[]
  estimated_duration_minutes: number
  preparation_valid_until: IsoDateTime
  required_notice_margin_minutes: number
  requires_bed: boolean
  bed_type: string | null
  required_supplies: string[]
  priority: number
  list_order: number
  is_reserve: boolean
  status: CandidateStatus
  active_commitment_slot_id: Uuid | null
  version: number
  discard_reasons: DiscardReason[]
}

export interface SlotCandidatesResponse {
  slot_id: Uuid
  slot_version: number
  polled_at: IsoDateTime
  updated_at: IsoDateTime
  eligible: CandidateEligibilityItem[]
  reserves: CandidateEligibilityItem[]
  discarded: CandidateEligibilityItem[]
}

export interface SlotOffersApproval {
  approval_batch_id: Uuid
  approved_at: IsoDateTime
  approved_by: string
  primary_offer_id: Uuid
  backup_offer_ids: Uuid[]
  citation_deadline_at: IsoDateTime | null
}

export interface SlotOffersResponse {
  slot_id: Uuid
  slot_version: number
  polled_at: IsoDateTime
  updated_at: IsoDateTime
  approval: SlotOffersApproval | null
  offers: ReplacementOffer[]
}

export type ImportTemplate = 'surgical_table' | 'prepared_candidates'
export type ImportIssueCode =
  | 'required'
  | 'invalid_format'
  | 'invalid_phone'
  | 'invalid_date'
  | 'invalid_time'
  | 'invalid_boolean'
  | 'invalid_number'
  | 'invalid_enum'
  | 'invalid_list'
  | 'duplicate_external_id'
  | 'overlapping_slot'
  | 'unknown_column'
  | 'missing_column'

export interface ImportRowIssue {
  field: string | null
  code: ImportIssueCode
  message: string
}

export interface ImportPreviewRow {
  row_number: number
  status: 'valid' | 'error'
  values: Record<string, unknown>
  issues: ImportRowIssue[]
}

interface ImportPreviewBase {
  preview_id: Uuid
  template: ImportTemplate
  file_name: string
  file_sha256: string
  received_at: IsoDateTime
  expires_at: IsoDateTime
  total_rows: number
  valid_rows: number
  error_rows: number
  rows: ImportPreviewRow[]
}

export interface ImportTablePreviewResponse extends ImportPreviewBase {
  service_dates: IsoDate[]
}

export type ImportCandidatesPreviewResponse = ImportPreviewBase

export interface ImportTableCommitRequest {
  preview_id: Uuid
  table_id?: Uuid | null
  mode: 'daily' | 'weekly'
  expected_version?: number | null
  expected_versions_by_date?: Record<IsoDate, number>
}

export interface ImportTableCommitResponse {
  table: SurgicalTable
  tables: SurgicalTable[]
  imported_rows: number
  skipped_duplicate_rows: number
  committed_at: IsoDateTime
}

export interface ImportCandidatesCommitRequest {
  preview_id: Uuid
}

export interface ImportCandidatesCommitResponse {
  imported_candidates: number
  skipped_duplicate_candidates: number
  candidates: Candidate[]
  committed_at: IsoDateTime
}

interface Paginado<T> {
  items: T[]
  total: number
  limit: number
  offset: number
  polled_at: IsoDateTime
}

export type TableListResponse = Paginado<SurgicalTable>
export type CandidateListResponse = Paginado<Candidate>
export type DecisionListResponse = Paginado<Decision>
export type EventsListResponse = Paginado<ApiEvent>
export interface AttemptListResponse extends Paginado<ContactAttempt> {
  updated_at: IsoDateTime
}
export interface AlertInboxSummary {
  open: number
  in_review: number
  resolved: number
  dismissed: number
  critical: number
}
export interface AlertsListResponse extends Paginado<Alert> {
  updated_at: IsoDateTime
  summary: AlertInboxSummary
}

export interface ContactDispatchResponse {
  attempt: ContactAttempt
  accepted_at: IsoDateTime
  poll_after_seconds: number
}

export interface ContactBatchResponse {
  batch_id: Uuid
  attempts: ContactAttempt[]
  accepted_at: IsoDateTime
  poll_after_seconds: number
}

export type NotifyChangeResponse = ContactDispatchResponse

export interface ManualOutcomeResponse {
  case: SurgicalCase
  attempt: ContactAttempt
  alert: Alert | null
}

export interface ProbeResponse {
  batch_id: Uuid
  offers: ReplacementOffer[]
  accepted_at: IsoDateTime
  poll_after_seconds: number
}

export interface ApproveReplacementResponse {
  approval_batch_id: Uuid
  slot: SurgicalSlot
  offers: ReplacementOffer[]
  citation_deadline_at: IsoDateTime | null
  accepted_at: IsoDateTime
  poll_after_seconds: number
}

export interface OfferManualOutcomeResponse {
  offer: ReplacementOffer
  slot: SurgicalSlot
  case: SurgicalCase | null
}

export interface DashboardSummary {
  total_slots: number
  confirmed: number
  at_risk: number
  unconfirmed: number
  reassigned: number
  completed: number
  suspended: number
  open_alerts: number
  pending_attempts: number
}

export interface DashboardSlotItem {
  id: Uuid
  table_id: Uuid
  service_date: IsoDate
  start_time: string
  scheduled_start_at: IsoDateTime
  scheduled_end_at: IsoDateTime
  operating_room: string
  block_code: string
  specialty: string
  procedure_name: string
  status: SlotStatus
  assignment_origin: AssignmentOrigin
  patient_full_name: string
  patient_phone_e164: string
  case_id: Uuid | null
  case_status: CaseStatus | null
  alert_count: number
  next_attempt_at: IsoDateTime | null
  version: number
  updated_at: IsoDateTime
  allowed_actions: SlotAllowedAction[]
}

export interface DashboardAlertItem {
  id: Uuid
  severity: AlertSeverity
  category: AlertCategory
  status: AlertStatus
  slot_id: Uuid
  case_id: Uuid | null
  offer_id: Uuid | null
  attempt_id: Uuid | null
  reason: string
  created_at: IsoDateTime
}

export interface DashboardDailyResponse {
  date: IsoDate
  version: number
  polled_at: IsoDateTime
  updated_at: IsoDateTime
  summary: DashboardSummary
  tables: SurgicalTable[]
  slots: DashboardSlotItem[]
  alerts: DashboardAlertItem[]
}

export interface DashboardWeeklyResponse {
  start_date: IsoDate
  end_date: IsoDate
  version: number
  polled_at: IsoDateTime
  updated_at: IsoDateTime
  summary: DashboardSummary
  days: { date: IsoDate; summary: DashboardSummary }[]
  tables: SurgicalTable[]
  alerts: DashboardAlertItem[]
}

// ---------- Cuerpos de solicitud ----------

export interface CreateTableRequest {
  title: string
  service_date: IsoDate
  mode: 'daily' | 'weekly'
  script_guidance: string
  retry_policy: RetryPolicy
}

export interface UpdateTableRequest {
  expected_version: number
  title?: string
  script_guidance?: string
  retry_policy?: RetryPolicy
}

export interface TableReviewRequest {
  expected_version: number
  notes?: string | null
}

export interface TableCloseRequest {
  expected_version: number
  reason?: string | null
}

export interface CreateSlotRequest {
  external_row_id?: string | null
  service_date?: IsoDate
  operating_room: string
  block_code: string
  start_time: string
  duration_minutes: number
  specialty: string
  procedure_name: string
  preop_instructions: string
  patient: PatientInput
  requirements: SlotRequirements
}

export interface UpdateSlotRequest extends Partial<CreateSlotRequest> {
  expected_version: number
}

export interface SlotCloseRequest {
  expected_version: number
  outcome: 'completed' | 'suspended'
  reason?: string | null
}

/** DELETE no lleva cuerpo: expected_version viaja como query param. */
export interface DeleteSlotRequest {
  expected_version: number
}

export interface CreateCandidateRequest {
  external_candidate_id?: string | null
  patient: PatientInput
  specialty: string
  compatible_blocks: string[]
  estimated_duration_minutes: number
  preparation_valid_until: IsoDateTime
  required_notice_margin_minutes: number
  requires_bed: boolean
  bed_type: string | null
  required_supplies: string[]
  priority: number
  is_reserve: boolean
}

export interface UpdateCandidateRequest {
  expected_version: number
  external_candidate_id?: string | null
  specialty?: string
  compatible_blocks?: string[]
  estimated_duration_minutes?: number
  preparation_valid_until?: IsoDateTime
  required_notice_margin_minutes?: number
  requires_bed?: boolean
  bed_type?: string | null
  required_supplies?: string[]
  priority?: number
  is_reserve?: boolean
}

export interface ContactSlotRequest {
  expected_version: number
  purpose: ContactRequestPurpose
  notes?: string | null
}

export interface ContactBatchRequest {
  expected_version: number
  purpose: ContactRequestPurpose
  slot_ids?: Uuid[] | null
  notes?: string | null
}

export interface RetryNowRequest {
  reason?: string | null
}

export interface CancelAttemptRequest {
  reason: string
}

export interface ResolveUncertainAttemptRequest {
  resolution: 'delivered' | 'not_delivered'
  notes?: string | null
}

export interface ManualOutcomeRequest {
  case_id: Uuid
  expected_version: number
  purpose: ContactPurpose
  conversational_outcome: ConversationalOutcome
  identity_verified: boolean | null
  reported_preparation: ReportedPreparation | null
  alternative_availability: string | null
  conditional_availability_notes: string | null
  notes: string | null
  verbatim_quote: string | null
}

export interface NotifyChangeRequest {
  expected_version: number
  reason: string
}

export interface ProbeRequest {
  expected_version: number
  candidate_ids?: Uuid[] | null
  notes?: string | null
}

export interface ApproveReplacementRequest {
  expected_version: number
  primary_candidate_id: Uuid
  backup_candidate_ids: Uuid[]
  allow_reserve: boolean
  reason: string
}

export interface AlertResolveRequest {
  expected_version: number
  resolution_action: AlertResolutionAction
  resolution_notes: string
}

export interface DecisionCreateRequest {
  expected_version: number
  decision_type: SlotDecisionType
  reason: string
  payload?: { notes?: string | null } | null
}

export interface OfferManualOutcomeRequest {
  expected_version: number
  outcome: 'probe_available' | 'probe_declined' | 'probe_no_contact' | 'citation_confirmed' | 'citation_declined'
  notes: string | null
  conditional_availability_notes: string | null
}

// ---------- Parámetros de listados ----------

export interface Paginacion {
  limit?: number
  offset?: number
}

export interface ListTablesParams extends Paginacion {
  mode?: 'daily' | 'weekly'
  date?: IsoDate
  start_date?: IsoDate
  status?: TableStatus
}

export interface ListCandidatesParams extends Paginacion {
  specialty?: string
  status?: CandidateStatus
  is_reserve?: boolean
}

export interface ListAttemptsParams extends Paginacion {
  table_id?: Uuid
  slot_id?: Uuid
  case_id?: Uuid
  offer_id?: Uuid
  technical_status?: AttemptTechnicalStatus
  purpose?: ContactPurpose
}

export interface ListAlertsParams extends Paginacion {
  status?: AlertStatus
  severity?: AlertSeverity
  table_id?: Uuid
  slot_id?: Uuid
}

export interface ListDecisionsParams extends Paginacion {
  table_id?: Uuid
  slot_id?: Uuid
  case_id?: Uuid
  decision_type?: DecisionType
}

export interface ListEventsParams extends Paginacion {
  table_id?: Uuid
  slot_id?: Uuid
  patient_id?: Uuid
  case_id?: Uuid
  event_type?: string
}

// ---------- URL base: solo local ----------

export const API_URL_PREDETERMINADA = 'http://127.0.0.1:8000'
const HOSTS_LOCALES = new Set(['localhost', '127.0.0.1'])

export type ResolucionBaseUrl = { ok: true; url: string; host: string } | { ok: false; url: string; motivo: string }

/** Lee VITE_API_URL y acepta solo http(s) hacia localhost o 127.0.0.1 (regla «Solo local»). */
export function resolverBaseUrl(valor: unknown = import.meta.env.VITE_API_URL): ResolucionBaseUrl {
  const crudo = typeof valor === 'string' && valor.trim() ? valor.trim() : API_URL_PREDETERMINADA
  let u: URL
  try {
    u = new URL(crudo)
  } catch {
    return { ok: false, url: crudo, motivo: `VITE_API_URL no es una URL válida (${crudo}).` }
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return { ok: false, url: crudo, motivo: 'VITE_API_URL debe usar http o https.' }
  if (!HOSTS_LOCALES.has(u.hostname)) return { ok: false, url: crudo, motivo: `VITE_API_URL apunta a ${u.hostname}; solo se permite localhost o 127.0.0.1.` }
  if (u.username || u.password) return { ok: false, url: crudo, motivo: 'VITE_API_URL no puede llevar credenciales.' }
  const ruta = u.pathname.replace(/\/+$/, '')
  return { ok: true, url: `${u.origin}${ruta}`, host: u.host }
}

// ---------- Errores ----------

export class ApiError extends Error {
  readonly status: number
  readonly code: ErrorCode | ClientErrorCode
  readonly details: ErrorResponse['details']

  constructor(status: number, code: ErrorCode | ClientErrorCode, message: string, details: ErrorResponse['details'] = null) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
    this.details = details
  }

  /** 409 VERSION_CONFLICT: otro cambio llegó antes; hay que refrescar. */
  get esConflictoVersion(): boolean {
    return this.status === 409 && this.code === 'VERSION_CONFLICT'
  }

  /** 422 SYNTHETIC_PHONE_NOT_CALLABLE: número del rango sintético hacia un proveedor real. */
  get esTelefonoSintetico(): boolean {
    return this.code === 'SYNTHETIC_PHONE_NOT_CALLABLE'
  }

  /** No hubo respuesta: backend apagado, CORS o tiempo agotado. */
  get sinConexion(): boolean {
    return this.code === 'NETWORK_ERROR' || this.code === 'TIMEOUT'
  }

  detalle<T = unknown>(clave: string): T | undefined {
    const d = this.details
    if (d && typeof d === 'object' && !Array.isArray(d)) return (d as Record<string, unknown>)[clave] as T | undefined
    return undefined
  }
}

const CODIGOS: ReadonlySet<string> = new Set<ErrorCode>([
  'VALIDATION_ERROR',
  'NOT_FOUND',
  'VERSION_CONFLICT',
  'IDEMPOTENCY_KEY_REUSED',
  'INVALID_STATE_TRANSITION',
  'CANDIDATE_NOT_ELIGIBLE',
  'SLOT_ALREADY_ASSIGNED',
  'CANDIDATE_COMMITMENT_CONFLICT',
  'IMPORT_VALIDATION_ERROR',
  'PROVIDER_UNAVAILABLE',
  'OVERLAPPING_SLOT',
  'SYNTHETIC_PHONE_NOT_CALLABLE',
  'UNKNOWN_ERROR',
])

function esErrorResponse(x: unknown): x is ErrorResponse {
  if (!x || typeof x !== 'object') return false
  const o = x as Record<string, unknown>
  return typeof o.code === 'string' && typeof o.message === 'string'
}

const horaDeIso = (iso: unknown) => (typeof iso === 'string' && iso.length >= 16 ? iso.slice(11, 16) : '')

/** Mensaje claro en español para mostrar a coordinación. */
export function mensajeError(e: unknown): string {
  if (!(e instanceof ApiError)) return e instanceof Error && e.message ? e.message : 'Ocurrió un error inesperado.'
  switch (e.code) {
    case 'NETWORK_ERROR':
      return 'No hay conexión con el backend local. Revisa que esté corriendo en 127.0.0.1:8000.'
    case 'TIMEOUT':
      return 'El backend local tardó demasiado en responder. Intenta de nuevo.'
    case 'INVALID_RESPONSE':
      return 'El backend respondió con un formato inesperado.'
    case 'INVALID_BASE_URL':
      return e.message
    case 'VERSION_CONFLICT': {
      const esperada = e.detalle<number>('expected_version')
      const actual = e.detalle<number>('current_version')
      const v = esperada != null && actual != null ? ` (versión ${esperada} → ${actual})` : ''
      return `Otro cambio llegó antes que el tuyo${v}. El tablero se actualizó: revisa y vuelve a intentarlo.`
    }
    case 'SYNTHETIC_PHONE_NOT_CALLABLE': {
      const tel = e.detalle<string>('phone_e164')
      return `${tel ? `El ${tel} es` : 'El número es'} un teléfono de prueba (+56 9 0000 0xxx) y el backend no lo envía al proveedor real. Para una llamada telefónica real usa un móvil chileno real.`
    }
    case 'IDEMPOTENCY_KEY_REUSED':
      return 'Esta operación ya se envió con otro contenido. Actualiza el tablero y vuelve a intentarlo.'
    case 'INVALID_STATE_TRANSITION':
      return `El backend no permite esta acción en el estado actual. ${e.message}`.trim()
    case 'CANDIDATE_NOT_ELIGIBLE':
      return 'El candidato ya no es elegible para este cupo.'
    case 'SLOT_ALREADY_ASSIGNED':
      return 'El cupo ya tiene una asignación activa. No se duplicó.'
    case 'CANDIDATE_COMMITMENT_CONFLICT':
      return 'El candidato ya mantiene un compromiso activo en otro cupo.'
    case 'IMPORT_VALIDATION_ERROR':
      return 'La importación tiene filas con error y no se confirmó. Corrígelas y vuelve a importar.'
    case 'PROVIDER_UNAVAILABLE':
      return 'El proveedor de telefonía no está disponible. Intenta de nuevo en unos minutos.'
    case 'OVERLAPPING_SLOT': {
      const sala = e.detalle<string>('operating_room')
      const ventana = e.detalle<{ start_at?: string; end_at?: string }>('existing_window')
      const rango = ventana ? ` (${horaDeIso(ventana.start_at)} a ${horaDeIso(ventana.end_at)})` : ''
      return `El horario se cruza con otro cupo${sala ? ` de ${sala}` : ''}${rango}.`
    }
    case 'NOT_FOUND':
      return 'El registro ya no existe en el backend. El tablero se actualizó.'
    case 'VALIDATION_ERROR': {
      const campos = Array.isArray(e.details)
        ? e.details
            .map((d) => (d && typeof d === 'object' ? (d as Record<string, unknown>).field : null))
            .filter((x): x is string => typeof x === 'string')
        : []
      return campos.length ? `${e.message} Revisa: ${campos.join(', ')}.` : e.message || 'Los datos enviados no son válidos.'
    }
    default:
      return e.message || 'Ocurrió un error en el backend local.'
  }
}

// ---------- Transporte ----------

/** UUID v4 para Idempotency-Key; 127.0.0.1 es contexto seguro, pero se deja un respaldo. */
export function nuevoUuid(): string {
  const c = globalThis.crypto
  if (c?.randomUUID) return c.randomUUID()
  const b = new Uint8Array(16)
  if (c?.getRandomValues) c.getRandomValues(b)
  else for (let i = 0; i < 16; i++) b[i] = Math.floor(Math.random() * 256)
  b[6] = (b[6] & 0x0f) | 0x40
  b[8] = (b[8] & 0x3f) | 0x80
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`
}

type Metodo = 'GET' | 'POST' | 'PATCH' | 'DELETE'
type Query = Record<string, string | number | boolean | null | undefined>

export interface FetchOpts {
  method?: Metodo
  query?: object
  body?: unknown
  /** Tiempo máximo en ms (predeterminado 8000). */
  timeoutMs?: number
  /** Clave explícita; si no se indica, las mutaciones generan una nueva. */
  idempotencyKey?: string
  signal?: AbortSignal
}

const TIMEOUT_PREDETERMINADO = 8000

function armarQuery(q?: object): string {
  if (!q) return ''
  const p = new URLSearchParams()
  for (const [k, v] of Object.entries(q as Query)) if (v !== undefined && v !== null && v !== '') p.set(k, String(v))
  const s = p.toString()
  return s ? `?${s}` : ''
}

/**
 * Llama al backend local. Lanza ApiError con el ErrorResponse del contrato,
 * o con NETWORK_ERROR / TIMEOUT si no hubo respuesta.
 */
export async function apiFetch<T>(baseUrl: string, path: string, opts: FetchOpts = {}): Promise<T> {
  const method = opts.method ?? 'GET'
  const headers: Record<string, string> = { Accept: 'application/json' }
  let body: BodyInit | undefined
  if (opts.body instanceof FormData) body = opts.body
  else if (opts.body !== undefined) {
    headers['Content-Type'] = 'application/json'
    body = JSON.stringify(opts.body)
  }
  if (method !== 'GET') headers['Idempotency-Key'] = opts.idempotencyKey ?? nuevoUuid()

  const ctrl = new AbortController()
  let vencido = false
  const timer = setTimeout(() => {
    vencido = true
    ctrl.abort()
  }, opts.timeoutMs ?? TIMEOUT_PREDETERMINADO)
  const alAbortar = () => ctrl.abort()
  opts.signal?.addEventListener('abort', alAbortar, { once: true })

  let res: Response
  try {
    res = await fetch(`${baseUrl}${path}${armarQuery(opts.query)}`, { method, headers, body, signal: ctrl.signal, credentials: 'omit' })
  } catch {
    throw vencido
      ? new ApiError(0, 'TIMEOUT', 'Tiempo de espera agotado.')
      : new ApiError(0, 'NETWORK_ERROR', 'Sin conexión con el backend local.')
  } finally {
    clearTimeout(timer)
    opts.signal?.removeEventListener('abort', alAbortar)
  }

  if (res.status === 204) return undefined as T
  const texto = await res.text().catch(() => '')
  let datos: unknown = undefined
  if (texto) {
    try {
      datos = JSON.parse(texto)
    } catch {
      if (res.ok) throw new ApiError(res.status, 'INVALID_RESPONSE', 'La respuesta del backend no es JSON.')
    }
  }
  if (!res.ok) {
    if (esErrorResponse(datos)) {
      const code = CODIGOS.has(datos.code) ? datos.code : 'UNKNOWN_ERROR'
      throw new ApiError(res.status, code, datos.message, datos.details ?? null)
    }
    throw new ApiError(res.status, res.status === 404 ? 'NOT_FOUND' : 'UNKNOWN_ERROR', `El backend respondió ${res.status}.`)
  }
  return datos as T
}

// ---------- Cliente ----------

const enc = encodeURIComponent

/** Arma el FormData multipart que esperan las vistas previas de importación. */
function comoFormData(archivo: File | Blob | FormData, nombre = 'archivo.csv'): FormData {
  if (archivo instanceof FormData) return archivo
  const fd = new FormData()
  if (archivo instanceof File) fd.append('file', archivo)
  else fd.append('file', archivo, nombre)
  return fd
}

export interface DemoVoiceSpeedResponse {
  speed: number
  min: number
  max: number
  available: boolean
  detail?: string | null
}

/**
 * POST /slots/{id}/contact despacha la llamada al proveedor dentro de la misma
 * solicitud (Twilio + ElevenLabs): puede tardar bastante más que una consulta.
 */
export const TIMEOUT_DESPACHO_MS = 30000

export function crearApiClient(baseUrl: string) {
  const get = <T>(path: string, query?: object, timeoutMs?: number) => apiFetch<T>(baseUrl, path, { query, timeoutMs })
  const post = <T>(path: string, body: unknown, idempotencyKey?: string, timeoutMs?: number) => apiFetch<T>(baseUrl, path, { method: 'POST', body, idempotencyKey, timeoutMs })
  const patch = <T>(path: string, body: unknown, idempotencyKey?: string) => apiFetch<T>(baseUrl, path, { method: 'PATCH', body, idempotencyKey })

  return {
    baseUrl,

    // health
    getHealth: (timeoutMs = 1500) => get<HealthResponse>('/api/v1/health', undefined, timeoutMs),

    // dashboards
    getDailyDashboard: (date: IsoDate) => get<DashboardDailyResponse>('/api/v1/dashboard/daily', { date }),
    getWeeklyDashboard: (startDate: IsoDate) => get<DashboardWeeklyResponse>('/api/v1/dashboard/weekly', { start_date: startDate }),

    // tables
    listTables: (params: ListTablesParams = {}) => get<TableListResponse>('/api/v1/tables', params),
    createTable: (body: CreateTableRequest, key?: string) => post<SurgicalTable>('/api/v1/tables', body, key),
    getTable: (id: Uuid) => get<SurgicalTable>(`/api/v1/tables/${enc(id)}`),
    updateTable: (id: Uuid, body: UpdateTableRequest, key?: string) => patch<SurgicalTable>(`/api/v1/tables/${enc(id)}`, body, key),
    reviewTable: (id: Uuid, body: TableReviewRequest, key?: string) => post<SurgicalTable>(`/api/v1/tables/${enc(id)}/review`, body, key),
    closeTable: (id: Uuid, body: TableCloseRequest, key?: string) => post<SurgicalTable>(`/api/v1/tables/${enc(id)}/close`, body, key),

    // slots
    getSlot: (slotId: Uuid) => get<SurgicalSlotDetail>(`/api/v1/slots/${enc(slotId)}`),
    createSlot: (tableId: Uuid, body: CreateSlotRequest, key?: string) => post<SurgicalSlot>(`/api/v1/tables/${enc(tableId)}/slots`, body, key),
    updateSlot: (slotId: Uuid, body: UpdateSlotRequest, key?: string) => patch<SurgicalSlot>(`/api/v1/slots/${enc(slotId)}`, body, key),
    deleteSlot: (slotId: Uuid, body: DeleteSlotRequest, key?: string) =>
      apiFetch<void>(baseUrl, `/api/v1/slots/${enc(slotId)}`, { method: 'DELETE', query: { expected_version: body.expected_version }, idempotencyKey: key }),
    closeSlot: (slotId: Uuid, body: SlotCloseRequest, key?: string) => post<SurgicalSlot>(`/api/v1/slots/${enc(slotId)}/close`, body, key),

    // candidates
    listCandidates: (params: ListCandidatesParams = {}) => get<CandidateListResponse>('/api/v1/candidates', params),
    getCandidate: (id: Uuid) => get<Candidate>(`/api/v1/candidates/${enc(id)}`),
    createCandidate: (body: CreateCandidateRequest, key?: string) => post<Candidate>('/api/v1/candidates', body, key),
    updateCandidate: (id: Uuid, body: UpdateCandidateRequest, key?: string) => patch<Candidate>(`/api/v1/candidates/${enc(id)}`, body, key),

    // attempts y casos
    contactSlot: (slotId: Uuid, body: ContactSlotRequest, key?: string) =>
      post<ContactDispatchResponse>(`/api/v1/slots/${enc(slotId)}/contact`, body, key, TIMEOUT_DESPACHO_MS),
    contactTableBatch: (tableId: Uuid, body: ContactBatchRequest, key?: string) =>
      post<ContactBatchResponse>(`/api/v1/tables/${enc(tableId)}/contact-batch`, body, key, TIMEOUT_DESPACHO_MS),
    listAttempts: (params: ListAttemptsParams = {}) => get<AttemptListResponse>('/api/v1/attempts', params),
    getAttempt: (id: Uuid) => get<ContactAttempt>(`/api/v1/attempts/${enc(id)}`),
    retryAttemptNow: (id: Uuid, body: RetryNowRequest = {}, key?: string) => post<ContactDispatchResponse>(`/api/v1/attempts/${enc(id)}/retry-now`, body, key),
    cancelAttempt: (id: Uuid, body: CancelAttemptRequest, key?: string) => post<ContactAttempt>(`/api/v1/attempts/${enc(id)}/cancel`, body, key),
    resolveUncertainAttempt: (id: Uuid, body: ResolveUncertainAttemptRequest, key?: string) =>
      post<ContactAttempt>(`/api/v1/attempts/${enc(id)}/resolve-uncertain`, body, key),
    recordManualOutcome: (slotId: Uuid, body: ManualOutcomeRequest, key?: string) =>
      post<ManualOutcomeResponse>(`/api/v1/slots/${enc(slotId)}/manual-outcome`, body, key),
    notifyCaseChange: (caseId: Uuid, body: NotifyChangeRequest, key?: string) =>
      post<NotifyChangeResponse>(`/api/v1/cases/${enc(caseId)}/notify-change`, body, key),
    getCase: (caseId: Uuid) => get<SurgicalCase>(`/api/v1/cases/${enc(caseId)}`),

    // alerts y decisiones
    listAlerts: (params: ListAlertsParams = {}) => get<AlertsListResponse>('/api/v1/alerts', params),
    getAlert: (id: Uuid) => get<Alert>(`/api/v1/alerts/${enc(id)}`),
    resolveAlert: (id: Uuid, body: AlertResolveRequest, key?: string) => post<Alert>(`/api/v1/alerts/${enc(id)}/resolve`, body, key),
    createDecision: (slotId: Uuid, body: DecisionCreateRequest, key?: string) => post<Decision>(`/api/v1/slots/${enc(slotId)}/decisions`, body, key),
    listDecisions: (params: ListDecisionsParams = {}) => get<DecisionListResponse>('/api/v1/decisions', params),

    // elegibilidad, sondeo, aprobación y citación
    listSlotCandidates: (slotId: Uuid) => get<SlotCandidatesResponse>(`/api/v1/slots/${enc(slotId)}/candidates`),
    startSlotProbes: (slotId: Uuid, body: ProbeRequest, key?: string) => post<ProbeResponse>(`/api/v1/slots/${enc(slotId)}/probes`, body, key),
    listSlotOffers: (slotId: Uuid) => get<SlotOffersResponse>(`/api/v1/slots/${enc(slotId)}/offers`),
    approveReplacement: (slotId: Uuid, body: ApproveReplacementRequest, key?: string) =>
      post<ApproveReplacementResponse>(`/api/v1/slots/${enc(slotId)}/approve-replacement`, body, key),
    recordOfferManualOutcome: (offerId: Uuid, body: OfferManualOutcomeRequest, key?: string) =>
      post<OfferManualOutcomeResponse>(`/api/v1/offers/${enc(offerId)}/manual-outcome`, body, key),

    // historial
    listEvents: (params: ListEventsParams = {}) => get<EventsListResponse>('/api/v1/events', params),

    // reinicio completo y ajuste de voz de la demo local (fuera de /api/v1)
    resetDemo: (key?: string) => post<{ status: string; tables_cleared: number; reset_at: IsoDateTime }>('/demo/reset', {}, key),
    getDemoVoiceSpeed: () => get<DemoVoiceSpeedResponse>('/demo/voice-speed'),
    setDemoVoiceSpeed: (speed: number) => patch<DemoVoiceSpeedResponse>('/demo/voice-speed', { speed }),

    // importación en dos fases
    previewTableImport: (archivo: File | Blob | FormData, key?: string) =>
      apiFetch<ImportTablePreviewResponse>(baseUrl, '/api/v1/imports/tables/preview', { method: 'POST', body: comoFormData(archivo, 'tabla_quirurgica.csv'), idempotencyKey: key, timeoutMs: 20000 }),
    commitTableImport: (body: ImportTableCommitRequest, key?: string) =>
      apiFetch<ImportTableCommitResponse>(baseUrl, '/api/v1/imports/tables/commit', { method: 'POST', body, idempotencyKey: key, timeoutMs: 20000 }),
    previewCandidatesImport: (archivo: File | Blob | FormData, key?: string) =>
      apiFetch<ImportCandidatesPreviewResponse>(baseUrl, '/api/v1/imports/candidates/preview', {
        method: 'POST',
        body: comoFormData(archivo, 'pacientes_preparados.csv'),
        idempotencyKey: key,
        timeoutMs: 20000,
      }),
    commitCandidatesImport: (body: ImportCandidatesCommitRequest, key?: string) =>
      apiFetch<ImportCandidatesCommitResponse>(baseUrl, '/api/v1/imports/candidates/commit', { method: 'POST', body, idempotencyKey: key, timeoutMs: 20000 }),
  }
}

export type ApiClient = ReturnType<typeof crearApiClient>
