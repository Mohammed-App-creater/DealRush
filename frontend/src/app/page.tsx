import { ArrowRight, CheckCircle2, FileText, Handshake, Megaphone, MessagesSquare, Repeat, ShieldCheck, Timer, Users } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { AuthErrorNotice } from "@/components/site/auth-error-notice";
import { LandingCta } from "@/components/site/landing-cta";
import { CategoryGrid, FeaturedProjects, StatsStrip } from "@/components/site/live-sections";
import { NegotiationDemo } from "@/components/site/negotiation-demo";
import { PublicFooter } from "@/components/site/public-footer";
import { PublicHeader } from "@/components/site/public-header";

const STEPS = [
  { icon: Megaphone, title: "Publish the project", body: "Describe the work, set a budget range, a deadline and the skills you need. Save a draft or open it to the marketplace." },
  { icon: FileText, title: "Freelancers compete", body: "Each freelancer sends one proposal with a price, delivery time and a cover letter. Compare them side by side." },
  { icon: MessagesSquare, title: "Negotiate in a room", body: "Invite a freelancer into a live room. Trade messages and counteroffers until the numbers work for both of you." },
  { icon: Handshake, title: "Both accept, contract starts", body: "One side marks an offer as final. When the other accepts it, the contract and its three milestones are created." },
];

const RULES = [
  { icon: Repeat, title: "One live offer at a time", body: "A new offer replaces the pending one, so there is never doubt about which number is on the table." },
  { icon: CheckCircle2, title: "Only a final offer can be accepted", body: "Counteroffers are answered with another offer or a rejection. Nobody is bound by a number that was still moving." },
  { icon: ShieldCheck, title: "Two explicit acceptances", body: "Even when a client accepts a proposal outright, the freelancer still confirms. A contract always has both." },
  { icon: Timer, title: "Rooms have a clock", body: "A negotiation stays open for a limited time. If it runs out, the proposal goes back to the pile unchanged." },
];

