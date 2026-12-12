"use client"

import { useEffect, useState } from "react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { fetchPhotosSwitchMinPercent, savePhotosSwitchMinPercent } from "@/lib/discover-settings"
import { DEFAULT_PHOTOS_SWITCH_MIN_PERCENT } from "@/lib/discover-view"

/**
 * Story 93: the one discover setting that is saved and read. Discover hides
 * the plans / photos switch until at least this share of its plans have
 * cover photos.
 */
export function PhotosSwitchSetting({ adminId }: { adminId: string | null }) {
  const [value, setValue] = useState<string>("")
  const [saved, setSaved] = useState<number | null>(null)
  const [state, setState] = useState<"idle" | "saving" | "saved" | "failed">("idle")

  useEffect(() => {
    let cancelled = false
    fetchPhotosSwitchMinPercent().then((n) => {
      if (cancelled) return
      setSaved(n)
      setValue(String(n))
    })
    return () => {
      cancelled = true
    }
  }, [])

  const number = Number(value)
  const valid = value.trim() !== "" && Number.isFinite(number) && number >= 0 && number <= 100

  const save = async () => {
    if (!valid) return
    setState("saving")
    try {
      const n = await savePhotosSwitchMinPercent(number, adminId)
      setSaved(n)
      setValue(String(n))
      setState("saved")
    } catch {
      setState("failed")
    }
  }

  return (
    <Card data-photos-switch-setting className="bg-white/70 dark:bg-card/70 backdrop-blur border-[#2c2420]/5">
      <CardHeader>
        <CardTitle className="text-[#2c2420] lowercase">discover: plans / photos switch</CardTitle>
        <CardDescription className="lowercase">
          the switch stays hidden, and everyone sees the plans view, until at least this share of the plans on discover
          have cover photos. 0 always shows it; 100 needs every plan to have one. default {DEFAULT_PHOTOS_SWITCH_MIN_PERCENT}%.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-wrap items-end gap-3">
        <div className="space-y-2">
          <Label htmlFor="photos-switch-min" className="lowercase">
            plans with cover photos (%)
          </Label>
          <Input
            id="photos-switch-min"
            type="number"
            inputMode="numeric"
            min={0}
            max={100}
            step={1}
            value={value}
            onChange={(e) => {
              setValue(e.target.value)
              setState("idle")
            }}
            className="w-32"
          />
        </div>
        <Button type="button" onClick={() => void save()} disabled={!valid || state === "saving" || Number(value) === saved}>
          {state === "saving" ? "saving…" : "save"}
        </Button>
        <p role="status" className="text-sm lowercase text-[#2c2420]/70">
          {state === "saved" ? "saved. discover uses it on the next visit." : state === "failed" ? "that didn’t save. try again." : !valid && value !== "" ? "pick a number from 0 to 100." : ""}
        </p>
      </CardContent>
    </Card>
  )
}
