"""Demo data: `python -m app.seed`. Does nothing unless SEED_DEMO_DATA=true.

Ids are derived from names, and rows are inserted only when missing, so running it again never duplicates anything or
overwrites what somebody did in the demo. A second run only moves the clocks of demo negotiations and open projects
forward, so the demo does not go stale. Everybody here is fictional.
"""
# ruff: noqa: E501
import asyncio
import logging
import uuid
from datetime import UTC, datetime, timedelta
from decimal import Decimal

from sqlalchemy import select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.core import cache
from app.core.config import get_settings
from app.core.db import SessionLocal, engine
from app.core.redis import redis_client
from app.models import (
    AuditLog,
    ClientProfile,
    Contract,
    ContractStatus,
    FreelancerProfile,
    Milestone,
    MilestoneStatus,
    Negotiation,
    NegotiationMessage,
    NegotiationStatus,
    Notification,
    Offer,
    OfferStatus,
    Project,
    ProjectStatus,
    Proposal,
    ProposalStatus,
    Report,
    ReportStatus,
    Skill,
    User,
    freelancer_skills,
    project_skills,
)
from app.services.contracts import build_milestones

log = logging.getLogger("app.seed")
NAMESPACE = uuid.UUID("6f1c1f0e-6a0b-4b52-9a53-0c6f0f3d5e11")
ACTIVE_FOR = timedelta(days=6)

SKILLS = {
    "react": "React", "nextjs": "Next.js", "typescript": "TypeScript", "nodejs": "Node.js", "python": "Python",
    "fastapi": "FastAPI", "postgresql": "PostgreSQL", "graphql": "GraphQL", "flutter": "Flutter", "swift": "Swift",
    "kotlin": "Kotlin", "react-native": "React Native", "figma": "Figma", "design-systems": "Design Systems",
    "user-research": "User Research", "machine-learning": "Machine Learning", "data-engineering": "Data Engineering",
    "dbt": "dbt", "docker": "Docker", "kubernetes": "Kubernetes", "terraform": "Terraform", "aws": "AWS",
    "copywriting": "Copywriting", "seo": "SEO", "content-strategy": "Content Strategy",
}

# key: (id suffix or None, name, email, role, joined days ago)
USERS = {
    "maya": ("001", "Maya Bennett", "client@dealrush.dev", "client", 230),
    "oscar": ("002", "Oscar Lind", "client2@dealrush.dev", "client", 201),
    "liam": ("011", "Liam Justin", "freelancer@dealrush.dev", "freelancer", 224),
    "amara": ("012", "Amara Osei", "freelancer2@dealrush.dev", "freelancer", 212),
    "kenji": ("013", "Kenji Mori", "freelancer3@dealrush.dev", "freelancer", 190),
    "rosa": ("099", "Rosa Almeida", "admin@dealrush.dev", "admin", 240),
    "priya": (None, "Priya Raman", "priya@example.com", "client", 160),
    "tomas": (None, "Tomas Novak", "tomas@example.com", "client", 95),
    "hanna": (None, "Hanna Virtanen", "hanna@example.com", "client", 6),
    "diego": (None, "Diego Fuentes", "diego@example.com", "client", 3),
    "sofia": (None, "Sofia Marchetti", "sofia@example.com", "freelancer", 175),
    "noah": (None, "Noah Adeyemi", "noah@example.com", "freelancer", 150),
    "ines": (None, "Ines Carvalho", "ines@example.com", "freelancer", 121),
    "ravi": (None, "Ravi Deshmukh", "ravi@example.com", "freelancer", 88),
    "elena": (None, "Elena Petrova", "elena@example.com", "freelancer", 40),
    "marcus": (None, "Marcus Hale", "marcus@example.com", "freelancer", 5),
    "yuki": (None, "Yuki Tanabe", "yuki@example.com", "freelancer", 4),
    "zara": (None, "Zara Malik", "zara@example.com", "freelancer", 1),
}

COMPANIES = {
    "maya": ("Fernway Goods", "Sustainable home products, sold online and in twelve shops.", "Portland, US"),
    "oscar": ("Nordhamn Logistics", "Freight planning for small Nordic exporters.", "Gothenburg, SE"),
    "priya": ("Lumen Clinics", "Physiotherapy clinics with a digital front door.", "Bengaluru, IN"),
    "tomas": ("Kolo Rentals", "Bike rental across six Czech cities.", "Brno, CZ"),
    "hanna": ("Saari Press", "Independent publisher of field guides.", "Turku, FI"),
    "diego": ("Mercado Vivo", "Farm-to-table marketplace.", "Valencia, ES"),
}

