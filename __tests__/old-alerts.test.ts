import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { alertText } from "@/lib/alerts"

// Story 86: alerts written before story 22 are shown in today's wording.
// Each case is a row shape found in production on 11 Dec 2026. The rows
// themselves are never rewritten; only what the page shows changes.
const sys = (title: string, message: string, reminderType?: string) => ({
  type: "system_message",
  title,
  message,
  metadata: reminderType ? { reminderType } : null,
})

describe("old alerts use the new wording", () => {
  it('"trip published" reads as the link being ready', () => {
    expect(alertText(sys("Trip Published!", 'Your trip "NOLA Weekend" has been successfully published.'))).toEqual({
      title: "your link is ready",
      message: '"NOLA Weekend" is ready. add your people.',
    })
    expect(alertText(sys("Event Published!", 'Your event "Taco Tuesday" has been successfully published.'))).toEqual({
      title: "your link is ready",
      message: '"Taco Tuesday" is ready. add your people.',
    })
  })

  it("the first-post congratulations reads the same way", () => {
    const old = {
      type: "first_post",
      title: "🎉 Congratulations on your first post!",
      message: 'Your trip "Austin" is now live! Share it with friends and start building your travel community.',
    }
    expect(alertText(old)).toEqual({ title: "your link is ready", message: '"Austin" is ready. add your people.' })
  })

  it('"update your event cover?" becomes the cover prompt', () => {
    const old = sys(
      "📸 Update your event cover?",
      'Your event "Sam\'s 25th" has ended. Would you like to update the cover with photos from the event?',
      "post_event_cover",
    )
    expect(alertText(old)).toEqual({ title: "add a cover photo", message: '"Sam\'s 25th" is over. add a photo from the event as its cover.' })
    const trip = sys("📸 Update your trip cover?", 'Your trip "Lisbon" has ended. Would you like to update the cover?', "post_event_cover")
    expect(alertText(trip).message).toBe('"Lisbon" is over. add a photo from the trip as its cover.')
  })

  it("the old day-before countdown becomes the tomorrow reminder", () => {
    expect(alertText(sys("🎉 1 day until your event!", '"Rooftop Night" starts in 1 day. Get ready!', "1_day"))).toEqual({
      title: '"Rooftop Night" is tomorrow',
      message: "your event starts tomorrow.",
    })
  })

  it("other old countdowns drop the cheering and keep the facts", () => {
    expect(alertText(sys("🎉 5 hours until your event!", '"Rooftop Night" starts in 5 hours. Get ready!', "5_hours"))).toEqual({
      title: "5 hours until your event",
      message: '"Rooftop Night" starts in 5 hours.',
    })
    expect(alertText(sys('⏰ 45 minutes until "Big Apple"', 'Your activity in "Big Apple" starts in 45 minutes.', "45_minutes"))).toEqual({
      title: '45 minutes until "Big Apple"',
      message: 'a stop in "Big Apple" starts in 45 minutes.',
    })
    expect(alertText(sys('📍 "Big Apple" is starting now!', 'Your activity in "Big Apple" is happening now.', "started"))).toEqual({
      title: '"Big Apple" is starting now',
      message: 'a stop in "Big Apple" is happening now.',
    })
  })

  it("old answers read i'm in / maybe / can't", () => {
    const answer = (title: string, message: string) => alertText({ type: "itinerary_rsvp", title, message })
    expect(answer("🎉 RSVP: Dani accepted", 'Dani has accepted your invitation to "NYC"')).toEqual({ title: "Dani is in", message: 'for "NYC"' })
    expect(answer("🤔 RSVP: Dani tentative", 'Dani has marked tentative for your invitation to "NYC"')).toEqual({ title: "Dani said maybe", message: 'for "NYC"' })
    expect(answer("😔 RSVP: Dani declined", 'Dani has declined "NYC"')).toEqual({ title: "Dani can't make it", message: 'for "NYC"' })
  })

  it("old invitations, likes and comments use today's templates", () => {
    expect(alertText({ type: "invitation", title: "Trip Invitation", message: 'Saf invited you to join "Marfa"' })).toEqual({
      title: "you're invited",
      message: 'Saf invited you to "Marfa"',
    })
    expect(alertText({ type: "like", title: "New like on your trip", message: 'Aaliyah Evans liked "Marfa"' })).toEqual({
      title: 'Aaliyah Evans liked "Marfa"',
      message: "",
    })
    expect(alertText({ type: "new_comment", title: "💬 Dani commented on your trip", message: "cool!" })).toEqual({
      title: "Dani commented on your trip",
      message: "cool.",
    })
  })

  it('alerts stored with "send the link" read "add your people" (story 65)', () => {
    expect(alertText(sys("your link is ready", '"Dinner at Loro" is ready. send the link to your friends.'))).toEqual({
      title: "your link is ready",
      message: '"Dinner at Loro" is ready. add your people.',
    })
    expect(alertText(sys("welcome to tinerary", "start a trip or an event, then send the link to your friends."))).toEqual({
      title: "welcome to tinerary",
      message: "start a trip or an event, then add your people.",
    })
  })

  it("alerts already in the new wording pass through unchanged", () => {
    const now = sys("your link is ready", '"Dinner at Loro" is ready. add your people.')
    expect(alertText(now)).toEqual({ title: now.title, message: now.message })
    expect(alertText(sys('"NYC" is tomorrow', "your trip starts tomorrow.", "1_day"))).toEqual({
      title: '"NYC" is tomorrow',
      message: "your trip starts tomorrow.",
    })
  })

  it("no old phrase survives on screen", () => {
    const shown = [
      alertText(sys("Trip Published!", 'Your trip "A" has been successfully published.')),
      alertText(sys("Event Published!", 'Your event "B" has been successfully published.')),
      alertText(sys("📸 Update your event cover?", 'Your event "C" has ended. Would you like to update the cover with photos from the event?', "post_event_cover")),
    ]
      .map((a) => `${a.title} ${a.message}`)
      .join(" ")
    expect(shown).not.toMatch(/successfully published|event published|update your event cover/i)
    expect(shown).not.toMatch(/[!?]/)
  })

  it("both places that list alerts use the new templates", () => {
    for (const file of ["components/app-header.tsx", "app/notifications/page.tsx"]) {
      const src = readFileSync(join(process.cwd(), file), "utf8")
      expect(src, file).toMatch(/alertText\(alert\)/)
    }
  })
})
