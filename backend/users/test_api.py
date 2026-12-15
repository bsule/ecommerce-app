import pytest
from rest_framework.test import APIClient

pytestmark = pytest.mark.django_db

PASSWORD = "Copper-Lantern-83!"
REGISTRATION = {
    "username": "Demo",
    "email": "demo@example.com",
    "first_name": "Demo",
    "last_name": "User",
    "password": PASSWORD,
    "password2": PASSWORD,
}


def test_register_login_profile_and_refresh():
    client = APIClient()
    response = client.post("/api/users/register/", REGISTRATION, format="json")
    assert response.status_code == 201
    assert response.json()["user"]["username"] == "Demo"
    duplicate = client.post(
        "/api/users/register/", {**REGISTRATION, "username": "demo"}, format="json"
    )
    assert set(duplicate.json()["fields"]) == {"username", "email"}
    bad_login = client.post("/api/users/login/", {"username": "demo", "password": "wrong"})
    assert bad_login.status_code == 401
    assert bad_login.json()["code"] == "not_authenticated"

    login = client.post("/api/users/login/", {"username": "dEmO", "password": PASSWORD})
    assert login.status_code == 200
    tokens = login.json()
    client.credentials(HTTP_AUTHORIZATION=f"Bearer {tokens['access']}")
    assert client.get("/api/users/me/").json()["email"] == "demo@example.com"
    profile = client.patch("/api/users/me/", {"first_name": "New"}, format="json")
    assert profile.json()["first_name"] == "New"

    refresh = {"refresh": tokens["refresh"]}
    assert set(client.post("/api/users/token/refresh/", refresh).json()) == {"access"}
    assert client.post("/api/users/logout/", refresh).status_code == 204
    assert client.post("/api/users/logout/", refresh).status_code == 204
    rejected = client.post("/api/users/token/refresh/", refresh)
    assert rejected.status_code == 401
    assert rejected.json()["code"] == "token_invalid"


@pytest.mark.parametrize(
    ("password", "confirmation", "field"),
    [
        (PASSWORD, "different", "password2"),
        ("12345678", "12345678", "password"),
    ],
)
def test_registration_validates_password(password, confirmation, field):
    response = APIClient().post(
        "/api/users/register/",
        {**REGISTRATION, "password": password, "password2": confirmation},
        format="json",
    )
    assert response.status_code == 400
    assert field in response.json()["fields"]


def test_change_password(django_user_model):
    user = django_user_model.objects.create_user(username="demo", password=PASSWORD)
    client = APIClient()
    client.force_authenticate(user)
    payload = {"current_password": "incorrect", "new_password": "Arctic-Orchard-75!"}
    assert client.post("/api/users/me/password/", payload).status_code == 400
    payload["current_password"] = PASSWORD
    assert client.post("/api/users/me/password/", payload).status_code == 204
    user.refresh_from_db()
    assert user.check_password(payload["new_password"])


def test_sign_in_rate_limit_returns_retry_after():
    client = APIClient()
    for _ in range(10):
        assert client.post("/api/users/login/", {}, format="json").status_code == 400
    response = client.post("/api/users/login/", {}, format="json")
    assert response.status_code == 429
    assert int(response["Retry-After"]) > 0
    assert response.json()["code"] == "throttled"
