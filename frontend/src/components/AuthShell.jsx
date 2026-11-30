import { Link } from 'react-router-dom';
import { Store, ShieldCheck } from 'lucide-react';

// Two-panel layout shared by every sign-in related page (login, register, verify, forgot/reset password...)
export default function AuthShell({ badge = 'Thapar Students Only', headline, blurb, title, subtitle, children, footer }) {
  return (
    <main className="flex min-h-screen items-center justify-center bg-[#F5F5F2] px-4 py-10 font-sans text-[#111111] sm:px-6">
      <section className="grid w-full max-w-4xl overflow-hidden rounded-4xl border border-[#E8E8E8] bg-white shadow-2xl md:min-h-[560px] md:grid-cols-[0.9fr_1.1fr]">
        <aside className="relative flex min-h-[260px] flex-col justify-between overflow-hidden bg-[#0638C9] p-8 text-white sm:p-10 md:min-h-full bg-grid-white">
          <Link to="/" className="flex items-center gap-2.5 transition-transform hover:scale-[1.02]">
            <div className="grid h-10 w-10 place-items-center rounded-2xl bg-[#B7FF00] text-[#111111] shadow-md">
              <Store className="h-5 w-5 stroke-[2.4]" aria-hidden="true" />
            </div>
            <span className="font-display tracking-tight text-xl text-white">
              CAMPUS<span className="text-[#B7FF00]">KART</span>
            </span>
          </Link>

          <div className="relative z-10 py-6">
            <div className="mb-4 inline-flex items-center gap-2 rounded-full bg-[#B7FF00] px-3.5 py-1 text-xs font-heading font-extrabold uppercase tracking-wider text-[#111111] shadow-sticker-sm">
              <ShieldCheck className="h-3.5 w-3.5" />
              <span>{badge}</span>
            </div>
            <h1 className="font-display uppercase text-3xl sm:text-4xl font-black leading-tight text-white">{headline}</h1>
            {blurb && <p className="mt-4 text-xs leading-relaxed text-blue-100 sm:text-sm">{blurb}</p>}
          </div>

          <div className="text-[11px] font-heading font-bold uppercase tracking-wider text-blue-200/70 border-t border-white/15 pt-4">
            Campus marketplace &bull; Thapar community only
          </div>
        </aside>

        <div className="flex flex-col justify-between bg-white p-7 sm:p-10 md:p-12">
          <div>
            <div className="mb-6">
              <h2 className="text-2xl font-heading font-black text-[#111111]">{title}</h2>
              {subtitle && <p className="mt-1 text-xs text-[#62666F]">{subtitle}</p>}
            </div>
            {children}
          </div>
          {footer && <div className="mt-6 pt-4 border-t border-[#E8E8E8] text-center text-xs text-[#62666F]">{footer}</div>}
        </div>
      </section>
    </main>
  );
}

export const footerLinkClass = 'font-heading font-bold text-[#0638C9] hover:underline uppercase tracking-wider';
