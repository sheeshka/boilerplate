# Регламент добавления новой сущности

Пошаговая инструкция для создания новой сущности в backend. Каждый шаг обязателен. Порядок важен.

В примерах ниже используется вымышленная сущность **Equipment** (оборудование).

## Шаг 1. Модель

Файл: `app/models/equipment.py`

```python
import uuid

from sqlalchemy import String, Integer, Numeric
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base, TimestampMixin


class Equipment(TimestampMixin, Base):
    __tablename__ = "equipments"

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    description: Mapped[str | None] = mapped_column(String(1000))
    daily_rate: Mapped[float] = mapped_column(Numeric(10, 2), nullable=False)
    quantity: Mapped[int] = mapped_column(Integer, default=1)
    is_available: Mapped[bool] = mapped_column(default=True)
```

### Правила модели

- Наследование: `TimestampMixin, Base` (именно в таком порядке, TimestampMixin первым)
- `__tablename__` — имя таблицы во **множественном числе** (snake_case)
- Первичный ключ — `UUID` с `default=uuid.uuid4`
- Типизация: `Mapped[T]` + `mapped_column()`
- Строковые поля: всегда указывать `String(max_length)`
- Nullable-поля: `Mapped[str | None]`
- `TimestampMixin` автоматически добавляет `created_at` и `updated_at`

## Шаг 2. Импорт в миграциях

Файл: `app/migrations/env.py`

Добавить импорт модели, чтобы Alembic увидел новую таблицу:

```python
from app.core.database import Base
from app.models.role import Role
from app.models.user import User, UserRole
from app.models.equipment import Equipment  # <-- добавить
```

Импорт необходим, чтобы модель зарегистрировалась в `Base.metadata`. Без него Alembic не обнаружит новую таблицу.

## Шаг 3. Миграция

Выполнить из корня проекта:

```bash
docker exec batler-backend alembic revision --autogenerate -m "add equipments table"
```

После генерации — проверить файл миграции в `app/migrations/versions/`. Убедиться, что в `upgrade()` создаётся таблица с нужными колонками, а в `downgrade()` она удаляется.

Применить миграцию:

```bash
docker exec batler-backend alembic upgrade head
```

## Шаг 4. Схемы

Файл: `app/schemas/equipment.py`

```python
from uuid import UUID
from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field


class EquipmentSchema(BaseModel):
    id: UUID
    name: str
    description: str | None
    daily_rate: float
    quantity: int
    is_available: bool
    created_at: datetime
    updated_at: datetime

    model_config = ConfigDict(from_attributes=True)


class EquipmentCreateSchema(BaseModel):
    name: str = Field(max_length=255)
    description: str | None = Field(default=None, max_length=1000)
    daily_rate: float = Field(gt=0)
    quantity: int = Field(ge=1, default=1)


class EquipmentUpdateSchema(BaseModel):
    name: str | None = Field(default=None, max_length=255)
    description: str | None = Field(default=None, max_length=1000)
    daily_rate: float | None = Field(default=None, gt=0)
    quantity: int | None = Field(default=None, ge=1)
    is_available: bool | None = None
```

### Правила схем

- **`EntitySchema`** — полная схема для ответа, включая `id` и временные метки. Обязательно `model_config = ConfigDict(from_attributes=True)`
- **`EntityCreateSchema`** — поля для создания. Без `id`, без `created_at`/`updated_at`
- **`EntityUpdateSchema`** — все поля `Optional` (через `T | None` с `default=None`). Позволяет частичное обновление
- Использовать `Field()` для ограничений: `max_length`, `min_length`, `ge`, `le`, `gt`, `lt`
- Не импортировать SQLAlchemy-модели

## Шаг 5. Репозиторий

Файл: `app/repositories/equipment.py`

```python
from app.models.equipment import Equipment
from app.utils.repository import SQLAlchemyRepository


class EquipmentRepository(SQLAlchemyRepository):
    model = Equipment
```

### Правила репозитория

- Наследование от `SQLAlchemyRepository`
- Обязательный атрибут `model`
- Базовые CRUD-методы (`create`, `get_by_id`, `get_by_field`, `find_all`, `update`, `delete`, `count`) уже доступны из базового класса
- Кастомные методы добавлять только для специфичных запросов (сложные JOIN, агрегации, фильтры)
- Все запросы через SQLAlchemy ORM, никогда f-string в SQL

