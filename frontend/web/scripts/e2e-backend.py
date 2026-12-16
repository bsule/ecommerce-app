"""Run Django against an isolated SQLite or PostgreSQL database for Playwright."""

import os
import signal
import subprocess
import sys
from contextlib import contextmanager
from pathlib import Path
from tempfile import TemporaryDirectory
from urllib.parse import urlsplit, urlunsplit
from uuid import uuid4

import psycopg
from psycopg import sql

BACKEND = Path(__file__).resolve().parents[3] / "backend"
# Browser tests read this to run management commands against the same database.
STATE = Path(__file__).resolve().parents[1] / ".e2e-database"


@contextmanager
def isolated_database(directory):
    postgres_url = os.environ.get("ECOM_E2E_POSTGRES_URL")
    if not postgres_url:
        yield f"sqlite:///{directory / 'e2e.sqlite3'}"
        return

    parsed = urlsplit(postgres_url)
    if parsed.scheme not in {"postgres", "postgresql"}:
        raise ValueError("ECOM_E2E_POSTGRES_URL must be a PostgreSQL connection URL.")
    database = f"ecom_e2e_{uuid4().hex}"
    identifier = sql.Identifier(database)
    with psycopg.connect(postgres_url, autocommit=True) as connection:
        connection.execute(sql.SQL("CREATE DATABASE {}").format(identifier))
        try:
            yield urlunsplit(parsed._replace(path=f"/{database}"))
        finally:
            connection.execute(sql.SQL("DROP DATABASE {} WITH (FORCE)").format(identifier))


def finish(_signal, _frame):
    raise SystemExit(0)


signal.signal(signal.SIGTERM, finish)
with TemporaryDirectory(prefix="ecom-e2e-") as temporary:
    directory = Path(temporary)
    with isolated_database(directory) as database_url:
        STATE.write_text(database_url)
        env = {
            **os.environ,
            "DATABASE_URL": database_url,
            "DJANGO_DEBUG": "true",
            "DJANGO_AUTH_THROTTLE_RATE": "120/min",
            "SERVICE_WRITE_THROTTLE_RATE": "1000/min",
            "SERVICE_SEARCH_THROTTLE_RATE": "5000/min",
            "MEDIA_PUBLIC_URL": "http://127.0.0.1:8001/media/",
            "DJANGO_MEDIA_ROOT": str(directory / "media"),
        }
        for command in (
            ["migrate", "--noinput"],
            ["seed"],
            ["shell", "-c", (
                "from django.contrib.auth import get_user_model; "
                "from django.contrib.auth.models import Group; "
                "get_user_model().objects.create_user("
                "username='e2e-staff', password='E2E-Staff-451!', is_staff=True"
                ").groups.add(Group.objects.get(name='Marketplace operations'))"
            )],
            ["seed_services", "--provider-user", "e2e-staff", "--demo-accounts"],
            ["shell", "-c", (
                "from services.models import Listing; "
                "Listing.objects.filter(slug='spoke-house-cleaning').update(offers_in_home=True)"
            )],
            ["runserver", "127.0.0.1:8001", "--noreload"],
        ):
            subprocess.run(
                [sys.executable, "manage.py", *command], cwd=BACKEND, env=env, check=True
            )
        STATE.unlink(missing_ok=True)