FREELANCERS = {
    "liam": ("Full-stack engineer for marketplaces and dashboards", 85, "Dublin, IE", "react nextjs typescript nodejs postgresql"),
    "amara": ("Product designer who ships design systems", 78, "Accra, GH", "figma design-systems user-research"),
    "kenji": ("Backend and data engineer, Python first", 92, "Osaka, JP", "python fastapi postgresql data-engineering dbt"),
    "sofia": ("Mobile developer, Flutter and native", 74, "Bologna, IT", "flutter swift kotlin"),
    "noah": ("Cloud engineer: Kubernetes, Terraform, calm on-call", 95, "Lagos, NG", "docker kubernetes terraform aws"),
    "ines": ("Conversion copywriter and content strategist", 58, "Porto, PT", "copywriting seo content-strategy"),
    "ravi": ("Machine learning engineer for forecasting and search", 88, "Pune, IN", "python machine-learning data-engineering"),
    "elena": ("Front-end developer with an eye for motion", 66, "Sofia, BG", "react typescript figma"),
    "marcus": ("React Native developer", 62, "Leeds, UK", "react-native typescript"),
    "yuki": ("UX researcher and interface designer", 70, "Kyoto, JP", "user-research figma"),
    "zara": ("Technical writer and SEO specialist", 48, "Lahore, PK", "copywriting seo"),
}

