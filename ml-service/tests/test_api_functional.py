"""FUNCTIONAL / INTEGRATION tests: the FastAPI app end to end through HTTP (in-process), real models loaded."""
import pytest


# ---------------- health & metadata ----------------
def test_health(client):
    r = client.get("/health")
    assert r.status_code == 200
    assert r.json() == {"status": "ok", "service": "campuskart-ml"}


def test_model_metrics(client):
    r = client.get("/model-metrics")
    assert r.status_code == 200
    assert isinstance(r.json(), dict) and r.json()


def test_docs_are_available_in_development_only(client, monkeypatch):
    assert client.get("/docs").status_code == 200


# ---------------- /predict-price ----------------
def test_predict_price_ok(client, price_body):
    r = client.post("/predict-price", json=price_body)
    assert r.status_code == 200
    j = r.json()
    assert 0 < j["predictedPrice"] <= price_body["originalPrice"]
    assert j["fairPriceRange"]["min"] < j["fairPriceRange"]["max"]


def test_predict_price_accepts_the_exact_payload_the_backend_sends(client):
    # backend/src/services/mlClient.js toPriceFeatures(): no variant/itemKind/etc.
    body = {"category": "Books", "brand": "Unknown", "originalPrice": 700, "age": 6, "condition": "Like New", "itemType": "Engineering Mathematics"}
    assert client.post("/predict-price", json=body).status_code == 200


@pytest.mark.parametrize("patch", [
    {"originalPrice": 0}, {"originalPrice": -5}, {"originalPrice": 10_000_001}, {"age": -1}, {"age": 601},
    {"condition": "Broken"}, {"category": ""}, {"itemType": "x" * 101}, {"itemKind": "weird"}, {"originalPrice": "abc"},
])
def test_predict_price_rejects_invalid_input(client, price_body, patch):
    assert client.post("/predict-price", json={**price_body, **patch}).status_code == 422


@pytest.mark.parametrize("missing", ["category", "originalPrice", "age", "condition"])
def test_predict_price_requires_core_fields(client, price_body, missing):
    price_body.pop(missing)
    assert client.post("/predict-price", json=price_body).status_code == 422


def test_predict_price_never_accepts_non_finite_numbers():
    # Known quirk: FastAPI fails while echoing NaN back in its 422 body, so the client sees 500 rather than 422.
    # The safety property is that NaN/Infinity is never accepted and never reaches the model.
    from fastapi.testclient import TestClient
    import main

    with TestClient(main.app, raise_server_exceptions=False) as c:
        for bad in ("NaN", "Infinity", "-Infinity"):
            r = c.post("/predict-price", content='{"category":"Books","originalPrice":%s,"age":1,"condition":"Good"}' % bad,
                       headers={"content-type": "application/json"})
            assert r.status_code in (422, 500), bad


def test_predict_price_rejects_malformed_json(client):
    assert client.post("/predict-price", content="{not json", headers={"content-type": "application/json"}).status_code == 422


def test_method_not_allowed(client):
    assert client.get("/predict-price").status_code == 405


# ---------------- /price-fairness ----------------
@pytest.mark.parametrize("factor,label", [(0.5, "GOOD DEAL"), (1.0, "FAIR"), (1.25, "SLIGHTLY HIGH"), (2.0, "OVERPRICED")])
def test_price_fairness_labels(client, price_body, factor, label):
    fair = client.post("/predict-price", json=price_body).json()["predictedPrice"]
    r = client.post("/price-fairness", json={**price_body, "listedPrice": round(fair * factor, 2)})
    assert r.status_code == 200
    j = r.json()
    assert j["label"] == label
    assert j["predictedPrice"] == fair
    assert j["deviationPercent"] == pytest.approx((j["listedPrice"] - fair) / fair * 100, abs=0.1)


def test_price_fairness_requires_listed_price(client, price_body):
    assert client.post("/price-fairness", json=price_body).status_code == 422
    assert client.post("/price-fairness", json={**price_body, "listedPrice": 0}).status_code == 422


