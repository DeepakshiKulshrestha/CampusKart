"""UNIT tests: the models and helpers called directly, no HTTP."""
import pytest

from fraud_detection.predict import score_listing
from price_prediction.categories import CATEGORIES, normalize_category
from price_prediction.predict import predict_price


def price(cat, title, brand, orig, age, cond="Good"):
    return predict_price(dict(category=cat, itemType=title, brand=brand, originalPrice=orig, age=age, condition=cond))


# ---------------- category normalisation ----------------
@pytest.mark.parametrize("raw,expected", [
    ("Books", "Books"), ("books", "Books"), ("  ELECTRONICS ", "Electronics"), ("bicycle", "Cycles"), ("Stationary", "Stationery"),
    ("Daily Essentials", "Furniture"), ("lab & safety", "Accessories"), ("nonsense", "Other"), ("", "Other"), (None, "Other"),
])
def test_normalize_category(raw, expected):
    assert normalize_category(raw) == expected


def test_every_marketplace_category_maps_to_itself():
    assert all(normalize_category(c) == c for c in CATEGORIES)


# ---------------- price model ----------------
def test_prediction_shape_and_range():
    r = price("Electronics", "Casio fx-991EX calculator", "Casio", 1500, 12)
    assert set(r) >= {"predictedPrice", "fairPriceRange", "currency", "modelVersion"}
    assert r["currency"] == "INR"
    assert r["fairPriceRange"]["min"] < r["predictedPrice"] < r["fairPriceRange"]["max"]
    assert r["fairPriceRange"]["min"] == pytest.approx(r["predictedPrice"] * 0.90, abs=0.02)
    assert r["fairPriceRange"]["max"] == pytest.approx(r["predictedPrice"] * 1.10, abs=0.02)


@pytest.mark.parametrize("cat,title,brand,orig", [
    ("Books", "Engineering Mathematics by Kreyszig", "Wiley", 700), ("Electronics", "Casio fx-991EX calculator", "Casio", 1500),
    ("Furniture", "Wooden study table", "Nilkamal", 4000), ("Cycles", "Hero Sprint 21 speed cycle", "Hero", 12000),
    ("Stationery", "Mini drafter", "Omega", 500), ("Accessories", "Wildcraft 30L backpack", "Wildcraft", 2000),
    ("Appliances", "Prestige electric kettle 1.5L", "Prestige", 1200), ("Other", "Yonex badminton racket", "Yonex", 2500),
])
def test_second_hand_price_is_a_sensible_fraction_of_original(cat, title, brand, orig):
    p = price(cat, title, brand, orig, 12)["predictedPrice"]
    assert 0.10 * orig < p < 0.95 * orig


def test_never_exceeds_original_price_and_is_at_least_one_rupee():
    assert price("Books", "Book", "Unknown", 100, 0, "New")["predictedPrice"] <= 100
    assert price("Books", "Book", "Unknown", 1, 600, "Poor")["predictedPrice"] >= 1


def test_older_items_are_cheaper():
    assert price("Electronics", "Laptop Dell", "Dell", 50000, 6)["predictedPrice"] > price("Electronics", "Laptop Dell", "Dell", 50000, 48)["predictedPrice"]


def test_better_condition_is_pricier():
    new = price("Appliances", "Electric kettle", "Prestige", 1500, 12, "Like New")["predictedPrice"]
    poor = price("Appliances", "Electric kettle", "Prestige", 1500, 12, "Poor")["predictedPrice"]
    assert new > poor


def test_unknown_category_falls_back_and_legacy_label_maps():
    assert price("Gadgets", "thing", "Unknown", 1000, 3)["predictedPrice"] > 0
    assert price("Daily Essentials", "Study table", "Unknown", 3000, 12)["predictedPrice"] == price("Furniture", "Study table", "Unknown", 3000, 12)["predictedPrice"]


def test_title_changes_the_estimate_for_known_products():
    assert price("Electronics", "Apple iPhone 12 128GB", "Apple", 60000, 24)["predictedPrice"] > 15000


def test_is_deterministic():
    assert price("Books", "Physics", "Unknown", 800, 10) == price("Books", "Physics", "Unknown", 800, 10)


# ---------------- fraud / suspicion model ----------------
def s(base, **kw):
    return score_listing({**base, **kw})


def test_score_shape(fraud_base):
    r = s(fraud_base)
    assert 0 <= r["suspicionScore"] <= 100
    assert r["riskLevel"] in {"LOW", "MEDIUM", "HIGH"}
    assert r["decision"] in {"FLAG_FOR_REVIEW", "NO_FLAG"}
    assert r["listingId"] == "x"
    assert isinstance(r["riskFactors"], list)


@pytest.mark.parametrize("kw", [{}, dict(listedPrice=880, averagePriceDeviation=0.12), dict(totalListings=3, listingsLast7Days=3), dict(accountAgeInDays=400)])
def test_honest_new_sellers_are_not_flagged(fraud_base, kw):
    assert s(fraud_base, **kw)["riskLevel"] == "LOW"


def test_account_age_never_matters(fraud_base):
    assert s(fraud_base, accountAgeInDays=0)["suspicionScore"] == s(fraud_base, accountAgeInDays=900)["suspicionScore"]
    assert not any(f["feature"] == "accountAgeInDays" for f in s(fraud_base)["riskFactors"])


def test_spam_scam_profile_is_high_risk(fraud_base):
    r = s(fraud_base, listedPrice=150, totalListings=40, listingsLast7Days=20, previousReports=4, rejectedListingsCount=5)
    assert r["riskLevel"] == "HIGH"
    assert r["decision"] == "FLAG_FOR_REVIEW"
    assert {f["feature"] for f in r["riskFactors"]} >= {"listingsLast7Days", "previousReports", "rejectedListingsCount"}


def test_too_good_to_be_true_price_is_high_risk(fraud_base):
    r = s(fraud_base, listedPrice=4000, predictedFairPrice=53000)
    assert r["riskLevel"] == "HIGH"
    assert any(f["feature"] == "priceBelowFair" for f in r["riskFactors"])


def test_overpricing_alone_is_not_a_scam(fraud_base):
    assert s(fraud_base, listedPrice=1850)["riskLevel"] != "HIGH"


def test_honest_quick_sale_stays_low(fraud_base):
    assert s(fraud_base, listedPrice=700)["riskLevel"] == "LOW"


def test_more_red_flags_never_lowers_the_score(fraud_base):
    a = s(fraud_base, previousReports=0)["suspicionScore"]
    b = s(fraud_base, previousReports=3)["suspicionScore"]
    assert b >= a
