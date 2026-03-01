# Архитектура Backend

## Обзор

Backend построен на **layered architecture** (слоистая архитектура). Каждый слой имеет чёткую ответственность и не нарушает границы соседних слоёв.

Стек: FastAPI, SQLAlchemy 2.0, Alembic, asyncpg, Pydantic, Poetry.

## Схема слоёв

```mermaid
graph TD
    A[API Layer<br/>FastAPI Router] -->|вызывает| B[Service Layer<br/>Бизнес-логика]
    B -->|использует| C[Unit of Work<br/>Управление транзакциями]
    C -->|содержит| D[Repository Layer<br/>Доступ к данным]
    D -->|работает с| E[Model Layer<br/>SQLAlchemy модели]

    F[Schema Layer<br/>Pydantic схемы] -.->|валидация входа/выхода| A
    F -.->|возврат данных| B
```

## Границы слоёв

| Правило | Описание |
|---------|----------|
| API не содержит бизнес-логику | Роутер вызывает сервис и транслирует доменные исключения в HTTPException. Никакой логики кроме `try/except` и вызова сервиса |
| Service не знает о HTTP | Сервис не импортирует FastAPI, не использует `HTTPException`, `Request`, `Response`. Работает только с UoW и доменными исключениями |
| Repository не знает о сервисах | Репозиторий — чистый data access. Не вызывает сервисы, не содержит бизнес-логику |
| Schema не импортирует модели | Pydantic-схемы не зависят от SQLAlchemy-моделей. Преобразование происходит через `model_config = ConfigDict(from_attributes=True)` |

## Unit of Work

Паттерн Unit of Work управляет транзакциями и предоставляет доступ к репозиториям через единую точку входа.

### Структура

Файл: `app/utils/unitofwork.py`

```python
from abc import ABC, abstractmethod
from typing import Type

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.repositories.user import UserRepository
from app.utils.repository import AbstractRepository


class AbstractUnitOfWork(ABC):
    @abstractmethod
    async def __aenter__(self): ...

    @abstractmethod
    async def __aexit__(self, exc_type, exc_val, exc_tb): ...

    @abstractmethod
    async def commit(self): ...

    @abstractmethod
    async def rollback(self): ...


class UnitOfWork(AbstractUnitOfWork):
    _repo_map: dict[str, Type[AbstractRepository]] = {
        "users": UserRepository,
    }

    def __init__(self, session_factory: async_sessionmaker[AsyncSession]):
        self._session_factory = session_factory

    async def __aenter__(self):
        self.session = self._session_factory()
        for attr_name, repo_class in self._repo_map.items():
            setattr(self, attr_name, repo_class(self.session))
        return self

    async def __aexit__(self, exc_type, exc_val, exc_tb):
        try:
            if exc_type:
                await self.rollback()
            else:
                await self.commit()
        finally:
            await self.session.close()

    async def commit(self):
        await self.session.commit()

    async def rollback(self):
        await self.session.rollback()
```

### Ключевые особенности

- **`_repo_map`** — словарь `{имя_атрибута: класс_репозитория}`. При входе в контекст каждый репозиторий создаётся с текущей сессией и становится атрибутом UoW
- **Автокоммит** — если блок `async with uow` завершился без исключений, транзакция коммитится автоматически
- **Авторollback** — если внутри блока произошло исключение, транзакция откатывается автоматически
- **Единая сессия** — все репозитории внутри одного UoW разделяют одну сессию, что гарантирует атомарность операций

### Использование в сервисе

```python
async def some_method(self, uow: AbstractUnitOfWork):
    async with uow:
        user = await uow.users.get_by_id(user_id)
        # ... бизнес-логика ...
        # коммит произойдёт автоматически при выходе из блока
```

## SQLAlchemyRepository

Базовый репозиторий с готовыми CRUD-методами. Все конкретные репозитории наследуются от него.

Файл: `app/utils/repository.py`

### Доступные методы

