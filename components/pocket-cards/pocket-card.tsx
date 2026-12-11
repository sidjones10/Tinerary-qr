import type { CSSProperties } from "react"
import { QRCodeSVG } from "qrcode.react"
import {
  ADDRESS_LINES,
  BLEED,
  CARD,
  cardNameSize,
  DETAIL_SIZE,
  NAME_LINES,
  NOTE_LINES,
  PAPERS,
  sheetLayout,
  titleSize,
  type Paper,
  type PerPage,
  type PocketCard as Card,
  type TemplateKey,
} from "@/lib/pocket-cards"

/**
 * The three approved pocket cards: gradient, ink saver and wildcard. Each is
 * drawn at its real size, 88 x 125 mm, in fixed pixels; the print screen
 * scales the whole sheet for the preview and prints it untouched.
 */

const DISPLAY = "'Fredoka', 'Space Grotesk', ui-sans-serif, system-ui, sans-serif"
const BODY = "'Nunito', Inter, ui-sans-serif, system-ui, sans-serif"

const GRADIENT = "linear-gradient(165deg, #FFD0E2 0%, #FFC3B0 48%, #FFA860 100%)"
const TICKET_TOP = 136
const TICKET_FOOT = 104

interface Palette {
  ink: string
  background: string
  mark: string
  placePill: string
  number: string
}

const PALETTES: Record<"gradient" | "ink", Palette> = {
  gradient: { ink: "#1D1326", background: GRADIENT, mark: "#FF9A4D", placePill: "#FFE6F0", number: "#FF9A4D" },
  ink: { ink: "#000000", background: "#FFFFFF", mark: "#FFFFFF", placePill: "#FFFFFF", number: "#FFFFFF" },
}

const clamp = (lines: number): CSSProperties => ({
  display: "-webkit-box",
  WebkitLineClamp: lines,
  WebkitBoxOrient: "vertical",
  overflow: "hidden",
})

function Logo({ ink, fill }: { ink: string; fill: string }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 5 }}>
      <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
        <circle cx="7" cy="7" r="5.5" fill={fill} stroke={ink} strokeWidth="1.5" />
        <circle cx="7" cy="7" r="1.6" fill={ink} />
      </svg>
      <span style={{ fontFamily: DISPLAY, fontWeight: 600, fontSize: 15, letterSpacing: -0.2 }}>tinerary</span>
    </div>
  )
}

function Pill({
  children,
  ink,
  background = "#FFFFFF",
  weight = 500,
  style,
}: {
  children: string
  ink: string
  background?: string
  weight?: number
  style?: CSSProperties
}) {
  return (
    <div
      style={{
        maxWidth: "100%",
        boxSizing: "border-box",
        padding: "3px 9px",
        background,
        border: `1.5px solid ${ink}`,
        borderRadius: 999,
        boxShadow: `2px 2px 0 ${ink}`,
        fontFamily: DISPLAY,
        fontWeight: weight,
        fontSize: 11.5,
        lineHeight: 1.2,
        whiteSpace: "nowrap",
        overflow: "hidden",
        textOverflow: "ellipsis",
        ...style,
      }}
    >
      {children}
    </div>
  )
}

function TopRow({ card, ink, mark }: { card: Card; ink: string; mark: string }) {
  return (
    <div style={{ flex: "none", height: 22, display: "flex", alignItems: "center", justifyContent: "space-between" }}>
      <Logo ink={ink} fill={mark} />
      {card.day && (
        <Pill ink={ink} weight={600} style={{ padding: "2px 9px", marginRight: 2 }}>
          {card.day}
        </Pill>
      )}
    </div>
  )
}

function Scan({ card, ink }: { card: Card; ink: string }) {
  return (
    <>
      <div
        style={{
          flex: "none",
          width: 78,
          height: 78,
          boxSizing: "border-box",
          padding: 6,
          background: "#FFFFFF",
          border: `2px solid ${ink}`,
          borderRadius: 10,
          boxShadow: `3px 3px 0 ${ink}`,
        }}
      >
        <QRCodeSVG
          value={card.qr}
          size={62}
          level="M"
          marginSize={0}
          fgColor={ink}
          bgColor="#FFFFFF"
          title="qr code for the live plan"
          style={{ display: "block" }}
        />
      </div>
      <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 3 }}>
        <div style={{ fontFamily: DISPLAY, fontWeight: 600, fontSize: 13.5, lineHeight: 1.1 }}>scan for the live plan</div>
        <div style={{ fontWeight: 800, fontSize: 11, lineHeight: 1.2, overflowWrap: "anywhere" }}>{card.url}</div>
        {card.by && (
          <div
            style={{
              marginTop: 4,
              fontWeight: 600,
              fontSize: 10.5,
              lineHeight: 1.2,
              whiteSpace: "nowrap",
              overflow: "hidden",
              textOverflow: "ellipsis",
            }}
          >
            {card.by}
          </div>
        )}
      </div>
    </>
  )
}

function NoStops() {
  return (
    <div style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 700, fontSize: 13 }}>
      no stops yet
    </div>
  )
}

