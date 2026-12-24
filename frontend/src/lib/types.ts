// THE API CONTRACT. Backend Pydantic schemas must serialise to exactly these shapes.
// snake_case, UUID strings, ISO-8601 UTC datetimes, money as JSON numbers (USD).
export type Role = "client" | "freelancer" | "admin";
export type UserStatus = "active" | "suspended";
export type ProjectStatus = "draft" | "open" | "in_progress" | "completed" | "cancelled" | "removed";
export type ProposalStatus = "submitted" | "negotiating" | "accepted" | "rejected" | "withdrawn";
export type NegotiationStatus = "active" | "agreed" | "rejected" | "expired" | "cancelled";
export type OfferStatus = "pending" | "superseded" | "accepted" | "rejected";
export type ContractStatus = "active" | "submitted" | "completed" | "cancelled";
export type MilestoneStatus = "pending" | "submitted" | "approved";
export type ReportStatus = "open" | "resolved" | "dismissed";
export type Category = "web_development" | "mobile_apps" | "ui_ux_design" | "data_ai" | "devops_cloud" | "writing_marketing";
export type NotificationType =
  | "new_proposal" | "proposal_accepted" | "proposal_rejected" | "negotiation_started" | "negotiation_message"
  | "counteroffer" | "final_offer" | "offer_rejected" | "contract_created" | "contract_update" | "deadline_approaching";

export interface Page<T> { items: T[]; total: number; page: number; page_size: number }
/** Every non-2xx body. `fields` only on 422 validation errors. */
export interface ApiError { error: { code: string; message: string; fields?: Record<string, string> } }

export interface Skill { id: string; name: string; slug: string }
export interface UserMini { id: string; display_name: string; avatar_url: string | null }
/** role is null until onboarding is finished */
export interface Me extends UserMini { email: string; role: Role | null; status: UserStatus; created_at: string }
export interface SessionInfo { id: string; created_at: string; last_seen_at: string; ip: string; user_agent: string; current: boolean }

export interface FreelancerProfile {
  user: UserMini; headline: string; bio: string; hourly_rate: number | null; location: string | null;
  portfolio_url: string | null; skills: Skill[]; completed_contracts: number; member_since: string;
}
export interface ClientProfile { user: UserMini; company_name: string; bio: string; location: string | null; website: string | null; member_since: string }

export interface ProjectSummary {
  id: string; title: string; summary: string; category: Category; budget_min: number; budget_max: number;
  deadline: string; status: ProjectStatus; skills: Skill[]; proposal_count: number; created_at: string; client: UserMini;
}
export interface ProjectDetail extends ProjectSummary {
  description: string; is_owner: boolean; my_proposal_id: string | null; contract_id: string | null; // contract_id only for its parties
}
export interface Proposal {
  id: string; project: { id: string; title: string; budget_min: number; budget_max: number; status: ProjectStatus };
  freelancer: UserMini & { headline: string; completed_contracts: number };
  price: number; delivery_days: number; cover_letter: string; status: ProposalStatus;
  negotiation_id: string | null; created_at: string; updated_at: string;
}
export interface Offer {
  id: string; negotiation_id: string; sender_id: string; amount: number; delivery_days: number; note: string;
  is_final: boolean; status: OfferStatus; client_accepted_at: string | null; freelancer_accepted_at: string | null; created_at: string;
}
export interface NegotiationMessage { id: string; negotiation_id: string; sender: UserMini; body: string; created_at: string }
export interface NegotiationSummary {
  id: string; status: NegotiationStatus; expires_at: string; created_at: string; project: { id: string; title: string };
  client: UserMini; freelancer: UserMini; latest_offer: Offer | null; last_message: NegotiationMessage | null;
}
export interface NegotiationDetail extends NegotiationSummary {
  proposal_id: string; budget_min: number; budget_max: number; proposed_price: number; proposed_delivery_days: number;
  offers: Offer[]; messages: NegotiationMessage[]; contract_id: string | null; // both oldest first
}
export interface Milestone { id: string; title: string; amount: number; due_date: string; position: number; status: MilestoneStatus; submitted_at: string | null; approved_at: string | null }
export interface Contract {
  id: string; project: { id: string; title: string }; client: UserMini; freelancer: UserMini; agreed_price: number; delivery_days: number;
  deadline: string; status: ContractStatus; milestones: Milestone[]; created_at: string; completed_at: string | null;
}
export interface Notification { id: string; type: NotificationType; title: string; body: string; link: string; read_at: string | null; created_at: string }

export interface Activity { id: string; kind: string; text: string; link: string | null; created_at: string }
export interface ChartPoint { label: string; value: number; value2?: number }
export interface ClientDashboard {
  total_projects: number; active_projects: number; total_proposals: number; active_negotiations: number; completed_contracts: number;
  total_spent: number; proposals_by_day: ChartPoint[]; // last 7 days
  project_performance: { project_id: string; title: string; proposals: number; avg_price: number; budget_max: number }[];
  recent_projects: ProjectSummary[]; recent_activity: Activity[];
}
export interface FreelancerDashboard {
  available_projects: number; submitted_proposals: number; pending_negotiations: number; active_contracts: number; completed_projects: number;
  total_earnings: number; earnings_by_month: ChartPoint[]; // last 6 months, completed contracts
  recent_proposals: Proposal[]; recent_messages: { negotiation_id: string; project_title: string; message: NegotiationMessage }[]; recent_activity: Activity[];
}
export interface AuditLog { id: string; actor: UserMini | null; action: string; resource_type: string | null; resource_id: string | null; ip: string | null; severity: "info" | "warning" | "critical"; detail: Record<string, unknown>; created_at: string }
export interface AdminDashboard {
  total_users: number; total_projects: number; active_negotiations: number; completed_contracts: number; suspended_users: number; security_events: number; // last 7 days
  signups_by_day: ChartPoint[]; projects_by_category: ChartPoint[]; recent_activity: AuditLog[];
}
export interface AdminUser extends Me { last_login_at: string | null }
export interface Report { id: string; project: { id: string; title: string; status: ProjectStatus }; reporter: UserMini; reason: string; status: ReportStatus; created_at: string }
export interface PlatformStats { open_projects: number; freelancers: number; contracts_completed: number; value_negotiated: number; categories: { category: Category; open_projects: number }[] }

/** WS /api/v1/ws/negotiations/{id}. Client sends {type:"message",body} | {type:"ping"} */
export type NegotiationEvent =
  | { type: "message"; data: NegotiationMessage }
  | { type: "offer"; data: Offer }                       // created or changed; upsert by id
  | { type: "status"; data: { status: NegotiationStatus; contract_id: string | null } }
  | { type: "presence"; data: { online_user_ids: string[] } }
  | { type: "error"; data: { code: string; message: string } }
  | { type: "pong" };