export default function LandingPage() {
  return (
    <div className="flex min-h-dvh flex-col">
      <PublicHeader />
      <main id="main" tabIndex={-1} className="flex-1 outline-none">
        <Suspense>
          <AuthErrorNotice />
        </Suspense>
        {/* Hero */}
        <section className="relative overflow-hidden">
          <div aria-hidden className="pointer-events-none absolute -top-40 right-[-10%] size-[36rem] rounded-full bg-[radial-gradient(closest-side,rgb(124_58_237/0.16),transparent)]" />
          <div className="mx-auto grid w-full max-w-7xl items-center gap-12 px-4 pb-16 pt-12 sm:px-6 lg:grid-cols-[1.05fr_1fr] lg:gap-10 lg:px-8 lg:pb-24 lg:pt-20">
            <div className="min-w-0">
              <p className="inline-flex items-center gap-2 rounded-full bg-card px-3 py-1.5 text-xs font-semibold text-primary shadow-panel ring-1 ring-border">
                <Handshake aria-hidden className="size-3.5" />
                The freelance marketplace with a negotiation room
              </p>
              <h1 className="mt-5 text-4xl font-extrabold leading-[1.08] tracking-tight text-foreground sm:text-5xl lg:text-[3.5rem]">
                Agree on the price <span className="text-brand">before</span> the work starts.
              </h1>
              <p className="mt-5 max-w-xl text-base leading-relaxed text-muted-foreground sm:text-lg">
                Clients publish projects and freelancers compete with proposals. Then both sides settle price and delivery
                in a live room, offer by offer. A contract is created only when you have both accepted the same final offer.
              </p>
              <div className="mt-8">
                <LandingCta />
              </div>
              <p className="mt-4 text-sm text-muted-foreground">
                Freelancer?{" "}
                <Link href="/register" className="font-semibold text-primary underline-offset-4 hover:underline">
                  Create a profile and send your first proposal
                </Link>
              </p>
            </div>
            <NegotiationDemo className="mx-auto w-full min-w-0 max-w-xl lg:max-w-none" />
          </div>
        </section>

        <StatsStrip />

        {/* How it works */}
        <section id="how-it-works" aria-labelledby="how-title" className="mx-auto w-full max-w-7xl px-4 py-16 sm:px-6 lg:px-8 lg:py-24">
          <div className="max-w-2xl">
            <p className="text-sm font-semibold text-primary">How it works</p>
            <h2 id="how-title" className="mt-2 text-3xl font-extrabold tracking-tight text-foreground sm:text-4xl">From brief to signed terms in four steps</h2>
          </div>
          <ol className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {STEPS.map((step, index) => (
              <li key={step.title} className="panel relative flex flex-col gap-3 p-6">
                <div className="flex items-center justify-between">
                  <span aria-hidden className="grid size-11 place-items-center rounded-xl bg-primary text-white">
                    <step.icon className="size-5" />
                  </span>
                  <span aria-hidden className="tabular text-3xl font-extrabold text-secondary">{`0${index + 1}`}</span>
                </div>
                <h3 className="text-base font-bold text-foreground">
                  <span className="sr-only">Step {index + 1}: </span>
                  {step.title}
                </h3>
                <p className="text-sm leading-relaxed text-muted-foreground">{step.body}</p>
              </li>
            ))}
          </ol>
        </section>

        {/* Two sides */}
        <section aria-labelledby="sides-title" className="mx-auto w-full max-w-7xl px-4 sm:px-6 lg:px-8">
          <h2 id="sides-title" className="sr-only">For clients and for freelancers</h2>
          <div className="grid gap-4 lg:grid-cols-2">
            <div className="relative overflow-hidden rounded-3xl bg-brand p-8 text-white shadow-brand sm:p-10">
              <span aria-hidden className="pointer-events-none absolute -right-16 -top-16 size-56 rounded-full bg-white/10" />
              <p className="text-sm font-semibold text-white/90">For clients</p>
              <h3 className="mt-2 text-2xl font-extrabold tracking-tight">Stop guessing what a project should cost</h3>
              <ul className="mt-5 flex flex-col gap-3 text-sm leading-relaxed text-white/95">
                <li className="flex gap-2.5"><CheckCircle2 aria-hidden className="mt-0.5 size-4 shrink-0" /> See every proposal for a project in one comparison, sorted by price or delivery.</li>
                <li className="flex gap-2.5"><CheckCircle2 aria-hidden className="mt-0.5 size-4 shrink-0" /> Negotiate with several freelancers at once. The first agreement closes the others.</li>
                <li className="flex gap-2.5"><CheckCircle2 aria-hidden className="mt-0.5 size-4 shrink-0" /> Approve work milestone by milestone once the contract is running.</li>
              </ul>
              <Link href="/register" className="mt-7 inline-flex h-11 items-center gap-2 rounded-lg bg-white px-5 text-sm font-semibold text-primary transition-colors hover:bg-white/90">
                Start as a client <ArrowRight aria-hidden className="size-4" />
              </Link>
            </div>
            <div className="panel rounded-3xl p-8 sm:p-10">
              <p className="text-sm font-semibold text-primary">For freelancers</p>
              <h3 className="mt-2 text-2xl font-extrabold tracking-tight text-foreground">Win work on terms you chose</h3>
              <ul className="mt-5 flex flex-col gap-3 text-sm leading-relaxed text-muted-foreground">
                <li className="flex gap-2.5"><CheckCircle2 aria-hidden className="mt-0.5 size-4 shrink-0 text-primary" /> Browse open projects by category, budget and the skills you list on your profile.</li>
                <li className="flex gap-2.5"><CheckCircle2 aria-hidden className="mt-0.5 size-4 shrink-0 text-primary" /> Counter a low number with your own instead of walking away from the project.</li>
                <li className="flex gap-2.5"><CheckCircle2 aria-hidden className="mt-0.5 size-4 shrink-0 text-primary" /> Nothing is binding until you accept the final offer yourself.</li>
              </ul>
              <Link href="/projects" className="mt-7 inline-flex h-11 items-center gap-2 rounded-lg bg-secondary px-5 text-sm font-semibold text-secondary-foreground transition-colors hover:bg-accent">
                <Users aria-hidden className="size-4" /> See open projects
              </Link>
            </div>
          </div>
        </section>

        {/* Featured */}
        <section aria-labelledby="featured-title" className="mx-auto w-full max-w-7xl px-4 py-16 sm:px-6 lg:px-8 lg:py-24">
          <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="text-sm font-semibold text-primary">Open right now</p>
              <h2 id="featured-title" className="mt-2 text-3xl font-extrabold tracking-tight text-foreground sm:text-4xl">Projects waiting for an offer</h2>
            </div>
            <Link href="/projects" className="inline-flex items-center gap-1.5 text-sm font-semibold text-primary underline-offset-4 hover:underline">
              View all projects <ArrowRight aria-hidden className="size-4" />
            </Link>
          </div>
          <FeaturedProjects />

          <h2 className="mb-5 mt-14 text-xl font-extrabold tracking-tight text-foreground">Browse by category</h2>
          <CategoryGrid />
        </section>

        {/* Rules */}
        <section aria-labelledby="rules-title" className="border-y border-border bg-card">
          <div className="mx-auto grid w-full max-w-7xl gap-10 px-4 py-16 sm:px-6 lg:grid-cols-[1fr_1.6fr] lg:px-8 lg:py-20">
            <div>
              <p className="text-sm font-semibold text-primary">Rules of the room</p>
              <h2 id="rules-title" className="mt-2 text-3xl font-extrabold tracking-tight text-foreground sm:text-4xl">Negotiation that stays fair for both sides</h2>
              <p className="mt-4 text-sm leading-relaxed text-muted-foreground">
                The room enforces the same rules for everyone, on the server. Neither party can change them mid-deal.
              </p>
            </div>
            <ul className="grid gap-x-8 gap-y-7 sm:grid-cols-2">
              {RULES.map((rule) => (
                <li key={rule.title} className="flex gap-4">
                  <span aria-hidden className="grid size-10 shrink-0 place-items-center rounded-xl bg-secondary text-primary">
                    <rule.icon className="size-5" />
                  </span>
                  <div>
                    <h3 className="text-sm font-bold text-foreground">{rule.title}</h3>
                    <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{rule.body}</p>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* Closing CTA */}
        <section aria-labelledby="cta-title" className="mx-auto w-full max-w-7xl px-4 py-16 sm:px-6 lg:px-8 lg:py-20">
          <div className="relative overflow-hidden rounded-3xl bg-brand px-6 py-12 text-white shadow-brand sm:px-12 sm:py-14">
            <span aria-hidden className="pointer-events-none absolute -bottom-24 -left-10 size-72 rounded-full bg-white/10" />
            <span aria-hidden className="pointer-events-none absolute -right-10 -top-24 size-72 rounded-full bg-white/10" />
            <div className="relative flex flex-col gap-8 lg:flex-row lg:items-center lg:justify-between">
              <div className="max-w-xl">
                <h2 id="cta-title" className="text-3xl font-extrabold tracking-tight sm:text-4xl">Put your first offer on the table</h2>
                <p className="mt-3 text-base leading-relaxed text-white/95">
                  Creating an account takes a minute. Choose whether you hire or deliver, and you are in the marketplace.
                </p>
              </div>
              <LandingCta tone="onBrand" />
            </div>
          </div>
        </section>
      </main>
      <PublicFooter />
    </div>
  );
}
