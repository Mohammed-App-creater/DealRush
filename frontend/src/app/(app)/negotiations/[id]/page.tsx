import type { Metadata } from "next";
import { NegotiationRoom } from "@/components/negotiation/negotiation-room";

export const metadata: Metadata = { title: "Negotiation room" };

export default async function NegotiationPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <NegotiationRoom key={id} id={id} />;
}
