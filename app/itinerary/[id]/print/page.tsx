import { notFound } from "next/navigation"
import { createClient } from "@/lib/supabase/server"
import PocketCardsPrintPage from "./pocket-cards"

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * The print page of a trip. An id with no trip behind it (deleted, or never
 * there) is a 404; everything else is the cards, read as the visitor.
 */
export default async function PrintPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  if (!UUID.test(id)) notFound()
  const supabase = await createClient()
  const { data: exists, error } = await supabase.rpc("trip_exists", { p_id: id })
  if (!error && exists === false) notFound()
  return <PocketCardsPrintPage />
}
