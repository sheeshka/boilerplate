from typing import Annotated
from uuid import UUID

from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from app.core.database import async_session
from app.core.security import TokenError, decode_token
from app.utils.unitofwork import AbstractUnitOfWork, UnitOfWork


async def get_uow():
    yield UnitOfWork(async_session)


UOWDep = Annotated[AbstractUnitOfWork, Depends(get_uow)]

bearer_scheme = HTTPBearer()


async def get_current_user(
    credentials: Annotated[HTTPAuthorizationCredentials, Depends(bearer_scheme)],
) -> UUID:
    try:
        return decode_token(credentials.credentials, "access")
    except TokenError:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired token",
        )


CurrentUserID = Annotated[UUID, Depends(get_current_user)]