| Метод | Сигнатура | Описание |
|-------|-----------|----------|
| `create` | `create(**kwargs) -> Any` | Создаёт экземпляр модели, добавляет в сессию, делает `flush` |
| `get_by_id` | `get_by_id(id) -> Any \| None` | Получает запись по первичному ключу через `session.get` |
| `get_by_field` | `get_by_field(field, value) -> Any \| None` | Получает запись по произвольному полю. Проверяет существование поля |
| `find_all` | `find_all(skip=0, limit=100) -> list[Any]` | Получает список записей с пагинацией (offset/limit) |
| `update` | `update(id, **kwargs) -> Any \| None` | Обновляет запись по ID. Возвращает `None` если не найдена |
| `delete` | `delete(id) -> bool` | Удаляет запись по ID. Возвращает `True/False` |
| `count` | `count() -> int` | Возвращает общее количество записей |

### Код базового репозитория

```python
class SQLAlchemyRepository(AbstractRepository):
    model = None

    def __init_subclass__(cls, **kwargs):
        super().__init_subclass__(**kwargs)
        if cls.model is None:
            raise TypeError(f"{cls.__name__} must define 'model' attribute")

    def __init__(self, session: AsyncSession):
        self.session = session

    async def create(self, **kwargs) -> Any:
        instance = self.model(**kwargs)
        self.session.add(instance)
        await self.session.flush()
        return instance

    async def get_by_id(self, id: int) -> Any | None:
        return await self.session.get(self.model, id)

    async def get_by_field(self, field: str, value: Any) -> Any | None:
        if not hasattr(self.model, field):
            raise ValueError(f"{self.model.__name__} has no field '{field}'")
        stmt = select(self.model).where(getattr(self.model, field) == value)
        result = await self.session.execute(stmt)
        return result.scalar_one_or_none()

    async def find_all(self, skip: int = 0, limit: int = 100) -> list[Any]:
        stmt = select(self.model).offset(skip).limit(limit)
        result = await self.session.execute(stmt)
        return list(result.scalars().all())

    async def update(self, id: int, **kwargs) -> Any | None:
        instance = await self.session.get(self.model, id)
        if not instance:
            return None
        for key, value in kwargs.items():
            setattr(instance, key, value)
        await self.session.flush()
        return instance

    async def count(self) -> int:
        stmt = select(func.count()).select_from(self.model)
        result = await self.session.execute(stmt)
        return result.scalar_one()

    async def delete(self, id: int) -> bool:
        stmt = delete(self.model).where(self.model.id == id)
        result = await self.session.execute(stmt)
        return result.rowcount > 0
```

## Dependency Injection

FastAPI-зависимости определены в `app/dependencies.py`.

### UOWDep

Предоставляет Unit of Work в эндпоинты:

```python
async def get_uow():
    yield UnitOfWork(async_session)

UOWDep = Annotated[AbstractUnitOfWork, Depends(get_uow)]
```

Использование в роутере:

```python
auth_service = AuthService()

@router.post("/login", response_model=TokenResponse)
async def login(data: LoginRequest, uow: UOWDep):
    return await auth_service.login(uow, data)
```

### CurrentUserID

Извлекает ID текущего пользователя из JWT-токена. Использует `decode_token` из `app/core/security.py` для декодирования и валидации типа токена:

```python
from app.core.security import TokenError, decode_token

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
```

Использование в роутере:

```python
@router.get("/me", response_model=UserResponse)
async def get_me(uow: UOWDep, user_id: CurrentUserID):
    return await auth_service.get_me(uow, user_id)
```

## Примеры кода для каждого слоя

### 1. Модель (`app/models/user.py`)

```python
import uuid

from sqlalchemy import ForeignKey, String
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base, TimestampMixin


class User(TimestampMixin, Base):
    __tablename__ = "users"

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    email: Mapped[str] = mapped_column(String(255), unique=True, nullable=False)
    hashed_password: Mapped[str] = mapped_column(String(255), nullable=False)
    full_name: Mapped[str] = mapped_column(String(255), nullable=False)
    is_active: Mapped[bool] = mapped_column(default=True)
```

Правила:
- Наследование от `Base` (обязательно) и `TimestampMixin` (добавляет `created_at`, `updated_at`)
- `__tablename__` — имя таблицы во множественном числе
- UUID-первичный ключ с `default=uuid.uuid4`
- Типизация через `Mapped[T]` + `mapped_column()`

### 2. Схемы (`app/schemas/auth.py`)

