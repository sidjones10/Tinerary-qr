/**
 * The auteurs shown on /auteurs.
 *
 * The page renders whatever is in this list, grouped by tier, so announcing
 * someone is a data change here rather than a copy change in the page. Only
 * add people who have agreed to be named. The page shows its "announcing soon"
 * section whether or not anyone beyond the founder is listed.
 */

export type AuteurTier = "Founder" | "Anchor" | "Taste-Maker" | "Wildcard"

export interface Auteur {
  name: string
  tier: AuteurTier
  bio: string
  /** Optional portrait, e.g. "/auteurs/first-last.jpg". */
  imageUrl?: string
}

export const auteurs: Auteur[] = [
  {
    name: "Sid Fall",
    tier: "Founder",
    bio: "Founder of Tinerary. Senegalese-American filmmaker, screenwriter, and analyst. Her Dakar itinerary is Tinerary's opening chapter.",
  },
]
