"""Shared fixtures. Tests run from ml-service/ (python -m pytest) against the committed model artifacts."""
import sys
import warnings
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

warnings.filterwarnings("ignore")

PRICE_BODY = {"category": "Electronics", "itemType": "Casio fx-991EX calculator", "brand": "Casio", "originalPrice": 1500, "age": 12, "condition": "Good"}
FRAUD_BASE = dict(listingId="x", listedPrice=1000, predictedFairPrice=1000, accountAgeInDays=0, totalListings=1, listingsLast7Days=1,
                  previousReports=0, completedSalesCount=0, rejectedListingsCount=0, averagePriceDeviation=0)


@pytest.fixture
def price_body():
    return dict(PRICE_BODY)


@pytest.fixture
def fraud_base():
    return dict(FRAUD_BASE)


@pytest.fixture
def client(monkeypatch):
    """FastAPI test client in development mode (no API key needed)."""
    from fastapi.testclient import TestClient
    import main

    monkeypatch.setenv("APP_ENV", "development")
    monkeypatch.delenv("ML_API_KEY", raising=False)
    with TestClient(main.app) as c:
        yield c


@pytest.fixture
def prod_client(monkeypatch):
    """The same app as deployed on Render: APP_ENV=production, every route but /health needs x-ml-api-key."""
    from fastapi.testclient import TestClient
    import main

    monkeypatch.setenv("APP_ENV", "production")
    monkeypatch.setenv("ML_API_KEY", "test-key-123")
    # warmup_encoder downloads an embedding model on startup in production; not needed (or wanted) in tests
    monkeypatch.setattr(main, "warmup_encoder", lambda: None)
    with TestClient(main.app) as c:
        yield c