# key: (client, category, title, summary, detail, min, max, deadline in days, status, created days ago, skills)
PROJECTS = {
    "storefront": ("maya", "web_development", "Rebuild our online store on Next.js",
        "Replace an ageing storefront with a fast, accessible Next.js shop backed by our existing inventory API.",
        "Our current shop takes six seconds to load on a phone. We need product listing, search, basket and checkout hand-off, with a content area our team can edit.",
        4000, 7500, 45, "open", 9, "nextjs react typescript"),
    "brand-system": ("maya", "ui_ux_design", "Design system for web and print",
        "One set of tokens, components and guidelines that our web shop, packaging and shop displays can share.",
        "We have a logo and a colour palette but no rules. Deliver a Figma library, documented components and a short handover workshop.",
        2500, 4800, 38, "open", 7, "figma design-systems"),
    "demand-forecast": ("maya", "data_ai", "Weekly demand forecast for 300 products",
        "Predict what each shop needs next week, using three years of sales history.",
        "Data lives in PostgreSQL. We want a scheduled job, a simple accuracy report and documentation so our analyst can maintain it.",
        3500, 6000, 60, "open", 4, "python machine-learning postgresql"),
    "loyalty-draft": ("maya", "mobile_apps", "Loyalty card app",
        "A small app where regular customers collect stamps and redeem rewards in our shops.",
        "Still collecting requirements. The first version needs sign-in, a stamp card with a code to scan and a rewards list.",
        5000, 9000, 90, "draft", 2, "flutter"),
    "shipment-portal": ("oscar", "web_development", "Shipment tracking portal for customers",
        "A portal where exporters follow their freight, download documents and message our planners.",
        "We have an internal REST API with everything needed. Build the customer-facing portal with accounts, a shipment list, a timeline and document downloads.",
        6000, 11000, 70, "open", 12, "react nodejs postgresql"),
    "rate-api": ("oscar", "web_development", "Freight rate calculation API",
        "Turn our rate spreadsheets into a documented, tested API.",
        "Twelve spreadsheets describe rates by lane, weight and season. We need an import, an endpoint that quotes a price and tests against known quotes.",
        3000, 5200, 40, "open", 5, "python fastapi postgresql"),
    "cluster-migration": ("oscar", "devops_cloud", "Move five services to Kubernetes",
        "Containerise and migrate five internal services with no more than ten minutes of downtime each.",
        "Services currently run on two virtual machines. Deliver Terraform, manifests, dashboards, alerts and a runbook our team can follow.",
        7000, 12000, 55, "open", 15, "kubernetes terraform docker"),
    "booking-app": ("priya", "mobile_apps", "Appointment booking app for clinics",
        "Patients book, move and cancel physiotherapy appointments from their phone.",
        "The scheduling API exists. We need an iOS and Android app with sign-in, calendar, reminders and accessible forms.",
        8000, 14000, 80, "open", 11, "flutter kotlin swift"),
    "clinic-copy": ("priya", "writing_marketing", "Plain-language website copy for 14 pages",
        "Rewrite our clinic website so patients understand what we do and what to expect.",
        "Fourteen pages, all currently written by clinicians. We will provide interviews and fact-check every page.",
        900, 1800, 25, "open", 3, "copywriting content-strategy"),
    "fleet-dashboard": ("tomas", "data_ai", "Fleet utilisation dashboard",
        "Show where our bikes are, which stand idle and where to move them each morning.",
        "GPS and rental events arrive in a queue. Build the pipeline, the models and a dashboard for six city managers.",
        5500, 9500, 65, "open", 8, "data-engineering dbt python"),
    "rental-ux": ("tomas", "ui_ux_design", "Fix the drop-off in our rental checkout",
        "Four in ten people abandon checkout. Find out why and design something better.",
        "Run eight remote interviews, review analytics and deliver a tested prototype for the checkout flow.",
        2200, 3900, 30, "open", 6, "user-research figma"),
    "field-guide-site": ("hanna", "web_development", "Companion website for a birdwatching guide",
        "Species pages with audio, maps and a seasonal checklist to go with our spring title.",
        "Around 240 species. Content is ready in a structured export. The site must work well offline in the field.",
        2800, 5000, 50, "open", 5, "nextjs typescript"),
    "seo-harvest": ("diego", "writing_marketing", "Seasonal produce articles with an SEO plan",
        "Twenty articles about seasonal produce plus a plan that says which to write next.",
        "We know farming, not search. Bring keyword research, an editorial calendar and twenty edited articles.",
        1500, 2800, 42, "open", 2, "seo copywriting"),
    "market-infra": ("diego", "devops_cloud", "Set up staging and automated deployments",
        "We deploy by hand on Fridays. Help us stop.",
        "One web application and one database on AWS. Deliver a staging environment, a pipeline with tests, and rollback instructions.",
        2000, 3600, 28, "open", 1, "aws docker terraform"),
    # With contracts
    "wholesale": ("maya", "web_development", "Wholesale ordering area",
        "Let our 60 retail partners order at their own prices.",
        "Partner accounts, negotiated price lists, repeat orders and invoices exported to our accounting package.",
        5000, 8000, 30, "in_progress", 32, "react nodejs postgresql"),
    "packaging": ("maya", "ui_ux_design", "Packaging redesign for the kitchen range",
        "Nine recyclable boxes that look like one family.",
        "Concepts, dielines and print-ready files for nine products, working with our supplier's templates.",
        2400, 4200, 20, "in_progress", 41, "figma"),
    "customs-docs": ("oscar", "data_ai", "Extract data from customs documents",
        "Read 40 document layouts and turn them into structured records.",
        "Scanned documents in three languages. We need extraction, a confidence score and a review queue.",
        6500, 10500, 33, "in_progress", 36, "python machine-learning"),
    "clinic-cloud": ("priya", "devops_cloud", "Backups and disaster recovery plan",
        "Prove that we can restore every system within four hours.",
        "Automated backups, restore tests and a written plan our small team can rehearse.",
        3000, 5000, 18, "in_progress", 28, "aws terraform"),
    "gift-finder": ("maya", "web_development", "Gift finder for the holiday season",
        "Five questions that lead to three good gift ideas.",
        "An interactive finder embedded in the shop, with results that respect stock levels.",
        1800, 3200, 0, "completed", 170, "react typescript"),
    "stock-sync": ("maya", "web_development", "Inventory sync between shop and warehouse",
        "Stop selling things we do not have.",
        "A small service that keeps stock levels aligned every minute and reports conflicts.",
        2500, 4500, 0, "completed", 110, "nodejs postgresql"),
    "returns-portal": ("maya", "web_development", "Self-service returns portal",
        "Customers create a return label without writing to us.",
        "Order lookup, reasons, label creation and a small overview for our support team.",
        2600, 4400, 0, "completed", 75, "nextjs typescript"),
    "planner-tool": ("oscar", "web_development", "Route planning board",
        "Drag-and-drop planning for 30 trucks a day.",
        "Replace a whiteboard with a shared board that updates live for four planners.",
        4200, 7000, 0, "completed", 142, "react nodejs"),
    "driver-forms": ("oscar", "mobile_apps", "Driver checklist app",
        "Daily vehicle checks on a phone instead of on paper.",
        "Checklists, photos, signatures and a daily summary for the depot.",
        3000, 5200, 0, "completed", 62, "react-native typescript"),
    "patient-intake": ("priya", "web_development", "Digital patient intake forms",
        "Replace the clipboard in the waiting room.",
        "Accessible multi-step forms that work on a tablet, with validation and export.",
        2800, 4600, 0, "completed", 38, "react typescript"),
    "kolo-brand": ("tomas", "ui_ux_design", "Signage and icon set for rental stations",
        "Icons that work for a visitor who speaks no Czech.",
        "Thirty icons, station signs and a short usage guide.",
        1500, 2700, 0, "completed", 90, "figma design-systems"),
    "old-blog": ("tomas", "writing_marketing", "Cycling route articles",
        "Ten articles about day trips by bike.",
        "Cancelled because we decided to write them ourselves.",
        800, 1400, 20, "cancelled", 50, "copywriting"),
    "removed-listing": ("tomas", "writing_marketing", "Write five-star reviews for our shop",
        "Post positive reviews on several sites.",
        "Removed by an administrator: paid fake reviews are not allowed on DealRush.",
        500, 900, 15, "removed", 14, "copywriting"),
}

