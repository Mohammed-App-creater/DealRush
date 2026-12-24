"""Walks the whole route table, so a new route without protection fails here."""
import pytest

PUBLIC = {
    ("GET", "/api/v1/auth/login"), ("GET", "/api/v1/auth/callback"), ("POST", "/api/v1/auth/logout"),
    ("GET", "/api/v1/freelancers"), ("GET", "/api/v1/freelancers/{user_id}"), ("GET", "/api/v1/skills"),
    ("GET", "/api/v1/projects"), ("GET", "/api/v1/projects/featured"), ("GET", "/api/v1/projects/{project_id}"),
    ("GET", "/api/v1/stats"),
}
SOME_ID = "00000000-0000-4000-8000-00000000abcd"


def api_routes():
    from app.main import app

    found = set()
    for path, methods in app.openapi()["paths"].items():
        if path.startswith("/api/v1/"):
            found |= {(method.upper(), path) for method in methods}
    return sorted(found)


def concrete(path: str) -> str:
    return "/".join(SOME_ID if part.startswith("{") else part for part in path.split("/"))


def test_route_table_is_complete():
    assert len(api_routes()) > 40
    assert set(api_routes()) >= PUBLIC


@pytest.mark.parametrize(("method", "path"), [r for r in api_routes() if r not in PUBLIC])
async def test_needs_authentication(anon_client, method, path):
    assert (await anon_client.request(method, concrete(path), json={})).status_code == 401


@pytest.mark.parametrize("role", ["client", "freelancer"])
async def test_admin_area_is_closed_to_others(client_for, make_user, role):
    client = client_for(await make_user(role))
    routes = [r for r in api_routes() if r[1].startswith("/api/v1/admin/")]
    assert len(routes) == 11
    for method, path in routes:
        response = await client.request(method, concrete(path))
        assert (response.status_code, response.json()["error"]["code"]) == (403, "forbidden"), path


@pytest.mark.parametrize(("role", "method", "path"), [
    ("client", "GET", "/me/freelancer-profile"), ("client", "PUT", "/me/freelancer-profile"),
    ("client", "GET", "/dashboard/freelancer"), ("client", "GET", "/proposals/mine"),
    ("client", "POST", f"/projects/{SOME_ID}/proposals"), ("freelancer", "GET", "/me/client-profile"),
    ("freelancer", "PUT", "/me/client-profile"), ("freelancer", "POST", "/projects"), ("freelancer", "GET", "/projects/mine"),
    ("freelancer", "GET", "/dashboard/client"), ("admin", "POST", "/projects"), ("admin", "GET", "/dashboard/client"),
])
async def test_wrong_role(client_for, make_user, role, method, path):
    client = client_for(await make_user(role))
    assert (await client.request(method, f"/api/v1{path}", json={})).status_code == 403


async def test_user_without_role_can_only_onboard(client_for, make_user):
    client = client_for(await make_user(None))
    assert (await client.get("/api/v1/me")).status_code == 200
    for path in ("/notifications", "/negotiations", "/contracts", "/dashboard/client", "/admin/dashboard"):
        assert (await client.get(f"/api/v1{path}")).json()["error"]["code"] == "onboarding_required", path
