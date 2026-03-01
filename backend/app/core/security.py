from datetime import datetime, timedelta, timezone
from functools import lru_cache
from uuid import UUID

import jwt
from passlib.context import CryptContext

from app.core.config import settings

pwd_context = CryptContext(schemes=["bcrypt"], deprecated="auto")

DUMMY_HASH = pwd_context.hash("dummy-constant-time")


def hash_password(password: str) -> str:
    return pwd_context.hash(password)


def verify_password(plain_password: str, hashed_password: str) -> bool:
    return pwd_context.verify(plain_password, hashed_password)


@lru_cache(maxsize=1)
def _get_private_key() -> str:
    with open(settings.JWT_PRIVATE_KEY_PATH) as f:
        return f.read()


@lru_cache(maxsize=1)
def _get_public_key() -> str:
    with open(settings.JWT_PUBLIC_KEY_PATH) as f:
        return f.read()


def _create_token(user_id: UUID, token_type: str, expires_delta: timedelta) -> str:
    now = datetime.now(timezone.utc)
    payload = {
        "sub": str(user_id),
        "type": token_type,
        "exp": now + expires_delta,
        "iat": now,
    }
    return jwt.encode(
        payload,
        _get_private_key(),
        algorithm=settings.JWT_ALGORITHM,
    )


def create_access_token(user_id: UUID) -> str:
    return _create_token(
        user_id, "access",
        timedelta(minutes=settings.JWT_ACCESS_TOKEN_EXPIRE_MINUTES),
    )


def create_refresh_token(user_id: UUID) -> str:
    return _create_token(
        user_id, "refresh",
        timedelta(days=settings.JWT_REFRESH_TOKEN_EXPIRE_DAYS),
    )


def verify_token(token: str) -> dict:
    return jwt.decode(
        token,
        _get_public_key(),
        algorithms=[settings.JWT_ALGORITHM],
    )


class TokenError(Exception):
    pass


def decode_token(token: str, expected_type: str) -> UUID:
    try:
        payload = verify_token(token)
        if payload.get("type") != expected_type:
            raise TokenError("Wrong token type")
        return UUID(payload["sub"])
    except (jwt.PyJWTError, KeyError, ValueError) as exc:
        raise TokenError("Invalid token") from exc
