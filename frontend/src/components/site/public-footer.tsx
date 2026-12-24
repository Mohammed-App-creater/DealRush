import Link from "next/link";
import { Logo } from "@/components/app/logo";

export function PublicFooter() {
  return (
    <footer className="border-t border-border bg-card">
      <div className="mx-auto grid w-full max-w-7xl gap-8 px-4 py-10 sm:px-6 md:grid-cols-[1.4fr_1fr_1fr] lg:px-8">
        <div>
          <Logo />
          <p className="mt-3 max-w-sm text-sm leading-relaxed text-muted-foreground">
            A freelance marketplace where price and delivery are settled in a negotiation room, and a contract exists only
            when both sides have accepted the same final offer.
          </p>
        </div>
        <nav aria-label="Marketplace">
          <h2 className="text-sm font-semibold text-foreground">Marketplace</h2>
          <ul className="mt-3 flex flex-col gap-2 text-sm text-muted-foreground">
            <li><Link className="hover:text-primary hover:underline" href="/projects">Browse projects</Link></li>
            <li><Link className="hover:text-primary hover:underline" href="/freelancers">Find freelancers</Link></li>
            <li><Link className="hover:text-primary hover:underline" href="/#how-it-works">How it works</Link></li>
          </ul>
        </nav>
        <nav aria-label="Account">
          <h2 className="text-sm font-semibold text-foreground">Account</h2>
          <ul className="mt-3 flex flex-col gap-2 text-sm text-muted-foreground">
            <li><Link className="hover:text-primary hover:underline" href="/login">Log in</Link></li>
            <li><Link className="hover:text-primary hover:underline" href="/register">Create an account</Link></li>
          </ul>
        </nav>
      </div>
      <div className="border-t border-border">
        <p className="mx-auto w-full max-w-7xl px-4 py-4 text-xs leading-relaxed text-muted-foreground sm:px-6 lg:px-8">
          DealRush records agreements and milestones. It does not move money: payment happens between the two parties.
        </p>
      </div>
    </footer>
  );
}
