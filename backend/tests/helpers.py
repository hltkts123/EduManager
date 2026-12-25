from app.middleware.auth import create_access_token

def get_test_token(username: str = "admin") -> str:
    """Generate a valid JWT access token for tests."""
    return create_access_token({"sub": username})

def get_auth_headers(username: str = "admin") -> dict:
    """Return Authorization header with Bearer token for tests."""
    return {"Authorization": f"Bearer {get_test_token(username)}"}