# (project, freelancer, price, delivery days, sent days ago, status)
PROPOSALS = [
    ("storefront", "liam", 6200, 35, 6, "negotiating"), ("storefront", "elena", 5400, 42, 5, "submitted"),
    ("storefront", "marcus", 4900, 50, 3, "submitted"), ("storefront", "kenji", 7100, 30, 1, "submitted"),
    ("brand-system", "amara", 3900, 28, 5, "negotiating"), ("brand-system", "yuki", 3300, 30, 3, "submitted"),
    ("brand-system", "elena", 2900, 35, 2, "submitted"),
    ("demand-forecast", "kenji", 5200, 40, 3, "submitted"), ("demand-forecast", "ravi", 4700, 45, 1, "submitted"),
    ("demand-forecast", "liam", 5600, 45, 0, "submitted"),
    ("shipment-portal", "liam", 9200, 60, 8, "negotiating"), ("shipment-portal", "elena", 7800, 65, 7, "submitted"),
    ("rate-api", "kenji", 4300, 30, 4, "submitted"), ("rate-api", "ravi", 3900, 35, 2, "submitted"),
    ("cluster-migration", "noah", 10500, 45, 11, "negotiating"),
    ("booking-app", "sofia", 12000, 70, 9, "submitted"), ("booking-app", "marcus", 9800, 75, 4, "submitted"),
    ("clinic-copy", "ines", 1400, 18, 2, "submitted"), ("clinic-copy", "zara", 1100, 21, 1, "submitted"),
    ("fleet-dashboard", "ravi", 7900, 50, 6, "submitted"), ("fleet-dashboard", "kenji", 8600, 45, 5, "submitted"),
    ("rental-ux", "yuki", 2900, 24, 4, "submitted"), ("rental-ux", "amara", 3400, 21, 3, "submitted"),
    ("field-guide-site", "liam", 4400, 38, 2, "submitted"), ("field-guide-site", "elena", 3600, 40, 1, "withdrawn"),
    ("seo-harvest", "zara", 1900, 35, 1, "submitted"), ("seo-harvest", "ines", 2400, 30, 1, "submitted"),
    ("wholesale", "elena", 5900, 50, 29, "rejected"), ("customs-docs", "kenji", 9900, 40, 30, "rejected"),
    ("old-blog", "ines", 1100, 20, 46, "rejected"), ("gift-finder", "elena", 2900, 25, 165, "rejected"),
]

# Contracts. completed: whole months ago the money was earned; active: (milestone statuses, contract status, started days ago)
COMPLETED = [
    ("gift-finder", "liam", 2600, 24, 5), ("planner-tool", "liam", 6100, 30, 4), ("stock-sync", "liam", 3900, 28, 3),
    ("returns-portal", "liam", 3700, 25, 2), ("driver-forms", "liam", 4600, 30, 1), ("patient-intake", "liam", 4200, 22, 0),
    ("kolo-brand", "amara", 2300, 20, 2),
]
RUNNING = [
    ("wholesale", "liam", 6800, 45, ("approved", "submitted", "pending"), "active", 24),
    ("packaging", "amara", 3600, 40, ("approved", "approved", "approved"), "submitted", 34),
    ("customs-docs", "ravi", 8900, 50, ("approved", "pending", "pending"), "active", 27),
    ("clinic-cloud", "noah", 4400, 25, ("approved", "approved", "pending"), "active", 23),
]

