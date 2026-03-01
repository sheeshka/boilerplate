from fastapi import APIRouter, HTTPException, status

from app.dependencies import CurrentUserID, UOWDep
from app.schemas.auth import (
    LoginRequest,
    RefreshRequest,
    TokenResponse,
    UserResponse,
)
from app.services.auth import (
    AuthService,
    InactiveUserError,
    InvalidCredentialsError,
    InvalidTokenError,
    UserNotFoundError,
)

router = APIRouter(prefix="/auth", tags=["Auth"])
auth_service = AuthService()


@router.post("/login", response_model=TokenResponse)
async def login(data: LoginRequest, uow: UOWDep):
    try:
        return await auth_service.login(uow, data)
    except InvalidCredentialsError:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password",
        )
    except InactiveUserError:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Account is deactivated",
        )


@router.post("/refresh", response_model=TokenResponse)
async def refresh(data: RefreshRequest, uow: UOWDep):
    try:
        return await auth_service.refresh(uow, data.refresh_token)
    except InvalidTokenError:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired refresh token",
        )


@router.get("/me", response_model=UserResponse)
async def get_me(uow: UOWDep, user_id: CurrentUserID):
    try:
        return await auth_service.get_me(uow, user_id)
    except UserNotFoundError:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="User not found",
        )


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT)
async def logout(_user_id: CurrentUserID):
    return None
