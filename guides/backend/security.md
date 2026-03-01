# Требования безопасности Backend

Этот документ описывает обязательные требования безопасности при разработке backend. Каждое требование должно соблюдаться без исключений.

## 1. Валидация входных данных

Все входные данные валидируются через **Pydantic-схемы**. Данные от клиента никогда не доверяются.

### Обязательные ограничения через `Field()`

```python
from pydantic import BaseModel, EmailStr, Field


class UserCreateSchema(BaseModel):
    email: EmailStr                                    # валидация email-формата
    password: str = Field(min_length=8, max_length=128)  # длина пароля
    full_name: str = Field(max_length=255)             # максимальная длина строки
    age: int | None = Field(default=None, ge=0, le=150)  # диапазон числа
    daily_rate: float = Field(gt=0)                    # строго больше нуля
```

### Правила

| Тип поля | Обязательные ограничения |
|----------|------------------------|
| Строки | `max_length` всегда. `min_length` если поле не может быть пустым |
| Email | Использовать `EmailStr`, а не `str` |
| Числа | `ge`/`le` или `gt`/`lt` для допустимого диапазона |
| UUID | Использовать `UUID` из `uuid`, Pydantic валидирует формат автоматически |
| Пароли | `min_length=8, max_length=128` |

### Запреты

- Никогда не принимать произвольные `dict` или `Any` от клиента
- Никогда не передавать `request.body()` напрямую в ORM без валидации
- Никогда не использовать `**request.json()` для создания моделей

## 2. Защита от SQL Injection

### Запрещено

```python
# НИКОГДА так не делать:
query = f"SELECT * FROM users WHERE email = '{email}'"
await session.execute(text(query))

# НИКОГДА так не делать:
stmt = text(f"SELECT * FROM users WHERE id = {user_id}")
```

### Разрешено

```python
# Вариант 1: SQLAlchemy ORM (предпочтительный)
stmt = select(User).where(User.email == email)
result = await session.execute(stmt)

# Вариант 2: text() с bindparams (если ORM недостаточно)
from sqlalchemy import text

stmt = text("SELECT * FROM users WHERE email = :email").bindparams(email=email)
result = await session.execute(stmt)
```

### Правила

- Всегда использовать SQLAlchemy ORM для запросов (`select`, `insert`, `update`, `delete`)
- Если нужен сырой SQL — только через `text()` с именованными параметрами (`:param`) и `.bindparams()`
- Никогда не конкатенировать пользовательский ввод в SQL-строки
- Никогда не использовать f-string для формирования SQL

## 3. JWT RS256

Аутентификация реализована на JWT с асимметричными ключами RS256.

### Конфигурация

Файл: `app/core/config.py`

```python
JWT_PRIVATE_KEY_PATH: str = "certs/private.pem"    # для подписи токенов
JWT_PUBLIC_KEY_PATH: str = "certs/public.pem"       # для верификации токенов
JWT_ALGORITHM: Literal["RS256"] = "RS256"           # только RS256
JWT_ACCESS_TOKEN_EXPIRE_MINUTES: int = 30           # access-токен: 30 минут
JWT_REFRESH_TOKEN_EXPIRE_DAYS: int = 7              # refresh-токен: 7 дней
```

### Структура токенов

**Access-токен:**
```json
{
    "sub": "uuid пользователя",
    "type": "access",
    "exp": "время истечения",
    "iat": "время создания"
}
```

**Refresh-токен:**
```json
{
    "sub": "uuid пользователя",
    "type": "refresh",
    "exp": "время истечения",
    "iat": "время создания"
}
```

### Создание токенов

Файл: `app/core/security.py`