/** A stop's name with, under it, its address and its note when it has them. All as typed. */
function StopText({ stop, nameSize }: { stop: Card["stops"][number]; nameSize: number }) {
  const detail: CSSProperties = { fontWeight: 600, fontSize: DETAIL_SIZE, lineHeight: 1.25, overflowWrap: "anywhere" }
  return (
    <div style={{ flex: 1, minWidth: 0 }}>
      <div data-stop-name style={{ fontWeight: 700, fontSize: nameSize, lineHeight: 1.2, overflowWrap: "anywhere", ...clamp(NAME_LINES) }}>{stop.name}</div>
      {stop.address && (
        <div data-stop-address style={{ ...detail, ...clamp(ADDRESS_LINES) }}>
          {stop.address}
        </div>
      )}
      {stop.note && (
        <div data-stop-note style={{ ...detail, fontWeight: 500, whiteSpace: "pre-line", ...clamp(NOTE_LINES) }}>
          {stop.note}
        </div>
      )}
    </div>
  )
}

/** Rows share spare room evenly, and a row with an address or a note keeps the height its text needs. */
const ROW: CSSProperties = { flex: "1 0 auto", boxSizing: "border-box", padding: "5px 0" }

const FRAME: CSSProperties = {
  width: CARD.w,
  height: CARD.h,
  boxSizing: "border-box",
  display: "flex",
  flexDirection: "column",
  overflow: "hidden",
  fontFamily: BODY,
  textAlign: "left",
}

const TITLE: CSSProperties = {
  fontFamily: DISPLAY,
  fontWeight: 600,
  lineHeight: 1.08,
  letterSpacing: -0.3,
  textWrap: "balance",
  overflowWrap: "anywhere",
  ...clamp(3),
}

/** Gradient and ink saver share one layout; only the colours differ. */
function ListCard({ card, template }: { card: Card; template: "gradient" | "ink" }) {
  const p = PALETTES[template]
  const nameSize = cardNameSize(card.stops)
  return (
    <div style={{ ...FRAME, padding: 16, background: p.background, color: p.ink }}>
      <TopRow card={card} ink={p.ink} mark={p.mark} />
      <h2 style={{ ...TITLE, flex: "none", margin: "10px 0 0", fontSize: titleSize(template, card.title) }}>{card.title}</h2>
      <div style={{ flex: "none", marginTop: 8, display: "flex", flexWrap: "wrap", alignItems: "center", gap: 7 }}>
        <Pill ink={p.ink}>{card.date}</Pill>
        {card.place && (
          <Pill ink={p.ink} background={p.placePill}>
            {card.place}
          </Pill>
        )}
      </div>
      <div
        data-stops
        style={{
          flex: 1,
          minHeight: 0,
          marginTop: 12,
          marginRight: 4,
          boxSizing: "border-box",
          padding: "4px 12px",
          display: "flex",
          flexDirection: "column",
          overflow: "hidden",
          background: "#FFFFFF",
          border: `2px solid ${p.ink}`,
          borderRadius: 16,
          boxShadow: `4px 4px 0 ${p.ink}`,
        }}
      >
        {card.stops.length === 0 && <NoStops />}
        {card.stops.map((s, i) => (
          <div
            key={s.n}
            data-stop
            style={{
              ...ROW,
              display: "flex",
              alignItems: "center",
              gap: 9,
              borderTop: i === 0 ? "none" : `1px dashed ${template === "ink" ? "#000000" : "#8A7F94"}`,
            }}
          >
            <div
              style={{
                flex: "none",
                width: 22,
                height: 22,
                boxSizing: "border-box",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                background: p.number,
                border: `1.5px solid ${p.ink}`,
                borderRadius: 999,
                boxShadow: `1.5px 1.5px 0 ${p.ink}`,
                fontFamily: DISPLAY,
                fontWeight: 600,
                fontSize: s.n > 9 ? 10.5 : 12,
                lineHeight: 1,
              }}
            >
              {s.n}
            </div>
            <StopText stop={s} nameSize={nameSize} />
            {s.time && (
              <div style={{ flex: "none", fontFamily: DISPLAY, fontWeight: 500, fontSize: 11, whiteSpace: "nowrap" }}>{s.time}</div>
            )}
          </div>
        ))}
      </div>
      <div style={{ flex: "none", height: 78, marginTop: 14, display: "flex", alignItems: "center", gap: 13 }}>
        <Scan card={card} ink={p.ink} />
      </div>
    </div>
  )
}