# Rooms still open: offers are (sender, amount, days, note, is_final, hours ago), messages (sender, text, hours ago)
ROOMS = [
    ("storefront", "liam",
        [("maya", 5500, 30, "Could you meet us at this price if we handle the content migration?", False, 40),
         ("liam", 5900, 32, "Fair if content is on your side. This includes an accessibility audit.", False, 26),
         ("maya", 5750, 32, "Close. We would like two weeks of support after launch.", False, 5)],
        [("maya", "Hi Liam, your proposal was the clearest one we got. Do you have time to start in January?", 44),
         ("liam", "Thanks Maya. Yes, I can start in the second week. Is your inventory API documented?", 43),
         ("maya", "It is, and I can give you a sandbox key on day one. Our team can move the product texts too.", 41),
         ("liam", "That saves me about a week. I have put that into my counteroffer.", 26),
         ("maya", "Great. I added two weeks of support to the terms, tell me if that works for you.", 5)]),
    ("shipment-portal", "liam",
        [("oscar", 8400, 60, "Our ceiling for this phase.", False, 30),
         ("liam", 8800, 55, "Final offer: five days sooner, including document previews.", True, 9)],
        [("oscar", "Could the document previews be part of the first release?", 31),
         ("liam", "Yes, if we keep messaging to email notifications for now.", 28),
         ("oscar", "That is a good trade. Send me your final numbers.", 12)]),
    ("brand-system", "amara",
        [("amara", 3700, 26, "Includes the workshop and one round of print tests.", False, 8)],
        [("maya", "We love the system you built for the bike stations. Could print be covered as well?", 20),
         ("amara", "Absolutely. I would start from the packaging work we are already doing together.", 18)]),
    ("cluster-migration", "noah",
        [("oscar", 9500, 45, "Can we do four services now and one later?", False, 14)],
        [("noah", "Which service is the most sensitive to downtime?", 22),
         ("oscar", "The planning board. Everything else can be down at night.", 15)]),
]

# (user, type, title, body, link, hours ago, read)
NOTIFICATIONS = [
    ("maya", "new_proposal", "New proposal", "Liam Justin offered $5,600.00 in 45 days for Weekly demand forecast for 300 products.", "project:demand-forecast", 4, False),
    ("maya", "contract_update", "Work submitted", "Packaging redesign for the kitchen range is finished and waiting for your confirmation.", "contract:packaging", 7, False),
    ("maya", "counteroffer", "New counteroffer", "Amara Osei offers $3,700.00 in 26 days for Design system for web and print.", "negotiation:brand-system:amara", 8, False),
    ("maya", "contract_update", "Milestone ready for review", "Core delivery on Wholesale ordering area is ready for your review.", "contract:wholesale", 21, False),
    ("maya", "new_proposal", "New proposal", "Kenji Mori offered $7,100.00 in 30 days for Rebuild our online store on Next.js.", "project:storefront", 25, True),
    ("maya", "contract_created", "Contract created", "Wholesale ordering area: $6,800.00 in 45 days, agreed by both parties.", "contract:wholesale", 576, True),
    ("oscar", "final_offer", "Final offer", "Liam Justin offers $8,800.00 in 55 days for Shipment tracking portal for customers.", "negotiation:shipment-portal:liam", 9, False),
    ("oscar", "new_proposal", "New proposal", "Ravi Deshmukh offered $3,900.00 in 35 days for Freight rate calculation API.", "project:rate-api", 48, True),
    ("liam", "counteroffer", "New counteroffer", "Maya Bennett offers $5,750.00 in 32 days for Rebuild our online store on Next.js.", "negotiation:storefront:liam", 5, False),
    ("liam", "negotiation_message", "New message from Oscar Lind", "That is a good trade. Send me your final numbers.", "negotiation:shipment-portal:liam", 12, False),
    ("liam", "contract_update", "Milestone approved", "Kickoff and first draft on Wholesale ordering area was approved.", "contract:wholesale", 260, True),
    ("liam", "contract_update", "Contract completed", "Digital patient intake forms is complete. $4,200.00 recorded.", "contract:patient-intake", 300, True),
    ("liam", "contract_created", "Contract created", "Wholesale ordering area: $6,800.00 in 45 days, agreed by both parties.", "contract:wholesale", 576, True),
    ("amara", "negotiation_started", "Negotiation started", "Maya Bennett invited you to negotiate Design system for web and print.", "negotiation:brand-system:amara", 21, False),
    ("kenji", "proposal_rejected", "Project awarded", "Extract data from customs documents was awarded to another freelancer.", "project:customs-docs", 640, True),
]

