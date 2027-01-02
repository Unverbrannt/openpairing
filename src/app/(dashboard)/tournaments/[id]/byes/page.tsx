import { redirect } from "next/navigation";
import { requireTournamentPage } from "@/lib/page-guards/tournament";

/** The former byes page: the rules are in the settings, a player's byes with the player. */
export default async function ByesPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await requireTournamentPage(id);
  redirect(`/tournaments/${id}/players`);
}
