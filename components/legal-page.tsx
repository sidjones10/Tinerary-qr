import Link from "next/link"
import { AppHeader } from "@/components/app-header"
import { inlinePieces, showWhatChanged, type LegalBlock, type LegalDoc } from "@/lib/legal/types"

function Inline({ text }: { text: string }) {
  return (
    <>
      {inlinePieces(text).map((piece, i) => {
        if (piece.href) {
          const cls = "font-semibold text-brand-ink underline underline-offset-4"
          return piece.href.startsWith("/") ? (
            <Link key={i} href={piece.href} className={cls}>
              {piece.text}
            </Link>
          ) : (
            <a key={i} href={piece.href} className={cls}>
              {piece.text}
            </a>
          )
        }
        return piece.bold ? <strong key={i}>{piece.text}</strong> : <span key={i}>{piece.text}</span>
      })}
    </>
  )
}

function Block({ block }: { block: LegalBlock }) {
  if ("p" in block) {
    return (
      <p className="mb-4">
        <Inline text={block.p} />
      </p>
    )
  }
  if ("h" in block) {
    return <h3 className="brand-heading brand-text-subheading mb-2 mt-5">{block.h}</h3>
  }
  if ("list" in block) {
    return (
      <ul className="mb-4 list-disc space-y-1 pl-5">
        {block.list.map((item, i) => (
          <li key={i}>
            <Inline text={item} />
          </li>
        ))}
      </ul>
    )
  }
  return (
    <div className="mb-4 overflow-x-auto">
      <table className="min-w-full border-collapse border border-brand-line text-left text-sm">
        <thead>
          <tr className="bg-brand-tint">
            {block.table.head.map((cell, i) => (
              <th key={i} scope="col" className="border border-brand-line px-2 py-2 align-top sm:px-3">
                {cell}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {block.table.rows.map((row, r) => (
            <tr key={r}>
              {row.map((cell, c) => (
                <td key={c} className="border border-brand-line px-2 py-2 align-top sm:px-3">
                  <Inline text={cell} />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

/** Story 104: the terms and the privacy page, drawn from lib/legal. */
export function LegalPage({ doc, now = new Date() }: { doc: LegalDoc; now?: Date }) {
  const changed = doc.changed.length > 0 && showWhatChanged(doc.effectiveIso, now)
  return (
    <div className="brand-page min-h-screen !bg-[var(--brand-tint)]">
      <AppHeader />
      <main className="container mx-auto max-w-3xl px-2 py-6 sm:px-4 sm:py-8">
        <article className="brand-card-flat max-w-none break-words p-4 md:p-8">
          <h1 className="brand-heading brand-text-title mb-2">{doc.title}</h1>
          <p className="mb-6 text-brand-muted">effective {doc.effective}</p>

          {doc.topLine && <p className="mb-6 text-lg font-semibold text-brand-ink">{doc.topLine}</p>}

          {changed && (
            <section aria-labelledby="what-changed" className="mb-8 rounded-[18px] border border-brand-line bg-brand-tint p-3 sm:p-4">
              <h2 id="what-changed" className="brand-heading brand-text-subheading mb-2">
                what changed
              </h2>
              <ul className="list-disc space-y-1 pl-5">
                {doc.changed.map((line, i) => (
                  <li key={i}>{line}</li>
                ))}
              </ul>
            </section>
          )}

          {doc.sections.map((section) => (
            <section key={section.id} id={section.id} aria-labelledby={`${section.id}-title`} className="mb-8 scroll-mt-24">
              <h2 id={`${section.id}-title`} className="brand-heading brand-text-heading mb-3">
                {section.title}
              </h2>
              {section.blocks.map((block, i) => (
                <Block key={i} block={block} />
              ))}
            </section>
          ))}

          <p className="mt-8 text-sm text-brand-muted">version {doc.version}</p>
        </article>
      </main>
    </div>
  )
}
