import { useEffect, useRef, type ReactNode } from 'react'

/** Blatt von unten mit beliebigem Inhalt (scrollt, wenn es länger wird). */
export function Sheet({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = ref.current
    if (!d) return
    if (open && !d.open) d.showModal()
    if (!open && d.open) d.close()
  }, [open])
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault()
        onClose()
      }}
      onClick={(e) => e.target === ref.current && onClose()}
      className="mx-auto mt-auto mb-0 max-h-[92dvh] w-full max-w-xl overflow-hidden rounded-t-3xl border border-white/10 bg-felt-850 p-0 text-cream-100 shadow-[0_-20px_60px_-20px_rgb(0_0_0/0.9)] backdrop:bg-felt-950/70 open:flex open:flex-col open:animate-[enter_0.3s_var(--ease-out-expo)]"
    >
      <div className="flex shrink-0 items-center justify-between gap-3 px-5 pt-3 pb-2">
        <span aria-hidden="true" className="absolute left-1/2 top-2 h-1 w-10 -translate-x-1/2 rounded-full bg-white/20" />
        <h2 className="pt-3 font-display text-2xl font-extrabold text-cream-50">{title}</h2>
        <button type="button" className="mt-3 min-h-11 rounded-xl px-3 text-sm font-semibold text-cream-300 hover:text-cream-50" onClick={onClose}>
          Fertig
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pt-2 pb-[max(1.25rem,env(safe-area-inset-bottom))]">{children}</div>
    </dialog>
  )
}
