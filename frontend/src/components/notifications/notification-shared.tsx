import { ArrowLeftRight, Bell, CalendarClock, CircleSlash, FileCheck2, FileSignature, Handshake, Inbox, Lock, MessageSquare, ThumbsDown, ThumbsUp, type LucideIcon } from "lucide-react";
import type { NotificationType } from "@/lib/types";

export const notificationKeys = {
  all: ["notifications"] as const,
  unreadCount: ["notifications", "unread-count"] as const,
  preview: ["notifications", "preview"] as const,
  list: (unreadOnly: boolean, page: number) => ["notifications", "list", unreadOnly, page] as const,
};

const ICONS: Record<NotificationType, LucideIcon> = {
  new_proposal: Inbox,
  proposal_accepted: ThumbsUp,
  proposal_rejected: ThumbsDown,
  negotiation_started: Handshake,
  negotiation_message: MessageSquare,
  counteroffer: ArrowLeftRight,
  final_offer: Lock,
  offer_rejected: CircleSlash,
  contract_created: FileSignature,
  contract_update: FileCheck2,
  deadline_approaching: CalendarClock,
};

export function notificationIcon(type: NotificationType): LucideIcon {
  return ICONS[type] ?? Bell;
}
