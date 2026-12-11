import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { createAutosaver, type AutosaveState } from "@/lib/autosave"

/** A server that answers when the test says so, so slow and out-of-order replies can be played back. */
function slowServer() {
  const calls: { value: string; signal: AbortSignal; resolve: () => void; reject: () => void }[] = []
  let stored = ""
  const save = (value: string, signal: AbortSignal) =>
    new Promise<void>((resolve, reject) => {
      calls.push({
        value,
        signal,
        resolve: () => {
          if (!signal.aborted) stored = value
          resolve()
        },
        reject: () => reject(new Error("offline")),
      })
    })
  return { calls, save, stored: () => stored }
}

const settle = () => vi.advanceTimersByTimeAsync(0)

describe("autosave", () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it("saves every character of 200 typed quickly, on a slow connection", async () => {
    const server = slowServer()
    const saver = createAutosaver({ save: server.save, delay: 1200 })
    const text = Array.from({ length: 200 }, (_, i) => "Bring cash. "[i % 12]).join("")
    let typed = ""
    for (const char of text) {
      typed += char
      saver.changed(typed)
      await vi.advanceTimersByTimeAsync(30)
      // A save takes three seconds to come back: answer the oldest one now and then.
      if (typed.length % 90 === 0) server.calls.find((c) => !c.signal.aborted && c.value !== server.stored())?.resolve()
    }
    // Let every save still out come back, however many there are.
    for (let i = 0; i < 10; i += 1) {
      await vi.advanceTimersByTimeAsync(3000)
      server.calls.forEach((c) => c.resolve())
      await settle()
    }
    expect(server.stored()).toBe(text)
  })

  it("waits for a pause in typing before saving", async () => {
    const server = slowServer()
    const saver = createAutosaver({ save: server.save, delay: 1200 })
    saver.changed("B")
    await vi.advanceTimersByTimeAsync(1000)
    saver.changed("Br")
    await vi.advanceTimersByTimeAsync(1000)
    expect(server.calls).toHaveLength(0)
    await vi.advanceTimersByTimeAsync(200)
    expect(server.calls.map((c) => c.value)).toEqual(["Br"])
  })

  it("runs one save at a time, and saves what was typed meanwhile as soon as it is back", async () => {
    const server = slowServer()
    const states: AutosaveState[] = []
    const saver = createAutosaver({ save: server.save, delay: 1200, onState: (s) => states.push(s) })
    saver.changed("Bring c")
    await vi.advanceTimersByTimeAsync(1200)
    saver.changed("Bring cash")
    await vi.advanceTimersByTimeAsync(5000)
    // The first save is still out: the second has not been sent over it.
    expect(server.calls.map((c) => c.value)).toEqual(["Bring c"])
    server.calls[0].resolve()
    await settle()
    // No second wait: the newer text goes the moment the older save is back.
    expect(server.calls.map((c) => c.value)).toEqual(["Bring c", "Bring cash"])
    // And it does not say "saved" while newer typing is still unsaved.
    expect(states).not.toContain("saved")
    server.calls[1].resolve()
    await settle()
    expect(states.at(-1)).toBe("saved")
    expect(server.stored()).toBe("Bring cash")
  })

  it("flush saves at once, without waiting for the pause", async () => {
    const server = slowServer()
    const saver = createAutosaver({ save: server.save, delay: 1200 })
    saver.changed("Bring cash.")
    saver.flush()
    expect(server.calls.map((c) => c.value)).toEqual(["Bring cash."])
  })

  it("on leaving, hands over the newest text and cancels the older save in flight", async () => {
    const server = slowServer()
    const saver = createAutosaver({ save: server.save, delay: 1200 })
    saver.changed("Bring csh")
    await vi.advanceTimersByTimeAsync(1200)
    saver.changed("Bring cash.")
    expect(saver.handOver()).toBe("Bring cash.")
    expect(server.calls[0].signal.aborted).toBe(true)
    // The older save answering late changes nothing.
    server.calls[0].resolve()
    await settle()
    expect(server.stored()).toBe("")
  })

  it("on leaving, hands over text whose save has started but not come back", async () => {
    const server = slowServer()
    const saver = createAutosaver({ save: server.save, delay: 1200 })
    saver.changed("Bring cash.")
    await vi.advanceTimersByTimeAsync(1200)
    expect(saver.handOver()).toBe("Bring cash.")
  })

  it("has nothing to hand over once everything is saved", async () => {
    const server = slowServer()
    const saver = createAutosaver({ save: server.save, delay: 1200 })
    expect(saver.handOver()).toBeNull()
    saver.changed("Bring cash.")
    await vi.advanceTimersByTimeAsync(1200)
    server.calls[0].resolve()
    await settle()
    expect(saver.handOver()).toBeNull()
  })

  it("if the page lives on after handing over, the text is saved again", async () => {
    const server = slowServer()
    const saver = createAutosaver({ save: server.save, delay: 1200 })
    saver.changed("Bring cash.")
    saver.handOver()
    await vi.advanceTimersByTimeAsync(1200)
    server.calls.at(-1)!.resolve()
    await settle()
    expect(server.stored()).toBe("Bring cash.")
  })

  it("tries again after a failed save, with whatever is newest by then", async () => {
    const server = slowServer()
    const states: AutosaveState[] = []
    const saver = createAutosaver({ save: server.save, delay: 1200, retryDelay: 4000, onState: (s) => states.push(s) })
    saver.changed("Bring")
    await vi.advanceTimersByTimeAsync(1200)
    server.calls[0].reject()
    await settle()
    expect(states.at(-1)).toBe("failed")
    saver.changed("Bring cash")
    await vi.advanceTimersByTimeAsync(4000)
    server.calls.at(-1)!.resolve()
    await settle()
    expect(server.stored()).toBe("Bring cash")
    expect(states.at(-1)).toBe("saved")
  })

  it("cancel stops a save that has not started", async () => {
    const server = slowServer()
    const saver = createAutosaver({ save: server.save, delay: 1200 })
    saver.changed("Bring")
    saver.cancel()
    await vi.advanceTimersByTimeAsync(5000)
    expect(server.calls).toHaveLength(0)
  })
})
