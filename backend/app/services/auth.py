from uuid import UUID

from app.core.security import (
    DUMMY_HASH,
    TokenError,
    create_access_token,
    create_refresh_token,
    decode_token,
    verify_password,
)
from app.schemas.auth import LoginRequest, TokenResponse, UserResponse
from app.utils.unitofwork import AbstractUnitOfWork


def _issue_tokens(user_id: UUID) -> TokenResponse:
    return TokenResponse(
        access_token=create_access_token(user_id),
        refresh_token=create_refresh_token(user_id),
    )


class AuthService:
    async def login(
        self, uow: AbstractUnitOfWork, data: LoginRequest
    ) -> TokenResponse:
        async with uow:
            user = await uow.users.get_by_email(data.email)
            if not user:
                verify_password(data.password, DUMMY_HASH)
                raise InvalidCredentialsError()
            if not verify_password(data.password, user.hashed_password):
                raise InvalidCredentialsError()
            if not user.is_active:
                raise InactiveUserError()

            return _issue_tokens(user.id)

    async def refresh(
        self, uow: AbstractUnitOfWork, refresh_token: str
    ) -> TokenResponse:
        try:
            user_id = decode_token(refresh_token, "refresh")
        except TokenError:
            raise InvalidTokenError()
        async with uow:
            user = await uow.users.get_by_id(user_id)
            if not user or not user.is_active:
                raise InvalidTokenError()

            return _issue_tokens(user.id)

    async def get_me(
        self, uow: AbstractUnitOfWork, user_id: UUID
    ) -> UserResponse:
        async with uow:
            user = await uow.users.get_by_id(user_id)
            if not user:
                raise UserNotFoundError()

            roles = await uow.users.get_roles(user.id)
            return UserResponse(
                id=user.id,
                email=user.email,
                full_name=user.full_name,
                is_active=user.is_active,
                roles=roles,
            )


class InvalidCredentialsError(Exception):
    pass


class InactiveUserError(Exception):
    pass


class InvalidTokenError(Exception):
    pass


class UserNotFoundError(Exception):
    pass
