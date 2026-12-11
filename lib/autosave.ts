/**
 * Saving while someone types.
 *
 * What is on the screen is the truth. A save only ever carries a copy of it
 * to the server: nothing a save returns is written back into a field, one
 * save runs at a time so they land in the order they were typed, and a value
 * typed while a save was on its way is saved next, never dropped.
 */

export type AutosaveState = "saving" | "saved" | "failed"

export interface Autosaver<T> {
  /** The value changed. It is saved once typing pauses. */
  changed(value: T): void
  /** Save now whatever has not been saved yet, without waiting for a pause. */
  flush(): void
  /**
   * The page is going away. Returns what the server does not have yet, or
   * null, and cancels the save in flight so that older write cannot land
   * after the one the caller sends in its place. The value stays marked as
   * unsaved, so it is saved again if the page lives on.
   */
  handOver(): T | null
  /** Stop: nothing more is saved until the next change. */
  cancel(): void
}

export interface AutosaveOptions<T> {
  save: (value: T, signal: AbortSignal) => Promise<void>
  /** How long typing has to pause before a save starts. */
  delay?: number
  /** How long to wait after a save fails before trying again. */
  retryDelay?: number
  onState?: (state: AutosaveState) => void
}

export function createAutosaver<T>({ save, delay = 1200, retryDelay = 4000, onState }: AutosaveOptions<T>): Autosaver<T> {
  let latest: T | null = null
  // True while `latest` is newer than anything a save has carried.
  let unsaved = false
  let running: AbortController | null = null
  let timer: ReturnType<typeof setTimeout> | null = null

  const wait = (ms: number) => {
    if (timer) clearTimeout(timer)
    timer = setTimeout(run, ms)
  }

  function run() {
    if (timer) clearTimeout(timer)
    timer = null
    // One at a time: when the save in flight is done it picks up what is new.
    if (running || !unsaved || latest === null) return
    const controller = new AbortController()
    running = controller
    unsaved = false
    onState?.("saving")
    save(latest, controller.signal).then(
      () => {
        if (running !== controller) return
        running = null
        if (unsaved) run()
        else onState?.("saved")
      },
      () => {
        if (running !== controller) return
        running = null
        unsaved = true
        onState?.("failed")
        wait(retryDelay)
      },
    )
  }

  return {
    changed(value) {
      latest = value
      unsaved = true
      onState?.("saving")
      wait(delay)
    },
    flush() {
      run()
    },
    handOver() {
      if (latest === null || (!unsaved && !running)) return null
      if (running) {
        running.abort()
        running = null
      }
      unsaved = true
      wait(delay)
      return latest
    },
    cancel() {
      if (timer) clearTimeout(timer)
      timer = null
      unsaved = false
    },
  }
}