# (actor, action, resource type, severity, detail, hours ago)
AUDIT = [
    ("rosa", "project.removed", "project", "warning", {"reason": "Paid fake reviews"}, 300),
    (None, "security.rate_limited", None, "warning", {"attempts": 11}, 31),
    (None, "auth.token_rejected", None, "warning", {"reason": "expired"}, 52),
    ("marcus", "security.access_denied", None, "warning", {"required_role": "admin"}, 70),
    (None, "security.login_throttled", None, "critical", {"attempts": 42}, 98),
    ("maya", "auth.login", None, "info", {}, 6), ("liam", "auth.login", None, "info", {}, 9),
    ("rosa", "auth.login", None, "info", {}, 2), ("oscar", "auth.login", None, "info", {}, 13),
    ("diego", "project.created", "project", "info", {}, 24), ("liam", "proposal.submitted", "proposal", "info", {}, 4),
    ("amara", "contract.submitted", "contract", "info", {}, 7), ("liam", "milestone.submitted", "contract", "info", {}, 21),
]

REPORTS = [
    ("removed-listing", "ines", "This asks freelancers to write fake reviews, which misleads shoppers.", "resolved", 13),
    ("seo-harvest", "elena", "The description looks copied from another marketplace. Please check who really posted it.", "open", 1),
]


def uid(*parts: str) -> uuid.UUID:
    return uuid.uuid5(NAMESPACE, ":".join(parts))


def user_id(key: str) -> uuid.UUID:
    suffix = USERS[key][0]
    return uuid.UUID(f"00000000-0000-4000-8000-000000000{suffix}") if suffix else uid("user", key)


async def put(db: AsyncSession, model, **values) -> bool:
    """Inserts unless the row, or one it would clash with, exists. True when inserted."""
    result = await db.execute(insert(model).values(**values).on_conflict_do_nothing())
    return result.rowcount == 1


async def seed(db: AsyncSession, now: datetime) -> None:
    def ago(**kw) -> datetime:
        return now - timedelta(**kw)

    for slug, name in SKILLS.items():
        await put(db, Skill, id=uid("skill", slug), name=name, slug=slug)
    # Read back: a skill may have been created elsewhere under its own id.
    skills = dict((await db.execute(select(Skill.slug, Skill.id))).all())

    for key, (_, name, email, role, joined) in USERS.items():
        await put(db, User, id=user_id(key), email=email, display_name=name, role=role, created_at=ago(days=joined, hours=3))
    for key, (company, bio, location) in COMPANIES.items():
        await put(db, ClientProfile, user_id=user_id(key), company_name=company, bio=bio, location=location)
    for key, (headline, rate, location, slugs) in FREELANCERS.items():
        bio = f"{headline}. I work in small steps, share progress every few days and put every agreement in writing."
        if await put(
            db, FreelancerProfile, user_id=user_id(key), headline=headline, bio=bio, hourly_rate=Decimal(rate), location=location
        ):
            for slug in slugs.split():
                await db.execute(insert(freelancer_skills).values(
                    profile_id=user_id(key), skill_id=skills[slug]).on_conflict_do_nothing())

    for key, (client, category, title, summary, detail, low, high, due, status, created, slugs) in PROJECTS.items():
        description = (
            f"{detail}\n\nWhat matters to us: clear communication, a short weekly update and work we can maintain ourselves. "
            "Tell us about something similar you have done and what you would do in the first week."
        )
        deadline = ago(days=created) + timedelta(days=40) if status == "completed" else now + timedelta(days=due)
        if await put(
            db, Project, id=uid("project", key), client_id=user_id(client), title=title, summary=summary,
            description=description, category=category, budget_min=Decimal(low), budget_max=Decimal(high), deadline=deadline,
            status=status, created_at=ago(days=created, hours=2),
        ):
            for slug in slugs.split():
                await db.execute(insert(project_skills).values(
                    project_id=uid("project", key), skill_id=skills[slug]).on_conflict_do_nothing())

    for project, freelancer, price, days, sent, status in PROPOSALS:
        await _proposal(db, project, freelancer, price, days, ago(days=sent, hours=1), status)
    for project, freelancer, offers, messages in ROOMS:
        await _room(db, now, project, freelancer, offers, messages)
    for project, freelancer, price, days, months_ago in COMPLETED:
        await _completed(db, now, project, freelancer, price, days, months_ago)
    for project, freelancer, price, days, milestones, status, started in RUNNING:
        await _contract(db, project, freelancer, price, days, ago(days=started), status, milestones, None)

    for i, (user, type_, title, body, link, hours, read) in enumerate(NOTIFICATIONS):
        kind, _, rest = link.partition(":")
        at = ago(hours=hours)
        await put(
            db, Notification, id=uid("notification", str(i)), user_id=user_id(user), type=type_, title=title, body=body,
            link=f"/{kind}s/{uid(kind, *rest.split(':'))}" + ("/proposals" if type_ == "new_proposal" else ""), created_at=at, read_at=at + timedelta(hours=1) if read else None,
        )
    for i, (actor, action, resource, severity, detail, hours) in enumerate(AUDIT):
        await put(
            db, AuditLog, id=uid("audit", str(i)), actor_id=user_id(actor) if actor else None, action=action,
            resource_type=resource, ip=f"203.0.113.{10 + i}", severity=severity, detail=detail, created_at=ago(hours=hours),
        )
    for project, reporter, reason, status, days in REPORTS:
        await put(
            db, Report, id=uid("report", project), project_id=uid("project", project), reporter_id=user_id(reporter),
            reason=reason, status=ReportStatus(status), created_at=ago(days=days),
        )
    await _refresh_clocks(db, now)