Пример кастомного метода:

```python
from sqlalchemy import select

class EquipmentRepository(SQLAlchemyRepository):
    model = Equipment

    async def find_available(self, skip: int = 0, limit: int = 100) -> list[Equipment]:
        stmt = (
            select(Equipment)
            .where(Equipment.is_available == True)
            .offset(skip)
            .limit(limit)
        )
        result = await self.session.execute(stmt)
        return list(result.scalars().all())
```

## Шаг 6. Регистрация в Unit of Work

Файл: `app/utils/unitofwork.py`

Добавить импорт репозитория и запись в `_repo_map`:

```python
from app.repositories.user import UserRepository
from app.repositories.equipment import EquipmentRepository  # <-- добавить

class UnitOfWork(AbstractUnitOfWork):
    _repo_map: dict[str, Type[AbstractRepository]] = {
        "users": UserRepository,
        "equipments": EquipmentRepository,  # <-- добавить
    }
```

### Правила

- Ключ в `_repo_map` — имя, совпадающее с `__tablename__` модели (множественное число)
- После регистрации репозиторий доступен как `uow.equipments` внутри `async with uow`

## Шаг 7. Сервис

Файл: `app/services/equipment.py`

```python
from uuid import UUID

from app.schemas.equipment import (
    EquipmentCreateSchema,
    EquipmentSchema,
    EquipmentUpdateSchema,
)
from app.utils.unitofwork import AbstractUnitOfWork


class EquipmentService:
    async def create(
        self, uow: AbstractUnitOfWork, data: EquipmentCreateSchema
    ) -> EquipmentSchema:
        async with uow:
            equipment = await uow.equipments.create(**data.model_dump())
            return EquipmentSchema.model_validate(equipment)

    async def get_by_id(
        self, uow: AbstractUnitOfWork, equipment_id: UUID
    ) -> EquipmentSchema:
        async with uow:
            equipment = await uow.equipments.get_by_id(equipment_id)
            if not equipment:
                raise EquipmentNotFoundError()
            return EquipmentSchema.model_validate(equipment)

    async def get_list(
        self, uow: AbstractUnitOfWork, skip: int = 0, limit: int = 20
    ) -> list[EquipmentSchema]:
        async with uow:
            items = await uow.equipments.find_all(skip=skip, limit=limit)
            return [EquipmentSchema.model_validate(item) for item in items]

    async def update(
        self, uow: AbstractUnitOfWork, equipment_id: UUID, data: EquipmentUpdateSchema
    ) -> EquipmentSchema:
        async with uow:
            update_data = data.model_dump(exclude_unset=True)
            if not update_data:
                raise EmptyUpdateError()
            equipment = await uow.equipments.update(equipment_id, **update_data)
            if not equipment:
                raise EquipmentNotFoundError()
            return EquipmentSchema.model_validate(equipment)

    async def delete(
        self, uow: AbstractUnitOfWork, equipment_id: UUID
    ) -> None:
        async with uow:
            deleted = await uow.equipments.delete(equipment_id)
            if not deleted:
                raise EquipmentNotFoundError()


class EquipmentNotFoundError(Exception):
    pass


class EmptyUpdateError(Exception):
    pass
```

### Правила сервиса

- Принимает `uow: AbstractUnitOfWork` (абстрактный тип)
- Использует `async with uow` для управления транзакцией
- Бросает **доменные исключения** (определяются в этом же файле), а не `HTTPException`
- Не импортирует FastAPI
- Для update использует `data.model_dump(exclude_unset=True)` чтобы обновлять только переданные поля
- Преобразует ORM-объекты в Pydantic-схемы через `Schema.model_validate()`

## Шаг 8. API

Файл: `app/api/equipment.py`