```python
def create_access_token(user_id: UUID) -> str:
    now = datetime.now(timezone.utc)
    payload = {
        "sub": str(user_id),
        "type": "access",
        "exp": now + timedelta(minutes=settings.JWT_ACCESS_TOKEN_EXPIRE_MINUTES),
        "iat": now,
    }
    return jwt.encode(payload, _get_private_key(), algorithm=settings.JWT_ALGORITHM)


def create_refresh_token(user_id: UUID) -> str:
    now = datetime.now(timezone.utc)
    payload = {
        "sub": str(user_id),
        "type": "refresh",
        "exp": now + timedelta(days=settings.JWT_REFRESH_TOKEN_EXPIRE_DAYS),
        "iat": now,
    }
    return jwt.encode(payload, _get_private_key(), algorithm=settings.JWT_ALGORITHM)
```

### Верификация и декодирование токенов

Файл: `app/core/security.py`

```python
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
```

`decode_token` — единая точка декодирования JWT. Валидирует токен, проверяет поле `type`, извлекает `UUID` из `sub`. Используется в `dependencies.py` и `services/auth.py`, что исключает дублирование логики парсинга JWT.

### Получение текущего пользователя

Файл: `app/dependencies.py`

```python
from app.core.security import TokenError, decode_token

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

### Правила JWT

- Всегда проверять поле `type` в payload (отделять access от refresh)
- Приватный ключ используется только для подписи, публичный — только для верификации
- Ключи читаются из файлов, а не из переменных окружения
- `_get_private_key()` и `_get_public_key()` кэшируются через `@lru_cache`
- Refresh-токен используется только для получения новой пары токенов, не для доступа к ресурсам

## 4. Пароли

### Хэширование

Файл: `app/core/security.py`

```python
from passlib.context import CryptContext

pwd_context = CryptContext(schemes=["bcrypt"], deprecated="auto")

def hash_password(password: str) -> str:
    return pwd_context.hash(password)

def verify_password(plain_password: str, hashed_password: str) -> bool:
    return pwd_context.verify(plain_password, hashed_password)
```

### Защита от timing attack (DUMMY_HASH)

При попытке входа с несуществующим email необходимо выполнить проверку пароля против фиктивного хэша, чтобы время ответа было одинаковым вне зависимости от того, существует ли пользователь:

```python
DUMMY_HASH = pwd_context.hash("dummy-constant-time")

async def login(self, uow: AbstractUnitOfWork, data: LoginRequest) -> TokenResponse:
    async with uow:
        user = await uow.users.get_by_email(data.email)
        if not user:
            verify_password(data.password, DUMMY_HASH)  # <-- timing attack mitigation
            raise InvalidCredentialsError()
        if not verify_password(data.password, user.hashed_password):
            raise InvalidCredentialsError()
```

### Правила паролей

- Хэширование только через `passlib` + `bcrypt`
- **Никогда** не хранить пароли в открытом виде
- **Никогда** не логировать пароли
- Всегда использовать `DUMMY_HASH` при отсутствии пользователя
- Одинаковое сообщение об ошибке для неверного email и неверного пароля ("Invalid email or password")

## 5. CORS

Файл: `app/main.py`

```python
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins_list,   # конкретные origins, НЕ ["*"]
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)
```

Файл: `app/core/config.py`

```python
CORS_ORIGINS: str = ""

@property
def cors_origins_list(self) -> list[str]:
    origins = [o.strip() for o in self.CORS_ORIGINS.split(",") if o.strip()]
    if not origins:
        logger.warning("CORS_ORIGINS is empty — all cross-origin requests will be blocked")
    return origins
```

### Правила CORS

- `allow_origins` — всегда **конкретные домены** из переменной окружения `CORS_ORIGINS`
- **Никогда** не использовать `["*"]` в `allow_origins` на продакшене
- `allow_credentials=True` — для передачи cookies/токенов
- Если `CORS_ORIGINS` пуст, выводится предупреждение в лог

## 6. Обработка ошибок

### Доменные исключения (Service Layer)

Сервисы бросают свои доменные исключения. Они определяются в файле сервиса:

```python
class EquipmentNotFoundError(Exception):
    pass

class InsufficientStockError(Exception):
    pass

