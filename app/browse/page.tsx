import { redirect } from "next/navigation"

// /browse is the public brand URL. It is not a separate page: it sends
// people to /discover, which anyone can read without an account.
export default function BrowsePage() {
  redirect("/discover")
}
