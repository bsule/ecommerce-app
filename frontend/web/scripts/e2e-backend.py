"""Run Django against an isolated database for Playwright."""
import os
import subprocess
import sys
from pathlib import Path
from tempfile import TemporaryDirectory

backend = Path(__file__).resolve().parents[3] / "backend"

with TemporaryDirectory(prefix="ecom-e2e-") as temporary:
    path = Path(temporary) / "e2e.sqlite3"
    env = {
        **os.environ,
        "DATABASE_URL": f"sqlite:///{path}",
        "DJANGO_DEBUG": "true",
        "MEDIA_PUBLIC_URL": "http://127.0.0.1:8001/media/",
        "DJANGO_MEDIA_ROOT": str(Path(temporary) / "media"),
    }
    for command in (
        ["migrate", "--noinput"],
        ["seed"],
        ["runserver", "127.0.0.1:8001", "--noreload"],
    ):
        subprocess.run([sys.executable, "manage.py", *command], cwd=backend, env=env, check=True)