class InvalidCredentialsError(Exception):
    pass
```

### Трансляция в HTTP (API Layer)

Только API-слой преобразует доменные исключения в `HTTPException`:

```python
@router.get("/{equipment_id}", response_model=EquipmentSchema)
async def get_equipment(equipment_id: UUID, uow: UOWDep):
    try:
        return await equipment_service.get_by_id(uow, equipment_id)
    except EquipmentNotFoundError:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Equipment not found",
        )
```

### Глобальный обработчик ошибок

Файл: `app/main.py`

```python
@app.exception_handler(Exception)
async def global_exception_handler(request: Request, exc: Exception):
    logger.exception("Unhandled exception")
    return JSONResponse(
        status_code=500,
        content={"detail": "Internal server error"},
    )
```

### Правила обработки ошибок

- **Сервис** бросает доменные исключения (`EquipmentNotFoundError`), а не `HTTPException`
- **API** ловит доменные исключения и транслирует в `HTTPException` с правильным HTTP-кодом
- Глобальный обработчик перехватывает непредвиденные ошибки и возвращает `500` без traceback
- **Никогда** не раскрывать traceback, stack trace или внутренние детали клиенту
- `detail` в ошибках — человекочитаемое сообщение, а не техническая информация
- Сообщения об ошибках аутентификации не раскрывают, что именно неверно (email или пароль)

## 7. Пагинация

Пагинация обязательна для всех list-эндпоинтов. Без исключений.

### Реализация

```python
from fastapi import Query

@router.get("", response_model=list[EquipmentSchema])
async def get_equipments(
    uow: UOWDep,
    skip: int = Query(default=0, ge=0),
    limit: int = Query(default=20, ge=1, le=100),
):
    return await equipment_service.get_list(uow, skip=skip, limit=limit)
```

### Правила пагинации

- `skip` — offset, по умолчанию `0`, минимум `0`
- `limit` — количество записей, по умолчанию `20`, минимум `1`, максимум `100`
- Оба параметра используют `Query()` с `ge`/`le` ограничениями
- В репозитории `find_all` уже поддерживает `skip` и `limit`
- **Никогда** не возвращать все записи без ограничения

## 8. HTTP-коды ответов

### Стандартные коды

| Операция | Код | Константа |
|----------|-----|-----------|
| GET (успех) | 200 | `HTTP_200_OK` (по умолчанию) |
| POST (создание) | 201 | `HTTP_201_CREATED` |
| DELETE (удаление) | 204 | `HTTP_204_NO_CONTENT` |
| PATCH/PUT (обновление) | 200 | `HTTP_200_OK` (по умолчанию) |
| Невалидные данные | 422 | Автоматически Pydantic |
| Не аутентифицирован | 401 | `HTTP_401_UNAUTHORIZED` |
| Нет доступа | 403 | `HTTP_403_FORBIDDEN` |
| Не найдено | 404 | `HTTP_404_NOT_FOUND` |
| Внутренняя ошибка | 500 | Глобальный обработчик |

### Реализация

```python
# POST -> 201
@router.post("", response_model=EquipmentSchema, status_code=status.HTTP_201_CREATED)
async def create_equipment(data: EquipmentCreateSchema, uow: UOWDep):
    return await equipment_service.create(uow, data)

# DELETE -> 204
@router.delete("/{equipment_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_equipment(equipment_id: UUID, uow: UOWDep):
    await equipment_service.delete(uow, equipment_id)
```

### Правила

- Всегда явно указывать `status_code` для POST (`201`) и DELETE (`204`)
- GET и PATCH/PUT используют `200` по умолчанию, указывать не нужно
- Ошибки валидации (`422`) возвращаются FastAPI/Pydantic автоматически
- Глобальный обработчик возвращает `500` с `{"detail": "Internal server error"}`, без traceback
- **Никогда** не возвращать `200` для создания ресурса (использовать `201`)
- **Никогда** не возвращать тело ответа при `204`