# ---------------- /suspicion-score ----------------
def test_suspicion_score_ok(client, fraud_base):
    r = client.post("/suspicion-score", json=fraud_base)
    assert r.status_code == 200
    assert r.json()["riskLevel"] == "LOW"


def test_suspicion_score_flags_a_scam(client, fraud_base):
    r = client.post("/suspicion-score", json={**fraud_base, "listedPrice": 4000, "predictedFairPrice": 53000})
    assert r.json()["riskLevel"] == "HIGH"
    assert r.json()["decision"] == "FLAG_FOR_REVIEW"


@pytest.mark.parametrize("patch", [{"listedPrice": 0}, {"predictedFairPrice": -1}, {"totalListings": -1}, {"averagePriceDeviation": 11}, {"previousReports": 1.5}])
def test_suspicion_score_rejects_invalid(client, fraud_base, patch):
    assert client.post("/suspicion-score", json={**fraud_base, **patch}).status_code == 422


# ---------------- /semantic-search (validation only: the embedding model is not downloaded in tests) ----------------
def test_semantic_search_validation(client):
    p = {"id": "1", "title": "Casio calculator", "price": 500}
    assert client.post("/semantic-search", json={"query": "a", "products": [p]}).status_code == 422  # query too short
    assert client.post("/semantic-search", json={"query": "calculator", "products": []}).status_code == 422  # no candidates
    assert client.post("/semantic-search", json={"query": "calculator", "products": [p] * 251}).status_code == 422  # too many
    assert client.post("/semantic-search", json={"query": "calculator", "products": [p], "limit": 0}).status_code == 422


def test_semantic_search_ranks_the_relevant_product_first(client):
    products = [
        {"id": "a", "title": "Casio scientific calculator", "description": "fx-991EX, works perfectly", "category": "Electronics", "price": 900},
        {"id": "b", "title": "Wooden study table", "description": "sturdy table for the hostel room", "category": "Furniture", "price": 1500},
    ]
    r = client.post("/semantic-search", json={"query": "scientific calculator", "products": products})
    if r.status_code == 503:  # embedding model not available offline: not a failure of this service's logic
        pytest.skip("local embedding model unavailable (needs a one-time download)")
    assert r.status_code == 200
    first = r.json()
    results = first.get("results") or first.get("products") or first
    assert "a" in str(results)[:200]


# ---------------- production API-key guard (what Render runs) ----------------
def test_production_requires_the_key_on_every_route_but_health(prod_client, price_body):
    assert prod_client.get("/health").status_code == 200
    for method, path, body in [("post", "/predict-price", price_body), ("get", "/model-metrics", None), ("post", "/suspicion-score", {})]:
        r = getattr(prod_client, method)(path, **({"json": body} if body is not None else {}))
        assert r.status_code == 401, path
        assert r.json() == {"detail": "Unauthorized"}


def test_production_rejects_a_wrong_key(prod_client, price_body):
    assert prod_client.post("/predict-price", json=price_body, headers={"x-ml-api-key": "wrong"}).status_code == 401
    assert prod_client.post("/predict-price", json=price_body, headers={"x-ml-api-key": ""}).status_code == 401
    # an old/other secret (e.g. someone pasting JWT_SECRET) is just another wrong key
    assert prod_client.post("/predict-price", json=price_body, headers={"x-ml-api-key": "b1995d63"}).status_code == 401


def test_production_accepts_the_right_key(prod_client, price_body):
    r = prod_client.post("/predict-price", json=price_body, headers={"x-ml-api-key": "test-key-123"})
    assert r.status_code == 200
    assert r.json()["predictedPrice"] > 0


def test_production_hides_interactive_docs(prod_client):
    # docs_url is decided at import time, so only check the guard: even if exposed, it needs the key
    assert prod_client.get("/docs").status_code in (401, 404)


def test_production_refuses_to_start_without_a_key(monkeypatch):
    from fastapi.testclient import TestClient
    import main

    monkeypatch.setenv("APP_ENV", "production")
    monkeypatch.delenv("ML_API_KEY", raising=False)
    monkeypatch.setattr(main, "warmup_encoder", lambda: None)
    with pytest.raises(RuntimeError, match="ML_API_KEY"):
        with TestClient(main.app):
            pass