```python
from uuid import UUID

from fastapi import APIRouter, HTTPException, Query, status

from app.dependencies import CurrentUserID, UOWDep
from app.schemas.equipment import (
    EquipmentCreateSchema,
    EquipmentSchema,
    EquipmentUpdateSchema,
)
from app.services.equipment import (
    EmptyUpdateError,
    EquipmentNotFoundError,
    EquipmentService,
)

router = APIRouter(prefix="/equipments", tags=["Equipments"])
equipment_service = EquipmentService()


@router.post(
    "",
    response_model=EquipmentSchema,
    status_code=status.HTTP_201_CREATED,
)
async def create_equipment(
    data: EquipmentCreateSchema, uow: UOWDep, _user_id: CurrentUserID
):
    return await equipment_service.create(uow, data)


@router.get("", response_model=list[EquipmentSchema])
async def get_equipments(
    uow: UOWDep,
    skip: int = Query(default=0, ge=0),
    limit: int = Query(default=20, ge=1, le=100),
):
    return await equipment_service.get_list(uow, skip=skip, limit=limit)


@router.get("/{equipment_id}", response_model=EquipmentSchema)
async def get_equipment(equipment_id: UUID, uow: UOWDep):
    try:
        return await equipment_service.get_by_id(uow, equipment_id)
    except EquipmentNotFoundError:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Equipment not found",
        )


@router.patch("/{equipment_id}", response_model=EquipmentSchema)
async def update_equipment(
    equipment_id: UUID,
    data: EquipmentUpdateSchema,
    uow: UOWDep,
    _user_id: CurrentUserID,
):
    try:
        return await equipment_service.update(uow, equipment_id, data)
    except EquipmentNotFoundError:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Equipment not found",
        )
    except EmptyUpdateError:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="No fields to update",
        )


@router.delete(
    "/{equipment_id}",
    status_code=status.HTTP_204_NO_CONTENT,
)
async def delete_equipment(
    equipment_id: UUID, uow: UOWDep, _user_id: CurrentUserID
):
    try:
        await equipment_service.delete(uow, equipment_id)
    except EquipmentNotFoundError:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Equipment not found",
        )
```

### Правила API

- `APIRouter` с `prefix` (множественное число, совпадает с `__tablename__`) и `tags`
- `response_model` для валидации ответа
- POST возвращает `201 Created`
- DELETE возвращает `204 No Content`
- `try/except` для трансляции доменных исключений в `HTTPException`
- Никакой бизнес-логики — только вызов сервиса и обработка ошибок
- Пагинация обязательна для list-эндпоинтов (`skip`, `limit` через `Query`)
- Защищённые эндпоинты используют `CurrentUserID` (подставляется `_user_id` если ID не нужен в логике)
- `detail` в ошибках — человекочитаемое сообщение на английском

## Шаг 9. Регистрация роутера

Файл: `app/api/routers.py`

```python
from app.api.auth import router as auth_router
from app.api.health import router as health_router
from app.api.equipment import router as equipment_router  # <-- добавить

all_routers = [
    health_router,
    auth_router,
    equipment_router,  # <-- добавить
]
```

## Чеклист

Перед завершением работы убедиться, что выполнено всё:

- [ ] Модель создана в `app/models/<entity>.py`
  - [ ] Наследование `TimestampMixin, Base`
  - [ ] `__tablename__` во множественном числе
  - [ ] UUID первичный ключ с `default=uuid.uuid4`
  - [ ] Строковые поля с `String(max_length)`
- [ ] Импорт модели добавлен в `app/migrations/env.py`
- [ ] Миграция сгенерирована и проверена
- [ ] Схемы созданы в `app/schemas/<entity>.py`
  - [ ] `EntitySchema` с `ConfigDict(from_attributes=True)`
  - [ ] `EntityCreateSchema` без `id` и временных меток
  - [ ] `EntityUpdateSchema` — все поля `Optional`
  - [ ] `Field()` ограничения на все входные поля
- [ ] Репозиторий создан в `app/repositories/<entity>.py`
  - [ ] Наследование от `SQLAlchemyRepository`
  - [ ] Атрибут `model` задан
- [ ] Репозиторий зарегистрирован в `_repo_map` в `app/utils/unitofwork.py`
- [ ] Сервис создан в `app/services/<entity>.py`
  - [ ] Принимает `uow: AbstractUnitOfWork`
  - [ ] Использует `async with uow`
  - [ ] Доменные исключения определены в этом же файле
  - [ ] Не импортирует FastAPI
- [ ] API создан в `app/api/<entity>.py`
  - [ ] POST возвращает `201`
  - [ ] DELETE возвращает `204`
  - [ ] Пагинация на list-эндпоинтах
  - [ ] Доменные исключения транслируются в `HTTPException`
- [ ] Роутер зарегистрирован в `app/api/routers.py`