async def _proposal(
    db: AsyncSession, project: str, freelancer: str, price: int, days: int, sent: datetime, status: str
) -> None:
    title, headline = PROJECTS[project][2], FREELANCERS[freelancer][0]
    letter = (
        f"Hello, I read your brief for \"{title}\" carefully and it is close to work I enjoy. {headline}.\n\n"
        f"I would spend the first days agreeing on scope and showing you something you can click or read, then deliver in "
        f"weekly steps. ${price:,} covers everything in the brief, and I can finish in {days} days."
    )
    await put(
        db, Proposal, id=uid("proposal", project, freelancer), project_id=uid("project", project), freelancer_id=user_id(freelancer), price=Decimal(price),
        delivery_days=days, cover_letter=letter, status=ProposalStatus(status), created_at=sent, updated_at=sent,
    )


async def _negotiation(
    db: AsyncSession, project: str, freelancer: str, status: NegotiationStatus, started: datetime, expires: datetime
) -> uuid.UUID:
    id_ = uid("negotiation", project, freelancer)
    await put(
        db, Negotiation, id=id_, project_id=uid("project", project), proposal_id=uid("proposal", project, freelancer),
        client_id=user_id(PROJECTS[project][0]), freelancer_id=user_id(freelancer), status=status, expires_at=expires,
        created_at=started, updated_at=started,
    )
    return id_


async def _room(db: AsyncSession, now: datetime, project: str, freelancer: str, offers: list, messages: list) -> None:
    started = now - timedelta(hours=46)
    room = await _negotiation(db, project, freelancer, NegotiationStatus.active, started, now + ACTIVE_FOR)
    for i, (sender, amount, days, note, is_final, hours) in enumerate(offers):
        at = now - timedelta(hours=hours)
        by_client = sender != freelancer
        await put(
            db, Offer, id=uid("offer", project, freelancer, str(i)), negotiation_id=room, sender_id=user_id(sender),
            amount=Decimal(amount), delivery_days=days, note=note, is_final=is_final, created_at=at,
            status=OfferStatus.pending if i == len(offers) - 1 else OfferStatus.superseded,
            client_accepted_at=at if by_client else None, freelancer_accepted_at=None if by_client else at,
        )
    for i, (sender, body, hours) in enumerate(messages):
        await put(
            db, NegotiationMessage, id=uid("message", project, freelancer, str(i)), negotiation_id=room,
            sender_id=user_id(sender), body=body, created_at=now - timedelta(hours=hours),
        )