```python
from uuid import UUID

from pydantic import BaseModel, ConfigDict, EmailStr, Field


class LoginRequest(BaseModel):
    email: EmailStr
    password: str = Field(min_length=8, max_length=128)


class TokenResponse(BaseModel):
    access_token: str
    refresh_token: str
    token_type: str = "bearer"


class UserResponse(BaseModel):
    id: UUID
    email: str
    full_name: str
    is_active: bool
    roles: list[str]

    model_config = ConfigDict(from_attributes=True)
```

Правила:
- Не импортировать SQLAlchemy-модели
- Использовать `Field()` для ограничений (`min_length`, `max_length`, `ge`, `le`)
- `ConfigDict(from_attributes=True)` для чтения из ORM-объектов
- Разделять на `*Schema`, `*CreateSchema`, `*UpdateSchema` (для `Update` — все поля `Optional`)

### 3. Репозиторий (`app/repositories/user.py`)

```python
from uuid import UUID

from sqlalchemy import select

from app.models.role import Role
from app.models.user import User, UserRole
from app.utils.repository import SQLAlchemyRepository


class UserRepository(SQLAlchemyRepository):
    model = User

    async def get_by_email(self, email: str) -> User | None:
        stmt = select(User).where(User.email == email)
        result = await self.session.execute(stmt)
        return result.scalar_one_or_none()

    async def get_roles(self, user_id: UUID) -> list[str]:
        stmt = (
            select(Role.name)
            .join(UserRole, Role.id == UserRole.role_id)
            .where(UserRole.user_id == user_id)
        )
        result = await self.session.execute(stmt)
        return list(result.scalars().all())
```

Правила:
- Обязательный атрибут `model = <SQLAlchemy Model>`
- Наследование от `SQLAlchemyRepository`
- Кастомные методы — только data access, без бизнес-логики
- Все запросы через SQLAlchemy ORM (`select`, `join`, `where`), никогда сырой SQL через f-string

### 4. Сервис (`app/services/auth.py`)

```python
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
        # ...


class InvalidCredentialsError(Exception):
    pass

class InactiveUserError(Exception):
    pass
```

Правила:
- Принимает `uow: AbstractUnitOfWork` (не конкретный класс)
- Использует `async with uow` для управления транзакцией
- Бросает **доменные исключения** (свои классы Exception), а не HTTPException
- Не импортирует FastAPI
- Доменные исключения определяются в том же файле сервиса

### 5. API эндпоинт (`app/api/auth.py`)

```python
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


@router.get("/me", response_model=UserResponse)
async def get_me(uow: UOWDep, user_id: CurrentUserID):
    try:
        return await auth_service.get_me(uow, user_id)
    except UserNotFoundError:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="User not found",
        )
```

Правила:
- `APIRouter` с `prefix` и `tags`
- Зависимости через `UOWDep` и `CurrentUserID`
- `response_model` для валидации ответа
- `try/except` для трансляции доменных исключений в `HTTPException`
- Никакой бизнес-логики — только вызов сервиса и обработка ошибок
- Регистрация роутера в `app/api/routers.py` через `all_routers`

### Регистрация роутера (`app/api/routers.py`)

```python
from app.api.auth import router as auth_router
from app.api.health import router as health_router

all_routers = [
    health_router,
    auth_router,
]
```

## Структура файлов

```
app/
  api/                  # API Layer — роутеры
    routers.py          # Реестр всех роутеров
    auth.py
  core/                 # Конфигурация и инфраструктура
    config.py           # Settings (pydantic-settings)
    database.py         # Engine, async_session, Base, TimestampMixin
    security.py         # JWT, пароли
  dependencies.py       # UOWDep, CurrentUserID
  migrations/           # Alembic миграции
    env.py
  models/               # Model Layer — SQLAlchemy модели
    user.py
    role.py
  repositories/         # Repository Layer — доступ к данным
    user.py
  schemas/              # Schema Layer — Pydantic схемы
    auth.py
  services/             # Service Layer — бизнес-логика
    auth.py
  utils/                # Инфраструктурные утилиты
    repository.py       # AbstractRepository, SQLAlchemyRepository
    unitofwork.py       # AbstractUnitOfWork, UnitOfWork
  main.py               # Точка входа FastAPI
```
