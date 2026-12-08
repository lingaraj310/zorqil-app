import os
import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

# Ensure backend root is importable
BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

TEST_DB_PATH = BACKEND_DIR / "test_inventra.db"
if TEST_DB_PATH.exists():
    TEST_DB_PATH.unlink()

os.environ["DATABASE_URL"] = f"sqlite:///{TEST_DB_PATH.as_posix()}"
os.environ["ENV_MODE"] = "prototype"

from app.core.config import settings  # noqa: E402
import app.core.database as db_mod  # noqa: E402
import app.main as main_mod  # noqa: E402
from app.services.seed_service import seed_database  # noqa: E402

test_engine = create_engine(
    f"sqlite:///{TEST_DB_PATH.as_posix()}",
    connect_args={"check_same_thread": False},
    future=True,
)
TestingSessionLocal = sessionmaker(bind=test_engine, autocommit=False, autoflush=False)

db_mod.engine.dispose()
db_mod.engine = test_engine
db_mod.SessionLocal = TestingSessionLocal
main_mod.engine = test_engine
main_mod.SessionLocal = TestingSessionLocal

Base = db_mod.Base
get_db = db_mod.get_db
app = main_mod.app


def override_get_db():
    db = TestingSessionLocal()
    try:
        yield db
    finally:
        db.close()


app.dependency_overrides[get_db] = override_get_db


@pytest.fixture(scope="session", autouse=True)
def setup_test_database():
    settings.ENV_MODE = "prototype"
    Base.metadata.drop_all(bind=test_engine)
    Base.metadata.create_all(bind=test_engine)
    db = TestingSessionLocal()
    try:
        seed_database(db)
    finally:
        db.close()
    yield
    test_engine.dispose()
    for p in (TEST_DB_PATH, Path(f"{TEST_DB_PATH}-wal"), Path(f"{TEST_DB_PATH}-shm")):
        if p.exists():
            p.unlink()


@pytest.fixture()
def client():
    with TestClient(app) as c:
        yield c


def _login(client: TestClient, username: str, password: str) -> dict[str, str]:
    resp = client.post("/api/v1/auth/login", json={"username": username, "password": password})
    assert resp.status_code == 200, resp.text
    token = resp.json()["access_token"]
    return {"Authorization": f"Bearer {token}"}


@pytest.fixture()
def manager_headers(client: TestClient) -> dict[str, str]:
    return _login(client, "user", "123456")


@pytest.fixture()
def staff_headers(client: TestClient) -> dict[str, str]:
    return _login(client, "staff", "Staff@2026")


@pytest.fixture()
def cashier_headers(client: TestClient) -> dict[str, str]:
    return _login(client, "cashier", "Cashier@2026")
