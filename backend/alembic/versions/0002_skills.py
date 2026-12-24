"""skills are reference data: the forms need them with or without demo data

Revision ID: 0002
Revises: 0001
"""
from uuid import uuid4

import sqlalchemy as sa
from alembic import op

revision = "0002"
down_revision = "0001"
branch_labels = None
depends_on = None

# Frozen here on purpose: a migration must not change when application code does.
SKILLS = {
    "react": "React", "nextjs": "Next.js", "typescript": "TypeScript", "nodejs": "Node.js", "python": "Python",
    "fastapi": "FastAPI", "postgresql": "PostgreSQL", "graphql": "GraphQL", "flutter": "Flutter", "swift": "Swift",
    "kotlin": "Kotlin", "react-native": "React Native", "figma": "Figma", "design-systems": "Design Systems",
    "user-research": "User Research", "machine-learning": "Machine Learning", "data-engineering": "Data Engineering",
    "dbt": "dbt", "docker": "Docker", "kubernetes": "Kubernetes", "terraform": "Terraform", "aws": "AWS",
    "copywriting": "Copywriting", "seo": "SEO", "content-strategy": "Content Strategy",
}


def upgrade() -> None:
    insert = sa.text("INSERT INTO skills (id, name, slug) VALUES (:id, :name, :slug) ON CONFLICT DO NOTHING")
    for slug, name in SKILLS.items():
        op.get_bind().execute(insert, {"id": uuid4(), "name": name, "slug": slug})


def downgrade() -> None:
    """Skills stay: profiles and projects may refer to them, and 0001 drops the table anyway."""