/** The wildcard: a ticket, with the stops on a line and a tear-off foot. */
function TicketCard({ card }: { card: Card }) {
  const ink = "#1D1326"
  const nameSize = cardNameSize(card.stops)
  const hasTimes = card.stops.some((s) => s.time)
  const meta = card.place ? `${card.date} · ${card.place}` : card.date
  return (
    <div style={{ ...FRAME, background: "#FFF6EE", color: ink }}>
      <div
        style={{
          flex: "none",
          height: TICKET_TOP,
          boxSizing: "border-box",
          padding: "14px 16px 12px",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          background: "#FF8F4A",
          borderBottom: `2px solid ${ink}`,
        }}
      >
        <TopRow card={card} ink={ink} mark="#FFC9DE" />
        <div style={{ flex: "none" }}>
          <h2 style={{ ...TITLE, margin: 0, fontSize: titleSize("wildcard", card.title) }}>{card.title}</h2>
          <div
            style={{
              marginTop: 5,
              fontWeight: 800,
              fontSize: 11.5,
              lineHeight: 1.2,
              whiteSpace: "nowrap",
              overflow: "hidden",
              textOverflow: "ellipsis",
            }}
          >
            {meta}
          </div>
        </div>
      </div>
      <div data-stops style={{ flex: 1, minHeight: 0, boxSizing: "border-box", padding: "8px 16px", display: "flex", flexDirection: "column", overflow: "hidden" }}>
        {card.stops.length === 0 && <NoStops />}
        {card.stops.map((s, i) => (
          <div key={s.n} data-stop style={{ flex: "1 0 auto", display: "flex", alignItems: "stretch", gap: 10 }}>
            {hasTimes && (
              <div
                style={{
                  flex: "none",
                  width: 50,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "flex-end",
                  fontFamily: DISPLAY,
                  fontWeight: 500,
                  fontSize: 11,
                  whiteSpace: "nowrap",
                }}
              >
                {s.time}
              </div>
            )}
            <div style={{ flex: "none", width: 22, position: "relative", display: "flex", alignItems: "center", justifyContent: "center" }}>
              {i > 0 && <div style={{ position: "absolute", left: 10, top: 0, width: 2, height: "50%", background: ink }} />}
              {i < card.stops.length - 1 && (
                <div style={{ position: "absolute", left: 10, top: "50%", bottom: 0, width: 2, background: ink }} />
              )}
              <div
                style={{
                  position: "relative",
                  flex: "none",
                  width: 22,
                  height: 22,
                  boxSizing: "border-box",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  background: "#FFC9DE",
                  border: `1.5px solid ${ink}`,
                  borderRadius: 999,
                  fontFamily: DISPLAY,
                  fontWeight: 600,
                  fontSize: s.n > 9 ? 10.5 : 12,
                  lineHeight: 1,
                }}
              >
                {s.n}
              </div>
            </div>
            <div style={{ flex: 1, minWidth: 0, display: "flex", alignItems: "center", boxSizing: "border-box", padding: "5px 0" }}>
              <StopText stop={s} nameSize={nameSize} />
            </div>
          </div>
        ))}
      </div>
      <div
        style={{
          flex: "none",
          height: TICKET_FOOT,
          boxSizing: "border-box",
          padding: "11px 16px 13px",
          display: "flex",
          alignItems: "center",
          gap: 13,
          background: "#FFD3E2",
          borderTop: `2px dashed ${ink}`,
        }}
      >
        <Scan card={card} ink={ink} />
      </div>
    </div>
  )
}

export function PocketCard({ card, template }: { card: Card; template: TemplateKey }) {
  return template === "wildcard" ? <TicketCard card={card} /> : <ListCard card={card} template={template} />
}

/** The colour that runs past the cut line, so an off cut leaves no white edge. */
function bleedBackground(template: TemplateKey): string | null {
  if (template === "gradient") return GRADIENT
  if (template === "wildcard") {
    const top = BLEED + TICKET_TOP
    const foot = BLEED + CARD.h - TICKET_FOOT
    return `linear-gradient(180deg, #FF8F4A 0, #FF8F4A ${top}px, #FFF6EE ${top}px, #FFF6EE ${foot}px, #FFD3E2 ${foot}px, #FFD3E2 100%)`
  }
  return null
}

/** One sheet of paper at its real size, with up to four cards on it. */
export function PocketSheet({
  cards,
  template,
  paper,
  perPage,
  cutLines,
}: {
  cards: Card[]
  template: TemplateKey
  paper: Paper
  perPage: PerPage
  cutLines: boolean
}) {
  const page = PAPERS[paper]
  const { slots, marks } = sheetLayout(paper, perPage, cards.length)
  const bleed = bleedBackground(template)
  return (
    <div style={{ position: "relative", width: page.w, height: page.h, overflow: "hidden", background: "#FFFFFF" }}>
      {bleed &&
        cards.map((card, i) => (
          <div
            key={`bleed-${card.key}`}
            aria-hidden="true"
            style={{
              position: "absolute",
              left: slots[i].x - BLEED,
              top: slots[i].y - BLEED,
              width: CARD.w + 2 * BLEED,
              height: CARD.h + 2 * BLEED,
              background: bleed,
            }}
          />
        ))}
      {cards.map((card, i) => (
        <div key={card.key} data-pocket-card style={{ position: "absolute", left: slots[i].x, top: slots[i].y, width: CARD.w, height: CARD.h }}>
          <PocketCard card={card} template={template} />
        </div>
      ))}
      {cutLines && (
        <div aria-hidden="true" data-cut-lines>
          {marks.map((m, i) => (
            <div key={i} style={{ position: "absolute", left: m.x, top: m.y, width: m.w, height: m.h, background: "#000000" }} />
          ))}
        </div>
      )}
    </div>
  )
}
