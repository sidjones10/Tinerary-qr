import { afterEach, describe, expect, it } from "vitest"
import {
  AUTO,
  PREFS_VERSION,
  chosenDateFormat,
  chosenTimeZone,
  localeDateFormat,
  pickedTimeZone,
  setPickedTimeZone,
  storedRegionChoices,
  timeZoneName,
  viewerTimeZone,
} from "@/lib/device-defaults"
import { getLocalTimeZone } from "@/lib/timezone"
import { localToday } from "@/lib/trip-dates"
import { countdown } from "@/lib/home"
import { getReminderTypeForTime, getItineraryStartTime } from "@/lib/reminder-utils"

afterEach(() => setPickedTimeZone(null))

describe("date format follows the locale", () => {
  it("is mm/dd/yyyy in the US", () => expect(localeDateFormat("en-US")).toBe("mm/dd/yyyy"))
  it("is dd/mm/yyyy in the UK, Australia, Germany and Mexico", () => {
    for (const locale of ["en-GB", "en-AU", "de-DE", "es-MX"]) expect(localeDateFormat(locale)).toBe("dd/mm/yyyy")
  })
  it("is yyyy/mm/dd in Japan", () => expect(localeDateFormat("ja-JP")).toBe("yyyy/mm/dd"))
  it("falls back to mm/dd/yyyy for a locale it cannot read", () => expect(localeDateFormat("not a locale")).toBe("mm/dd/yyyy"))
})

describe("only a real choice counts as chosen", () => {
  it("nothing saved means nothing chosen", () => {
    for (const prefs of [null, undefined, {}, { language: "english" }]) {
      expect(chosenTimeZone(prefs)).toBeNull()
      expect(chosenDateFormat(prefs)).toBeNull()
    }
  })
  it("the old form's filled-in pacific and mm/dd/yyyy are not choices", () => {
    const old = { language: "english", timeZone: "pacific", dateFormat: "mm/dd/yyyy" }
    expect(chosenTimeZone(old)).toBeNull()
    expect(chosenDateFormat(old)).toBeNull()
  })
  it("an old row's other time zone was picked and is kept", () => {
    expect(chosenTimeZone({ timeZone: "eastern" })).toBe("eastern")
  })
  it("an old row's date format is never a choice: the old form saved it on every save and nothing read it", () => {
    // Live 11 Dec: the only saved row holds yyyy/mm/dd from before automatic existed,
    // so settings showed yyyy/mm/dd instead of the device's mm/dd/yyyy.
    for (const dateFormat of ["yyyy/mm/dd", "dd/mm/yyyy", "mm/dd/yyyy"]) {
      expect(chosenDateFormat({ language: "english", timeZone: "pacific", dateFormat })).toBeNull()
    }
  })
  it("a date format picked on the new form is kept", () => {
    expect(chosenDateFormat(storedRegionChoices("central", "yyyy/mm/dd"))).toBe("yyyy/mm/dd")
  })
  it("pacific picked on the new form is a choice", () => {
    const saved = { ...storedRegionChoices("pacific", "mm/dd/yyyy") }
    expect(saved.version).toBe(PREFS_VERSION)
    expect(chosenTimeZone(saved)).toBe("pacific")
    expect(chosenDateFormat(saved)).toBe("mm/dd/yyyy")
  })
  it("automatic saves no value, so it stays unchosen", () => {
    const saved = storedRegionChoices(AUTO, AUTO)
    expect(saved).toEqual({ version: PREFS_VERSION })
    expect(chosenTimeZone(saved)).toBeNull()
    expect(chosenDateFormat(saved)).toBeNull()
  })
  it("ignores values it does not know", () => {
    expect(chosenTimeZone({ version: 2, timeZone: "mars" })).toBeNull()
    expect(chosenDateFormat({ version: 2, dateFormat: "yy" })).toBeNull()
  })
})

describe("the zone in use", () => {
  it("is the device's when nothing is picked", () => {
    expect(pickedTimeZone()).toBeNull()
    expect(viewerTimeZone()).toBe(getLocalTimeZone())
  })
  it("is the picked one once picked, and the device's again when cleared", () => {
    setPickedTimeZone("central")
    expect(viewerTimeZone()).toBe("America/Chicago")
    setPickedTimeZone(null)
    expect(viewerTimeZone()).toBe(getLocalTimeZone())
  })
  it("names a zone in plain words", () => {
    expect(timeZoneName("America/Chicago")).toBe("central time")
    expect(timeZoneName("America/Los_Angeles")).toBe("pacific time")
    expect(timeZoneName("nope")).toBe("")
  })
})

describe("today and countdowns use that zone", () => {
  // 04:30 UTC on dec 12 is 10:30pm dec 11 in Chicago and 5:30am dec 12 in Paris.
  const instant = new Date("2026-12-12T04:30:00Z")
  it("today is the picked zone's calendar day", () => {
    setPickedTimeZone("central")
    expect(localToday(instant)).toBe("2026-12-11")
    setPickedTimeZone("cet")
    expect(localToday(instant)).toBe("2026-12-12")
  })
  it("a trip on dec 14 is in 3 days in Chicago and in 2 days in Paris", () => {
    const trip = { startDate: "2026-12-14", endDate: "2026-12-14", dateTbd: false }
    setPickedTimeZone("central")
    expect(countdown(trip, localToday(instant))).toBe("in 3 days")
    setPickedTimeZone("cet")
    expect(countdown(trip, localToday(instant))).toBe("in 2 days")
  })
})

describe("reminders use the trip's own zone", () => {
  it("a 7pm Chicago start is 01:00 UTC the next day, an hour before a 7pm Denver start", () => {
    expect(getItineraryStartTime("2026-12-14", "19:00", "America/Chicago").toISOString()).toBe("2026-12-15T01:00:00.000Z")
    expect(getItineraryStartTime("2026-12-14", "19:00", "America/Denver").toISOString()).toBe("2026-12-15T02:00:00.000Z")
  })
  it("the day-before reminder is due 24 hours ahead of the start in that zone", () => {
    const start = getItineraryStartTime("2026-12-14", "19:00", "America/Chicago")
    expect(getReminderTypeForTime(start.getTime() - new Date("2026-12-14T01:00:00Z").getTime())).toBe("1_day")
  })
})