async def _completed(
    db: AsyncSession, now: datetime, project: str, freelancer: str, price: int, days: int, months_ago: int
) -> None:
    index = now.year * 12 + now.month - 1 - months_ago
    month = datetime(index // 12, index % 12 + 1, 1, tzinfo=UTC)
    # Inside the month whatever today's date is, so every bar of the earnings chart has a value.
    finished = month + timedelta(days=14, hours=10) if months_ago else month + (now - month) / 2
    await _contract(
        db, project, freelancer, price, days, finished - timedelta(days=days - 2), "completed", ("approved",) * 3, finished
    )


async def _contract(
    db: AsyncSession, project: str, freelancer: str, price: int, days: int, signed: datetime, status: str,
    milestones: tuple[str, ...], finished: datetime | None,
) -> None:
    await _proposal(db, project, freelancer, round(price * 1.08), days, signed - timedelta(days=3), "accepted")
    room = await _negotiation(
        db, project, freelancer, NegotiationStatus.agreed, signed - timedelta(days=1), signed + timedelta(days=1)
    )
    offer = uid("offer", project, freelancer, "final")
    await put(
        db, Offer, id=offer, negotiation_id=room, sender_id=user_id(freelancer), amount=Decimal(price), delivery_days=days,
        note="Final offer as discussed.", is_final=True, status=OfferStatus.accepted, created_at=signed - timedelta(hours=4),
        freelancer_accepted_at=signed - timedelta(hours=4), client_accepted_at=signed,
    )
    contract = uid("contract", project)
    if not await put(
        db, Contract, id=contract, project_id=uid("project", project), negotiation_id=room, offer_id=offer,
        client_id=user_id(PROJECTS[project][0]), freelancer_id=user_id(freelancer), agreed_price=Decimal(price),
        delivery_days=days, deadline=signed + timedelta(days=days), status=ContractStatus(status), created_at=signed,
        completed_at=finished,
    ):
        return
    for m, state in zip(build_milestones(Decimal(price), signed, days), milestones, strict=True):
        await put(
            db, Milestone, id=uid("milestone", project, str(m.position)), contract_id=contract, title=m.title, amount=m.amount,
            due_date=m.due_date, position=m.position, status=MilestoneStatus(state),
            submitted_at=m.due_date - timedelta(days=2) if state != "pending" else None,
            approved_at=m.due_date - timedelta(days=1) if state == "approved" else None,
        )


async def _refresh_clocks(db: AsyncSession, now: datetime) -> None:
    for project, freelancer, offers, _ in ROOMS:
        project_id, room = uid("project", project), uid("negotiation", project, freelancer)
        # Same lock order as the application, which may be running. A room somebody closed on purpose stays closed.
        if not await db.scalar(
            select(Project.id).where(Project.id == project_id, Project.status == ProjectStatus.open).with_for_update()
        ):
            continue
        revived = await db.scalar(
            update(Negotiation).where(
                Negotiation.id == room, Negotiation.status.in_([NegotiationStatus.active, NegotiationStatus.expired])
            ).values(status=NegotiationStatus.active, expires_at=now + ACTIVE_FOR).returning(Negotiation.id)
        )
        if not revived:
            continue
        await db.execute(
            update(Proposal).where(Proposal.id == uid("proposal", project, freelancer), Proposal.status == ProposalStatus.submitted)
            .values(status=ProposalStatus.negotiating)
        )
        # Expiry retired the last offer. Put it back on the table when nothing newer was offered or answered.
        latest = await db.scalar(
            select(Offer).where(Offer.negotiation_id == room).order_by(Offer.created_at.desc()).limit(1)
        )
        if latest and latest.id == uid("offer", project, freelancer, str(len(offers) - 1)) and latest.status == OfferStatus.superseded:
            latest.status = OfferStatus.pending
            await db.flush()
    for key, row in PROJECTS.items():
        if row[8] in ("open", "draft"):
            await db.execute(
                update(Project).where(
                    Project.id == uid("project", key), Project.status.in_([ProjectStatus.open, ProjectStatus.draft]),
                    Project.deadline < now + timedelta(days=10),
                ).values(deadline=now + timedelta(days=row[7]))
            )


async def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(message)s")
    if not get_settings().seed_demo_data:
        log.info("SEED_DEMO_DATA is not true, nothing to do")
        return
    async with SessionLocal() as db:
        await seed(db, datetime.now(UTC))
        await db.commit()
    await cache.invalidate(redis_client, *cache.TTL)
    await redis_client.aclose()
    await engine.dispose()
    log.info("Demo data is in place")


if __name__ == "__main__":
    asyncio.run(main())
