/**
 * Story 102: the email to an address that already has an account, when
 * someone signed out saves, steals or makes a plan with it. Nothing is added
 * to the account until this button is tapped.
 */
export function confirmEmailCopy(title: string, action: "save" | "steal") {
  const name = title.trim() || (action === "steal" ? "this plan" : "your plan")
  return {
    subject: `confirm it’s you to ${action} ${name}`,
    heading: `confirm it’s you to ${action} ${name}`,
    body:
      action === "steal"
        ? "tap the button to sign in. your own copy will be made and opened, ready to change. no password needed."
        : "tap the button to sign in. the plan will be saved to your account. no password needed.",
    button: "confirm it’s me",
  }
}
