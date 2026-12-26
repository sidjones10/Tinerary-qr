"use client"

import { useEffect, useState } from "react"
import * as Menu from "@radix-ui/react-dropdown-menu"
import * as Radio from "@radix-ui/react-radio-group"
import { Check } from "lucide-react"
import { nearNote, OPEN_ON_CHOICES, type HomeCity, type OpenOn } from "@/lib/first-screen"
import { cityFor, fetchOpening, saveOpenOn } from "@/lib/first-screen-data"
import { useAuth } from "@/providers/auth-provider"
import { cn } from "@/lib/utils"

/**
 * Story 119: "open on", what someone sees first when they open tinerary. The
 * same three choices in settings and under "more" in full-screen discover.
 * Each choice saves as it is tapped.
 */
const key = (value: OpenOn) => value ?? "next"
const fromKey = (value: string): OpenOn => OPEN_ON_CHOICES.find((choice) => key(choice.value) === value)?.value ?? null

function useOpenOn(userId: string | null) {
  // Undefined until the account answers: nothing is ticked before that.
  const [openOn, setOpenOn] = useState<OpenOn | undefined>(undefined)
  const [city, setCity] = useState<HomeCity | null | undefined>(undefined)
  const [status, setStatus] = useState<"" | "saved" | "failed">("")

  useEffect(() => {
    if (!userId) return
    let cancelled = false
    fetchOpening().then((opening) => {
      if (cancelled) return
      setOpenOn((now) => (now === undefined ? (opening?.openOn ?? null) : now))
      setCity(cityFor(opening))
    })
    return () => {
      cancelled = true
    }
  }, [userId])

  const pick = async (value: OpenOn) => {
    if (!userId || value === openOn) return
    const before = openOn
    setOpenOn(value)
    setStatus("")
    const ok = await saveOpenOn(userId, value)
    if (!ok) setOpenOn(before)
    setStatus(ok ? "saved" : "failed")
  }
  return { openOn, city, status, pick }
}

const FAILED = "that didn’t save. check your connection and try again."
const CARD = "rounded-3xl border-2 border-brand-ink bg-white p-4 text-brand-ink sm:p-5"

export function OpenOnSettings() {
  const { user } = useAuth()
  const { openOn, city, status, pick } = useOpenOn(user?.id ?? null)
  return (
    <div className="flex max-w-xl flex-col gap-4">
      <section aria-labelledby="open-on" className={CARD}>
        <h2 id="open-on" className="font-display text-xl font-bold leading-7">
          open on
        </h2>
        <p className="mb-3 text-sm text-brand-muted">what you see first when you open tinerary</p>
        <Radio.Root
          aria-labelledby="open-on"
          value={openOn === undefined ? "" : key(openOn)}
          onValueChange={(value) => void pick(fromKey(value))}
          disabled={openOn === undefined}
          className="flex flex-col gap-2.5"
        >
          {OPEN_ON_CHOICES.map((choice) => (
            <Radio.Item
              key={key(choice.value)}
              value={key(choice.value)}
              className="flex min-h-[52px] w-full items-center gap-2.5 rounded-[26px] border-2 border-brand-ink bg-white px-3 py-2 text-left hover:bg-brand-tint data-[state=checked]:bg-brand"
            >
              <span aria-hidden="true" className="flex h-5 w-5 flex-none items-center justify-center rounded-full border-2 border-brand-ink bg-white">
                <Radio.Indicator className="h-2.5 w-2.5 rounded-full bg-brand-ink" />
              </span>
              <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                <span className="block font-bold leading-tight">{choice.label}</span>
                {choice.detail && <span className="block text-[13px] font-medium leading-snug">{choice.detail}</span>}
              </span>
            </Radio.Item>
          ))}
        </Radio.Root>
        <p role="status" className="mt-2 min-h-5 text-sm font-semibold leading-5">
          {status === "saved" ? "saved." : status === "failed" ? FAILED : ""}
        </p>
      </section>
      {city !== undefined && (
        <section aria-labelledby="near-you" className={CARD}>
          <h2 id="near-you" className="font-display text-xl font-bold leading-7">
            near you
          </h2>
          <p className="text-sm leading-normal text-brand-muted">{nearNote(city)}</p>
        </section>
      )}
    </div>
  )
}

/** Inside full-screen discover's "more" menu. The menu stays open, so the tick is seen to move. */
export function OpenOnMenu({ userId }: { userId: string }) {
  const { openOn, status, pick } = useOpenOn(userId)
  return (
    <>
      <Menu.Separator className="mx-2 my-1.5 h-[1.5px] bg-brand-line" />
      <Menu.Label className="px-3 pb-1 pt-1.5 text-[13px] font-bold">when you open tinerary, open on</Menu.Label>
      <Menu.RadioGroup value={openOn === undefined ? "" : key(openOn)} onValueChange={(value) => void pick(fromKey(value))}>
        {OPEN_ON_CHOICES.map((choice) => (
          <Menu.RadioItem
            key={key(choice.value)}
            value={key(choice.value)}
            disabled={openOn === undefined}
            onSelect={(event) => event.preventDefault()}
            className={cn("flex min-h-11 cursor-pointer items-center gap-2.5 rounded-xl px-3 text-[15px] font-semibold outline-none data-[highlighted]:bg-brand-tint", openOn === choice.value && "font-bold")}
          >
            <span aria-hidden="true" className="flex h-4 w-4 flex-none items-center justify-center">
              <Menu.ItemIndicator>
                <Check className="h-4 w-4" strokeWidth={3} />
              </Menu.ItemIndicator>
            </span>
            {choice.label}
          </Menu.RadioItem>
        ))}
      </Menu.RadioGroup>
      <p role="status" className={status === "failed" ? "max-w-[240px] px-3 pb-1.5 text-[13px] font-semibold text-primary" : "sr-only"}>
        {status === "saved" ? "saved." : status === "failed" ? FAILED : ""}
      </p>
    </>
  )
}
