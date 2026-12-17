# Runs inside `sentry shell` (Sentry 23.5.x / 26.x). Idempotent.
import json
import os
from sentry import options
try:  # 23.5.x
    from sentry.models import User, ApiToken, Organization, Project, Team, ProjectKey
except ImportError:  # 24.x+ moved the models into submodules
    from sentry.users.models.user import User
    from sentry.models.apitoken import ApiToken
    from sentry.models.organization import Organization
    from sentry.models.project import Project
    from sentry.models.team import Team
    from sentry.models.projectkey import ProjectKey
# Port 9000 is taken by a local proxy on this PC, so Sentry binds to 9100 (23.5.2) / 9200 (26.11).
URL = os.environ.get("SENTRY_URL", "http://localhost:9100")
EMAIL = "admin@sentry.local"
options.set("system.url-prefix", URL)
options.set("system.admin-email", EMAIL)
options.set("beacon.anonymous", True)
# Mark the first-run setup wizard ("Welcome to Sentry") as completed for this version.
import sentry
options.set("sentry:version-configured", sentry.get_version())
user = User.objects.get(email=EMAIL)
org = Organization.objects.order_by("id").first()
team, _ = Team.objects.get_or_create(organization=org, slug="mendix", defaults={"name": "Mendix"})
out = {"url": URL, "org": org.slug, "projects": {}}
for slug, platform in [("mendix-runtime", "java"), ("mendix-web", "javascript"), ("mendix-native", "react-native")]:
    p, _ = Project.objects.get_or_create(organization=org, slug=slug, defaults={"name": slug, "platform": platform})
    p.add_team(team)
    key = ProjectKey.objects.filter(project=p).first() or ProjectKey.objects.create(project=p)
    out["projects"][slug] = {"id": p.id, "dsn": key.dsn_public}
# newer versions store tokens hashed; only use an existing token if its plain value is still available
tok = next((t for t in ApiToken.objects.filter(user=user) if getattr(t, "token", None)), None)
if tok is None:
    tok = ApiToken.objects.create(user=user, scope_list=["org:read", "project:read", "project:write", "event:read", "member:read", "team:read"])
out["api_token"] = tok.token
print("SETUP_JSON=" + json.dumps(out))
